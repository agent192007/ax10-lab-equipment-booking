# AX10 Lab Equipment Booking System

Students request lab equipment in 15-minute slots. Admins review requests, approve or reject them, and set the maximum booking duration. The demo uses a Student / Admin view switch. Use sample names and registration numbers.

- [Live booking demo](https://ax10-lab-booking.vercel.app)
- [Live equipment API](https://ax10-lab-booking-api.vercel.app/api/equipment)

The [reviewed design document](output/docx/AX10_Lab_Equipment_Booking_Design.docx) describes the full assessment and the planned booking rules.

## Architecture

| Location | Responsibility |
| --- | --- |
| `frontend/` | React, TypeScript and Vite for the student and admin views. |
| `backend/src/` | NestJS controllers handle HTTP requests. Services enforce booking rules. Repositories issue PostgreSQL queries. |
| `backend/database/` | SQL migrations and seed data for inventory, bookings and settings. |
| `.github/workflows/ci.yml` | GitHub Actions runs checks and gates Vercel deployments from `main`. |

## Run locally

Use Node.js 24 or later and a disposable PostgreSQL database for local development. Open a terminal at the repository root. On Windows PowerShell, use `npm.cmd` if PowerShell blocks `npm.ps1`.

```powershell
cd backend
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

On macOS or Linux, use `cp -n .env.example .env` for the copy step. Create an empty development database and set `DATABASE_URL` in `backend/.env` to its connection string. `LAB_TIME_ZONE` defaults to `Asia/Kolkata` and controls the 15-minute slot boundaries. Then run:

```powershell
npm run db:migrate
npm run db:seed
npm run build
npm start
```

Open [the equipment endpoint](http://127.0.0.1:3000/api/equipment). It returns one record per equipment type with its `id`, `name`, and `totalQuantity`. The seed adds five Arduino kits and two oscilloscopes. Re-running it keeps the same two sample records.

## Run the booking UI

With the API running, run these commands from the repository root and open [the booking UI](http://127.0.0.1:5173).

```powershell
npm --prefix frontend ci
npm --prefix frontend run dev
```

The Student and Admin demo views share the theme preference. The Vite development server forwards `/api` to `http://127.0.0.1:3000`. Set `AX10_API_TARGET` to use a different local API address. The slot response supplies the lab time zone.

## Assumptions and design decisions

| Decision | Reason |
| --- | --- |
| Track equipment types and quantities. Physical units of a type are interchangeable. | The booking decision depends on how many units are free. Individual asset records would add work to the demo without changing that decision. |
| Start and end times use 15-minute boundaries in the lab's time zone. Requests start in the future and can cross midnight. The admin can change the maximum elapsed duration, which defaults to 24 hours. | A quarter-hour grid gives students useful choices while keeping the picker readable. A duration limit controls how long equipment can be requested across calendar days. |
| Students enter a name and a registration number. The registration number is stored as text. | The name helps admins read the queue, and storing the number as text preserves leading zeroes. |
| Pending requests can be submitted when stock is short, up to the total quantity owned. Only an approved request reserves units. | Students can still ask for a time, and admins can review competing requests before committing equipment. |
| The assessment uses a Student / Admin switch and sample data. | This lets the reviewer exercise both workflows without setting up accounts. Actual access control would be required for real student data. |

## How the booking check works

Suppose the lab has five Arduino kits. One approved booking uses two kits from 10:00 to 10:30. Another uses one kit from 10:15 to 10:45. From 10:15 to 10:30, three kits are in use at once, leaving two free. A student asking for three kits from 10:00 to 10:45 can submit a request, but approval fails because three kits must be free **for the whole interval**.

The API checks the approved bookings that overlap the requested time. As those bookings start and end, it updates the number of kits in use and finds the highest count. It subtracts that count from the total stock to find how many kits stay free throughout the request. A booking ending at 10:15 releases its units at 10:15, so another booking can start at that same time.

## When two approvals compete for the last unit

1. The first approval to acquire the PostgreSQL lock on that equipment type checks availability, records the approval and commits.
2. The other approval waits for the lock. When it gets the lock, it checks again and sees the first approval.
3. The second request receives HTTP `409` if the stock is gone. It stays pending, and the admin can still reject it.

The lock covers both the availability check and the status update in one transaction. The PostgreSQL integration test sends competing HTTP requests and verifies both the responses and the statuses saved in the database.

## Check availability

Send `start` and `end` as ISO 8601 timestamps with explicit offsets. This request checks Arduino kits for 10:00–10:30 India time. When building the URL by hand, encode a positive offset with `%2B`.

```text
GET /api/equipment/2d068b66-cc21-43b9-9940-0f0edfef5906/availability?start=2027-01-15T10:00%2B05:30&end=2027-01-15T10:30%2B05:30
```

The response has `equipmentId`, `totalQuantity`, and `freeQuantity`. `freeQuantity` is the smallest free count across the interval. On a newly seeded database, all five Arduino kits are free.

## Load a day of slots

```text
GET /api/equipment/2d068b66-cc21-43b9-9940-0f0edfef5906/availability/slots?date=2027-01-15
```

The date is a calendar day in the lab's time zone. The response contains `equipmentId`, `totalQuantity`, `date`, `timeZone`, `slotMinutes`, and `slots`. Each slot has a UTC `start` and `end` timestamp and its `freeQuantity`. A normal day in `Asia/Kolkata` has 96 slots. The selected-interval endpoint accepts intervals that cross midnight.

## Submit and review requests

| Request | Use |
| --- | --- |
| `POST /api/bookings` | Send `equipmentId`, `studentRegNo`, `studentName`, `quantity`, `startTime` and `endTime`. A valid request returns `201` with status `PENDING`. |
| `GET /api/bookings?status=PENDING` | List pending requests newest first. Omit `status` to list all requests. The supported filters are `PENDING`, `APPROVED` and `REJECTED`. |
| `PATCH /api/bookings/:id/approve` | Approve a pending request with a future start if the requested quantity is free throughout the interval. |
| `PATCH /api/bookings/:id/reject` | Reject a pending request, including one whose start time has passed. |
| `GET /api/settings/booking` | Read `maxBookingHours` for the booking form. |
| `PATCH /api/settings/booking` | Set the cap from the admin view. Send a JSON body such as `{ "maxBookingHours": 1.5 }`. |

The cap defaults to 24 hours and accepts 15-minute increments. It measures elapsed time, so 23:45 to 00:15 the next day uses 30 minutes. The server applies the saved cap at submission and requires the start to be in the future. A pending request can be submitted when all units in its interval are in use, provided its quantity fits the total inventory.

## Run the checks

Run the commands from the repository root after installing dependencies in both apps. For the database and browser suites, create a test PostgreSQL database and set `TEST_DATABASE_URL` to its connection string. The database user must be able to create schemas. The suites start their own servers and create and remove their own schemas.

```powershell
$env:TEST_DATABASE_URL = 'postgresql://USER:PASSWORD@localhost:5432/ax10_booking_test'
npm --prefix frontend exec -- playwright install chromium
```

On macOS or Linux, set it with `export TEST_DATABASE_URL='postgresql://USER:PASSWORD@localhost:5432/ax10_booking_test'`. Install Chromium with `--with-deps` as well if your Linux machine lacks its system libraries.

| Command | What it checks |
| --- | --- |
| `npm --prefix frontend run lint` | Lint both TypeScript source trees. |
| `npm --prefix backend test` | Build the API and test overlap math, slot boundaries, overnight bookings and the duration cap. |
| `npm --prefix backend run test:integration` | Run real HTTP requests and verify PostgreSQL decisions, including competing approvals for the last unit. |
| `npm --prefix frontend run build` | Type-check and compile the production UI. |
| `npm --prefix frontend run test:e2e` | Check student and admin workflows at desktop and phone widths. |
| `node frontend/test/deployment-smoke.mjs https://ax10-lab-booking.vercel.app https://ax10-lab-booking-api.vercel.app` | Check that the live UI loads the seeded equipment from the API and that the API allows the UI origin. |

## CI and deployment

1. A push or pull request triggers GitHub Actions. The runner installs dependencies from both lockfiles and starts a disposable PostgreSQL service for testing.
2. The checks lint and type-check both apps, run the unit, database and browser tests, then open the production build locally to verify that it reaches the API.
3. After the checks pass on `main`, the release job uses the Vercel CLI to build and deploy the NestJS API first. It checks that the equipment endpoint responds, then builds and deploys the React app with the public API URL.
4. Playwright opens the live app and checks that it loads the seeded equipment from the API. The live API uses Neon PostgreSQL. A failing check prevents the release job from starting.

See the [deployment guide](docs/phase-6-deployment.md) for configuration.

- [Intentional failure branch](https://github.com/agent192007/ax10-lab-equipment-booking/tree/demo/failing-pipeline) contains a failing unit test for the assessment. Keep this branch out of `main`.
- [Recorded failed run](https://github.com/agent192007/ax10-lab-equipment-booking/actions/runs/52945653546) failed at the unit-test step and skipped the deployment job.
- [Successful production run](https://github.com/agent192007/ax10-lab-equipment-booking/actions/runs/52971463214) passed the checks, deployed both apps and passed the live browser check.

## Where I used AI

I led the system design and chose the stack of NestJS, TypeScript, React, PostgreSQL and Vercel. I defined the main booking rules, including tracking inventory by equipment type, using 15-minute slots and allowing overnight bookings within an admin-configurable duration limit. I also shaped the student booking flow and the admin review process.

I used OpenAI Codex to implement the design in phases. It wrote and revised the API, database migrations, React UI, tests and deployment workflow. It also helped explain implementation trade-offs, troubleshoot setup and draft the documentation. We verified the implementation with automated tests, GitHub Actions and browser checks on the live app.

## What I would improve with another week

1. **Require sign-in and enforce roles in the API.** Link each request to the signed-in student's account so students can only book under their own identity and see their own history. Restrict the review queue and booking settings to authorized admins.
2. **Give students a booking history and a way to cancel.** Show upcoming and past requests with their latest status, including cancellations. Let students cancel their own future requests and release the reserved equipment if the request was approved.
3. **Sort pending requests by urgency, then by who asked first.** Show the nearest upcoming booking date first, using the lab's calendar. Within each date, show the oldest submitted request first.
4. **Let admins clear completed approvals from the active view.** Provide a bulk archive action for approved bookings whose end time has passed. Keep those bookings in history so students and admins can still look them up.
