# AX10 Phase 5 UI handoff

## Start here

> Continue the AX10 internship assessment with Phase 5. Read this handoff, the README and the existing NestJS controllers. Explain the student and admin flows in short points before writing code. Build and verify the React UI against the existing API. Leave CI and deployment for Phase 6.

- Open `D:\Documents\ChatGPT\Internship`. The local `main` includes Phase 4 at `33ba9d9`.
- Set up a React, TypeScript and Vite app in `frontend/`. Use the local backend setup in the [README](../README.md) and route browser requests to `/api` through the Vite development proxy targeting `http://127.0.0.1:3000`.
- Provide a visible **Student / Admin** switch for the assessment demo. The API has no authentication. Use sample student details while testing, since the admin list includes names and registration numbers.
- Use the [reviewed Word design](../output/docx/AX10_Lab_Equipment_Booking_Design.docx) for project context and the current API for implementation details. Login, cancellation, opening-hour restrictions and rejection notes are outside Phase 5.

## Student view

1. **Choose equipment and quantity.** List equipment by type, with its owned quantity. The seed has five Arduino kits and two oscilloscopes. The student requests a whole number of units between one and the total owned for the chosen type.
2. **Choose a date.** Use a horizontal date strip with previous and next controls. Default to today in the lab time zone. Fetch slots for the selected equipment and date. Switching equipment clears the selected interval.
3. **Select a time range.** Group 15-minute slots by time of day. Tap one slot to start a selection and a later slot to include that slot and every slot between. Keep the start when moving to another date so overnight requests work. Offer a clear-selection action. Disable slots whose start has passed.
4. **Review availability.** Show each slot's free quantity and make it clear when a slot has fewer units than requested. Those future slots stay selectable. Check the complete range and show its minimum free quantity. If stock is short, explain that the student can still send a request and that approval depends on availability.
5. **Submit.** Show the equipment, quantity, start and end dates and times, and elapsed duration. Collect a display name and registration number. Keep the registration number as text so leading zeros survive. Send one request per submit action. Show a confirmation with the booking ID and **Pending approval**. A pending request reserves no units.

Use the Turf Town reference for the order of interaction: equipment, quantity, date, time, then review. Give AX10 its own visual design. On desktop, place the booking summary beside the slot picker. On mobile, stack the controls and make the selection, dates and submit action easy to reach. Label available, low-stock, past and selected slots so they can be distinguished without color alone. Support keyboard navigation.

## Admin view

1. **Review requests.** Default to Pending with filters for All, Pending, Approved and Rejected. Show the newest first. Display the student name and registration number, equipment name, quantity, full lab-local range and status. Resolve equipment names using the catalog and `equipmentId`.
2. **Approve or reject.** Show actions for pending requests. Hide or disable approval once the start passes, and keep rejection available. While a decision is being saved, disable both actions for that row. Refresh the list after success so the active filter reflects the result.
3. **Handle conflicting decisions.** If approval reports insufficient stock, show how many units are free and keep the request pending. If another admin already decided it, show the resulting status and refresh. If the start passed during the request, show that approval has expired and keep rejection available. The API decides whether an approval succeeds.
4. **Set the duration cap.** Load the current value and provide a labeled hours input that accepts positive quarter-hour steps. Save the numeric value and show the value returned by the API. The default is 24 hours. The server applies the saved cap to new submissions.

## API contract

Paths below start at the backend's `/api` prefix. Successful reads and patches return HTTP 200. A successful submission returns HTTP 201.

