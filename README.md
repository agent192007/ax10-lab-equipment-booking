# Lab Equipment Booking System

The NestJS API lists equipment, checks availability and accepts booking requests in PostgreSQL.

The [reviewed design document](output/docx/AX10_Lab_Equipment_Booking_Design.docx) describes the full assessment and the planned booking rules.

## Run locally

Use Node.js 24 or later and a PostgreSQL database. In VS Code, open a terminal in the project folder and run:

```powershell
cd backend
npm ci
Copy-Item .env.example .env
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

## Test booking decisions

Approval locks the equipment row, then checks the pending request and available stock on the same PostgreSQL connection. A competing approval waits for that equipment row and checks stock again before it can reserve units. Rejection locks the request itself.

From `backend`, set `TEST_DATABASE_URL` to a PostgreSQL connection string with permission to create a schema and run `npm run test:integration`. The test creates and removes its own schema.

## CI and deployment

GitHub Actions lints and builds both apps and checks booking rules, PostgreSQL decisions, and desktop and mobile workflows on each push and pull request. Run `npm --prefix frontend run lint` locally to check both source trees. A successful run on `main` can deploy the assessment demo to Vercel. See the [Phase 6 deployment guide](docs/phase-6-deployment.md) for the test plan and hosting setup.
