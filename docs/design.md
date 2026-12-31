# Lab Equipment Booking System — Initial Design

**Prepared by:** Pranesh S.  
**For:** AX10 Innovations LLP  
**Date:** 30 December 2026 · **Version:** 0.1 (proposed, before implementation)

## 1. Objective and scope

Provide a small college lab with a web application for requesting and managing equipment bookings. Prevent the sum of approved quantities at any instant from exceeding the available inventory. The backend is the source of truth. A student/admin view switch is sufficient; authentication is out of scope as specified in the exercise.

## 2. Functional requirements

1. **FR-01:** List equipment types, IDs, names and owned quantities (including seeded sample items).
2. **FR-02:** Check the quantity free throughout a given interval for one equipment type.
3. **FR-03:** Accept requests containing a student name, equipment ID, positive integer quantity, start time and end time. Create them as `PENDING`.
4. **FR-04:** List bookings with their time intervals, quantities and statuses; support an optional status filter.
5. **FR-05:** Approve a pending booking only if its requested quantity fits the capacity throughout its interval, atomically with the availability check.
6. **FR-06:** Reject a pending booking. Only pending bookings can transition to approved or rejected.
7. **FR-07:** Return structured validation and conflict errors; show the reason when an admin's approval is refused.
8. **FR-08:** Provide a student view for inventory, availability and requests, and an admin view for viewing and deciding requests; no login is required.

## 3. Non-functional requirements (proposed acceptance targets)

| ID | Requirement | Verification |
|---|---|---|
| NFR-01 | Integrity: zero approved overbookings, including concurrent requests. | Unit tests plus a real PostgreSQL concurrent approval integration test. |
| NFR-02 | Performance: warm API p95 ≤ 500 ms for a seeded demo dataset of 100 bookings, excluding platform/database cold starts. | Time 20 sequential requests to the list and availability endpoints; record results. |
| NFR-03 | Security: zero secrets in the repository; validate all request bodies and query parameters; use parameterized database queries. | Inspect source/config and test malformed inputs. |
| NFR-04 | Testability: all listed booking rule scenarios pass; CI runs tests on every push; any failure prevents production deployment. | CI logs and a recorded red-to-green pipeline run. |
| NFR-05 | Maintainability: keep controllers, business logic and persistence separate; reproducible setup. | Code review and running README instructions from a clean checkout. |

## 4. Proposed architecture

- **Backend:** NestJS with TypeScript on Node.js. Modules, controllers and services provide a structured architecture; these are similar to familiar Spring Boot patterns.
- **Frontend:** React + Vite with a simple student/admin switch; no duplicated business rules.
- **Database:** PostgreSQL (managed Neon free-tier project planned), using `pg` with a pooled runtime connection and SQL migrations. Direct SQL keeps the capacity check and transaction locking explicit.
- **Testing and deployment:** Jest/Supertest for the backend, GitHub Actions for CI/CD, and Vercel for both frontend and backend. A single Git repository contains `frontend/`, `backend/`, `docs/`, and the workflow. Two Vercel projects deploy the respective application roots; the frontend's API base URL is configured via environment settings.

```mermaid
flowchart LR
    UI[React / Vite: student and admin] -->|HTTPS, JSON| API[NestJS REST API]
    API -->|Parameterized SQL| DB[(PostgreSQL)]
```

### Class diagram (logical design)

```mermaid
classDiagram
    class EquipmentController {
        +listEquipment()
        +getAvailability()
    }
    class BookingController {
        +createBooking()
        +listBookings()
        +approveBooking()
        +rejectBooking()
    }
    class BookingService {
        +getAvailability()
        +createBooking()
        +listEquipment()
        +listBookings()
        +approveBooking()
        +rejectBooking()
    }
    class AvailabilityCalculator {
        +getPeakUsage()
        +getFreeQuantity()
    }
    class LabRepository {
        +findEquipment()
        +findBookings()
        +insertBooking()
        +lockEquipment()
        +lockBooking()
        +updateStatus()
    }
    EquipmentController --> BookingService
    BookingController --> BookingService
    BookingService --> AvailabilityCalculator
    BookingService --> LabRepository
```

### ER diagram

```mermaid
erDiagram
    EQUIPMENT ||--o{ BOOKING : has
    EQUIPMENT {
        uuid id PK
        text name
        integer total_quantity
    }
    BOOKING {
        uuid id PK
        uuid equipment_id FK
        text student_name
        integer quantity
        timestamptz start_time
        timestamptz end_time
        text status
        timestamptz created_at
    }
```

Constraints: equipment quantity ≥ 0; booking quantity > 0; start_time < end_time; nonempty names; status restricted to `PENDING`, `APPROVED`, or `REJECTED`; equipment FK enforced. Index approved bookings by equipment ID and time boundaries. Store timestamps as PostgreSQL `timestamptz` and exchange ISO 8601 timestamps with explicit offsets. Seed at least 5 Arduino kits and 2 oscilloscopes as sample inventory.

## 5. API contract