| View | Method and path | Request or response |
| --- | --- | --- |
| Both | `GET /api/equipment` | Array of `{ id, name, totalQuantity }`. Each ID identifies an equipment type. |
| Student | `GET /api/equipment/:id/availability/slots?date=YYYY-MM-DD` | A lab-local day. Returns `{ equipmentId, totalQuantity, date, timeZone, slotMinutes, slots }`. Each slot has `{ start, end, freeQuantity }`. |
| Student | `GET /api/equipment/:id/availability?start=…&end=…` | Returns `{ equipmentId, totalQuantity, freeQuantity }`. The free count is the smallest across the whole range. Use `URLSearchParams` to encode the timestamps. |
| Student | `POST /api/bookings` | Send `{ equipmentId, studentRegNo, studentName, quantity, startTime, endTime }` as JSON. Returns the new booking with status `PENDING`. |
| Admin | `GET /api/bookings` | Array of bookings. Add `?status=PENDING`, `APPROVED` or `REJECTED`. Omit the parameter for All. |
| Admin | `PATCH /api/bookings/:id/approve` | No request body. Returns the updated booking with status `APPROVED`. |
| Admin | `PATCH /api/bookings/:id/reject` | No request body. Returns the updated booking with status `REJECTED`. |
| Both | `GET /api/settings/booking` | Returns `{ maxBookingHours }`. Use it for the student range limit and the admin setting. |
| Admin | `PATCH /api/settings/booking` | Send a JSON number in `{ "maxBookingHours": 1.5 }`. Returns the saved setting. |

A booking contains `id`, `equipmentId`, `studentRegNo`, `studentName`, `quantity`, `startTime`, `endTime`, `status` and `createdAt`. Timestamps in responses are ISO strings in UTC. The list response contains the equipment ID. Look up its name from the catalog.

### Time and availability

- Display dates and times in the lab time zone. Use the `timeZone` returned by the slots endpoint and align the initial date and admin display with the backend's `LAB_TIME_ZONE` setting, which defaults to `Asia/Kolkata`. Format the API instants with an explicit `timeZone`.
- Keep the exact `start` from the first selected slot and the exact `end` from the last one. Use those UTC strings for the range check and submission. Render the slots returned for each date, including days whose slot count differs because of daylight saving.
- A selection from 23:45 to 00:15 the next day includes two slots and lasts 30 minutes. For a range continuing into the next day, load that day's slots and retain the original start. Compare elapsed milliseconds with the configured cap.
- Only approved bookings reduce free quantity. Availability is a snapshot. A competing approval can change it before the next decision. Refresh data after decisions when returning to the student view.
- Keep loading, empty and failed states distinct. When the equipment or date changes, ignore late responses from the previous selection. Keep incomplete or failed submissions editable. Avoid automatically retrying a booking POST after a network error, since the server might already have saved it.

### API errors to handle

| Response | UI behavior |
| --- | --- |
| `400 BOOKING_START_NOT_IN_FUTURE` | Ask the student to pick a new future start and refresh the slots. |
| `400 BOOKING_DURATION_EXCEEDED` | Show `details.maxBookingHours` and ask the student to shorten the interval. |
| `400 INVALID_MAX_BOOKING_HOURS` | Keep the admin setting editable and explain the 15-minute step. |
| `409 INSUFFICIENT_AVAILABILITY` | Show `details.available` beside the pending request. |
| `409 BOOKING_ALREADY_DECIDED` | Use `details.status` to explain the conflict and refresh the list. |
| `409 BOOKING_START_PASSED` | Explain that the request cannot be approved and leave rejection available. |
| `404 BOOKING_NOT_FOUND` | Refresh the list and tell the admin that the request is unavailable. |

Use the API's `message` for other validation failures where it can help the user. Show a clear retry option for failed reads.

## Phase 5 is done when

- On desktop and mobile, a student can select a date and range, including across midnight, and submit a pending request with a registration number such as `00123`.
- Past slots are disabled, capped ranges show actionable validation, and insufficient stock still allows the student to request a booking.
- An admin can find that request by filtering, approve it or reject it, and change the duration cap used by the next student submission.
- Approving updates subsequent availability. When two tabs try to approve overlapping requests for the last unit, the losing tab shows the server's conflict and the request stays pending.
- The frontend builds and these checks pass against the running NestJS API and PostgreSQL.
