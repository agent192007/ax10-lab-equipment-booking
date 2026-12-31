# Phase 6 testing and deployment

## What we test and why

| Tests | What they cover | Why this level |
| --- | --- | --- |
| Backend unit tests | Peak overlap, full capacity, a booking ending when another starts, 15-minute boundaries, overnight ranges, daylight saving dates, registration numbers and the duration cap. | Use small inputs with known answers for booking rules and boundary cases. |
| PostgreSQL integration tests | Two requests race for the last unit, approval and rejection race on one booking, expired and previously decided requests, and invalid IDs. | Real concurrent HTTP requests and PostgreSQL connections exercise the transaction locks. Check the HTTP results and the stored statuses. |
| Desktop and phone-width browser tests | Edit the selected time range, book across midnight, filter and approve requests, change the duration cap, and handle an approval conflict. | Check the complete workflows students and admins use through React, NestJS and PostgreSQL. |
| Production build smoke test | The compiled frontend fetches the seeded catalog from the separate API origin. The API permits the frontend's JSON PATCH preflight. | Catch bad deployment origins, CORS, a missing build asset or an unseeded database. The hosted check reads data without changing bookings. |

The test selection starts with requirements and the cost of failure. A wrong stock calculation merits several short unit tests. A double approval merits a database race test. A critical student or admin journey merits a browser test. The local CI run uses a disposable PostgreSQL service. The release uses a separate Neon database.

## Set up the assessment demo

1. Create a dedicated Neon PostgreSQL database for the demo. Use synthetic student details because the assessment's Student / Admin switch provides no authentication. Use the direct connection to apply the schema and seed from `backend/`. Supply the connection as an environment variable in your shell and run `npm run db:migrate` followed by `npm run db:seed`.
2. Create two Vercel projects in the same account or team. Set the API project's root directory to `backend` and framework to NestJS. Set the UI project's root directory to `frontend` and framework to Vite. Use Node.js 24 for both projects. Keep Vercel Git deployments disconnected so the GitHub test job controls releases.
3. In the API project's production environment, set `DATABASE_URL` to Neon's pooled connection string with TLS, `LAB_TIME_ZONE` to the lab's time zone, and `FRONTEND_ORIGIN` to the UI's HTTPS origin. Use the exact origin without a trailing slash. Keep the database connection out of the frontend project.
4. In the UI project's production environment, set `VITE_API_ORIGIN` to the API's HTTPS origin. The browser uses this public value to reach NestJS. Development uses the Vite proxy when the value is unset.
5. In the GitHub repo, open **Settings → Secrets and variables → Actions**. Add the following secret and variables. The two HTTPS origins should match the Vercel project settings and be reachable by the assessment browser.

| GitHub key | Type | Value |
| --- | --- | --- |
| `VERCEL_TOKEN` | Secret | Vercel access token with access to both projects. |
| `VERCEL_ORG_ID` | Variable | Vercel account or team ID. |
| `VERCEL_API_PROJECT_ID` | Variable | NestJS project ID. |
| `VERCEL_WEB_PROJECT_ID` | Variable | Vite project ID. |
| `AX10_API_ORIGIN` | Variable | API production origin, such as `https://your-api.vercel.app`. |
| `AX10_WEB_ORIGIN` | Variable | UI production origin, such as `https://your-ui.vercel.app`. |
| `VERCEL_DEPLOY_ENABLED` | Variable | Set to `true` when the project settings and database are ready. |

Run **AX10 CI and deployment** on `main` from GitHub Actions. The deployment job depends on the successful build and test job. It deploys the API, checks the catalog, deploys the UI, and opens the hosted page in a browser to verify that it displays seeded equipment.

If the API responds with an error, verify its database settings and the schema and seed commands. If the web page opens but cannot load equipment, check the exact origin settings and confirm that the browser resolves the configured API address. A change to the frontend API origin takes effect on its next build.

[GitHub PostgreSQL service documentation](https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers) · [Vercel external CI/CD documentation](https://vercel.com/docs/git/external-pipelines) · [Vercel NestJS documentation](https://vercel.com/docs/frameworks/backend/nestjs) · [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)