| Method and endpoint | Input | Success |
|---|---|---|
| `GET /api/equipment` | None | 200, array of equipment |
| `GET /api/equipment/:id/availability` | `start`, `end` query timestamps | 200, equipment ID, total and free quantity |
| `POST /api/bookings` | `equipmentId`, `studentName`, `quantity`, `startTime`, `endTime` | 201, pending booking |
| `GET /api/bookings` | Optional `status` query | 200, array of booking records |
| `PATCH /api/bookings/:id/approve` | Booking ID | 200, approved booking |
| `PATCH /api/bookings/:id/reject` | Booking ID | 200, rejected booking |

Errors use a predictable JSON shape, e.g. `{ "code": "INSUFFICIENT_AVAILABILITY", "message": "Only 1 unit is available", "details": { "available": 1 } }`. Return 400 for malformed input or impossible quantity, 404 for unknown equipment/booking, 409 for a capacity conflict or non-pending booking, and 500 for unexpected server failures without leaking internal details. The approval error does not change the booking status; it remains pending unless separately rejected.

## 6. Booking rule and algorithm

Use half-open intervals `[start, end)`, so a booking ending at 12:00 and one starting at 12:00 do not clash. A booking overlaps an interval if `booking.start_time < end AND booking.end_time > start`.

1. Fetch only overlapping **approved** bookings for the selected equipment.
2. Clip each booking's start/end to the requested interval. Create a `+quantity` event at the clipped start and `-quantity` at the clipped end.
3. Sort events by time; aggregate events with the same timestamp (or process ends before starts). Scan the events and track peak simultaneous approved usage.
4. Free quantity = equipment total − peak usage. Return it to the student. Approve only if requested quantity ≤ free quantity, rechecking inside a transaction.

The algorithm costs O(k log k) time and O(k) space for k overlapping approved bookings. Simply summing every overlapping booking is incorrect: with five kits, two disjoint bookings of three kits each within the requested interval use at most three simultaneously, leaving two free throughout.

### Approval sequence diagram

```mermaid
sequenceDiagram
    participant A as Admin UI
    participant C as BookingController
    participant S as BookingService
    participant D as PostgreSQL
    A->>C: PATCH /bookings/:id/approve
    C->>S: approveBooking(id)
    S->>D: BEGIN; lock equipment row FOR UPDATE
    S->>D: Lock target booking; verify PENDING
    S->>D: Fetch overlapping APPROVED bookings
    S->>S: Calculate peak usage and free quantity
    alt Fits capacity
        S->>D: UPDATE status; COMMIT
        S-->>C: Approved booking
        C-->>A: 200 Approved
    else Insufficient capacity / invalid state
        S->>D: ROLLBACK
        S-->>C: Conflict reason
        C-->>A: 409 Conflict
    end
```

### Concurrency handling

Run each approval on the same checked-out connection in a PostgreSQL `READ COMMITTED` transaction. Lock the equipment row first (`SELECT ... FOR UPDATE`), then the target booking row; recheck status and query approved overlaps in a new statement **after** acquiring the lock. All approval paths must use this same order. A reject operation locks its booking row and checks that it is still pending. If two approvals compete for the last unit, one completes before the other obtains the equipment lock; the second sees the committed approval and refuses if there is no capacity left. Roll back on failures and always release the connection. The availability API is a snapshot, not a reservation.

## 7. Test and deployment strategy

Automated tests: empty inventory schedule; exact capacity; over-capacity; partial and nested overlap; non-overlapping bookings within a longer request; same-time boundary; pending/rejected requests excluded; invalid quantities and intervals; missing equipment; duplicate approval/rejection; concurrent approvals for the final unit (real PostgreSQL, separate connections). Verify both HTTP result and persisted statuses for the concurrency case.

GitHub Actions runs on every push: install from lockfiles, lint/type-check, run unit and API/database integration tests against a disposable PostgreSQL service, and build both applications. Only after these checks succeed on `main`, a dependent job uses the Vercel CLI to deploy production for backend and frontend. Disable independent Vercel Git-triggered deployments so they cannot bypass CI. Configure schema/seed setup separately using an idempotent migration/seed process. Store Vercel credentials in GitHub secrets, database credentials in backend Vercel environment settings, and only public API URL in frontend settings. Commit `.env.example` with placeholders; never commit real values. Record a failing CI run and the subsequent passing deployment.

## 8. Assumptions and questions

- Inventory counts are fixed during this exercise; equivalent units of an equipment type are interchangeable.
- Pending and rejected bookings do not reserve stock. Requests can be pending even when unavailable; approval is the authoritative capacity check.
- The student supplies a display name; there is no identity verification. The admin view is explicitly an unauthenticated demo, not a production authorization boundary. CORS is restricted to the known frontend origin.
- No cancellation, rescheduling, recurring bookings, equipment CRUD, or notifications are planned. Bookings remain in history.
- No lab opening-hour or past-time policy is assumed beyond valid intervals. Confirm if future-only bookings, business hours, maximum duration, or student identifiers are expected.
- Confirm whether the admin should be able to add a rejection note; until then, rejection records only status, while failed approval returns a reason.
- Planned interfaces and stack may change if implementation reveals a better approach; update this design in the repository to match the final system.

### References (deployment feasibility)

- [NestJS on Vercel](https://vercel.com/docs/frameworks/backend/nestjs)
- [Vercel external CI/CD pipeline](https://vercel.com/docs/git/external-pipelines)
- [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)
- [Neon PostgreSQL connection pooling](https://neon.com/docs/connect/connection-pooling)
