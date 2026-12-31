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

Each equipment type has an ID and a quantity. Only approved bookings reserve stock. For a selected interval, the API subtracts peak simultaneous approved usage from the equipment quantity. A booking ending at 10:15 leaves its units available for a booking starting at 10:15.

During approval, PostgreSQL locks the equipment row while the API checks stock and records the decision. If two admins try to approve overlapping requests for the last unit, one succeeds. The other receives HTTP 409 and its request stays pending.

## Run locally

Use Node.js 24 or later and a disposable PostgreSQL database for local development. Open a terminal at the repository root. On Windows PowerShell, use `npm.cmd` if PowerShell blocks `npm.ps1`.

```powershell
cd backend
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Set `DATABASE_URL` in `backend/.env` to your database connection string. `LAB_TIME_ZONE` defaults to `Asia/Kolkata` and controls the 15-minute slot boundaries. Then run:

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

Run `npm --prefix frontend run build` for the type check and build. Run `npm --prefix frontend run test:e2e` for the desktop and phone-width browser tests. These use Chrome or Playwright Chromium and create and remove a separate PostgreSQL schema in the configured database. Set `TEST_DATABASE_URL` to choose the database, or use `backend/.env`. If Chrome is unavailable, install Chromium with `npx --prefix frontend playwright install chromium`.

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

Run `npm test` from `backend` to check overlap calculations, slot validation, daily availability and booking policy.

## Run the checks

Run the commands from the repository root after installing dependencies in both apps. Set `TEST_DATABASE_URL` to a test PostgreSQL database whose user can create schemas. The integration and browser suites create and remove their own schemas.

| Command | What it checks |
| --- | --- |
| `npm --prefix frontend run lint` | Lint both TypeScript source trees. |
| `npm --prefix backend test` | Build the API and test overlap math, slot boundaries, overnight bookings and the duration cap. |
| `npm --prefix backend run test:integration` | Run real HTTP requests and verify PostgreSQL decisions, including competing approvals for the last unit. |
| `npm --prefix frontend run build` | Type-check and compile the production UI. |
| `npm --prefix frontend run test:e2e` | Check student and admin workflows at desktop and phone widths. |
| `node frontend/test/deployment-smoke.mjs https://ax10-lab-booking.vercel.app https://ax10-lab-booking-api.vercel.app` | Check that the live UI loads the seeded equipment from the API and that the API allows the UI origin. |

## CI and deployment

GitHub Actions checks every push and pull request. The deployment job depends on the checks passing and runs from `main` when Vercel credentials are configured and deployment is enabled. Vercel hosts the API and UI as separate projects. Neon hosts the seeded PostgreSQL database. See the [deployment guide](docs/phase-6-deployment.md) for configuration.

- [Intentional failure branch](https://github.com/agent192007/ax10-lab-equipment-booking/tree/demo/failing-pipeline) contains a failing unit test for the assessment. Keep this branch out of `main`.
- [Recorded failed run](https://github.com/agent192007/ax10-lab-equipment-booking/actions/runs/52940652232) failed at the unit-test step and skipped the deployment job. [Passing rerun after the revert](https://github.com/agent192007/ax10-lab-equipment-booking/actions/runs/52940772306).
