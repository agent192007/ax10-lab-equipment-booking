# Lab Equipment Booking System

Phase 1 provides the equipment catalog through a NestJS API backed by PostgreSQL.

The [reviewed design document](output/docx/AX10_Lab_Equipment_Booking_Design.docx) describes the full assessment and the planned booking rules.

## Run the catalog locally

Use Node.js 24 or later and an empty PostgreSQL database. In VS Code, open a terminal in the project folder and run:

```powershell
cd backend
npm ci
Copy-Item .env.example .env
```

Set `DATABASE_URL` in `backend/.env` to your database connection string. Then run:

```powershell
npm run db:migrate
npm run db:seed
npm run build
npm start
```

Open [the equipment endpoint](http://127.0.0.1:3000/api/equipment). It returns one record per equipment type with its `id`, `name`, and `totalQuantity`. The seed adds five Arduino kits and two oscilloscopes. Re-running it keeps the same two sample records.
