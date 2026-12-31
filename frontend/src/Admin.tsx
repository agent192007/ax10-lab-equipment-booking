import { useRef, useState, type FormEvent } from 'react';
import {
  ApiError, errorMessage, json, policyPath, request, statusLabels, useResource,
  type Booking, type BookingStatus, type Equipment, type Policy,
} from './api';
import { clock, dateLabel, labDate, useNow } from './time';

type PolicyResource = ReturnType<typeof useResource<Policy>>;
type Filter = BookingStatus | 'ALL';
type Decision = 'approve' | 'reject';
const filters: Filter[] = ['ALL', 'PENDING', 'APPROVED', 'REJECTED'];

function BookingSettings({ policy }: { policy: PolicyResource }) {
  const [draft, setDraft] = useState<string>();
  const [lastSaved, setLastSaved] = useState<number>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const current = policy.data?.maxBookingHours ?? lastSaved;
  const value = draft ?? (current === undefined ? '' : String(current));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const maxBookingHours = Number(value);
    setStatus('');
    if (!Number.isFinite(maxBookingHours) || maxBookingHours <= 0 || !Number.isInteger(maxBookingHours * 4)) {
      setError('Enter a positive duration in 15-minute increments, such as 1.5 hours.');
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await request<Policy>(policyPath, json('PATCH', { maxBookingHours }));
      setLastSaved(response.maxBookingHours);
      setDraft(undefined);
      policy.refresh();
      setStatus(`Saved ${response.maxBookingHours} ${response.maxBookingHours === 1 ? 'hour' : 'hours'}.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <aside className="card booking-settings" id="booking-settings" aria-labelledby="settings-title" tabIndex={-1}>
      <h2 id="settings-title">Booking settings</h2>
      {policy.loading && current === undefined && <p role="status">Loading booking settings…</p>}
      {policy.error && <div className="notice" role="alert">{policy.error} <button type="button" className="button" onClick={policy.refresh}>Retry</button></div>}
      <form onSubmit={save} noValidate>
        <label htmlFor="booking-limit">Maximum booking duration</label>
        <div className="settings-controls">
          <div className="hours-input">
            <input id="booking-limit" type="number" min="0.25" step="0.25" inputMode="decimal" value={value} disabled={saving || current === undefined}
              aria-describedby="duration-step" onChange={(event) => { setDraft(event.target.value); setStatus(''); setError(''); }} />
            <span aria-hidden="true">hours</span>
          </div>
          <button className="button tone" type="submit" disabled={saving || current === undefined}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
        <p id="duration-step" className="metadata">15-minute increments</p>
        {error && <p className="notice" role="alert">{error}</p>}
        {status && <p className="metadata" role="status">{status}</p>}
      </form>
    </aside>
  );
}

function BookingRange({ booking, zone }: { booking: Booking; zone: string }) {
  const start = labDate(booking.startTime, zone);
  const end = labDate(booking.endTime, zone);
  const options = { day: 'numeric', month: 'short', year: 'numeric' } as const;
  const startsAt = clock(booking.startTime, zone);
  const endsAt = clock(booking.endTime, zone);
  const startLabel = dateLabel(start, options);
  return start === end ? <p className="metadata booking-range">
    <time dateTime={booking.startTime}>{startLabel} · {startsAt}</time>–<time dateTime={booking.endTime}>{endsAt}</time>
  </p> : <p className="metadata booking-range ranges-days">
    <time dateTime={booking.startTime}>{startLabel} at {startsAt}</time>
    <span>to <time dateTime={booking.endTime}>{dateLabel(end, options)} at {endsAt}</time></span>
  </p>;
}

export function Admin({ equipment, zone, policy }: { equipment: Equipment[]; zone: string; policy: PolicyResource }) {
  const now = useNow();
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [working, setWorking] = useState<Record<string, Decision>>({});
  const [feedback, setFeedback] = useState<Record<string, { title: string; text: string; expired?: boolean }>>({});
  const [notice, setNotice] = useState('');
  const inFlight = useRef(new Set<string>());
  const bookings = useResource<Booking[]>(filter === 'ALL' ? '/bookings' : `/bookings?${new URLSearchParams({ status: filter })}`);
  const names = new Map(equipment.map(({ id, name }) => [id, name]));
  const totalUnits = equipment.reduce((total, item) => total + item.totalQuantity, 0);

  async function decide(booking: Booking, decision: Decision) {
    const { id } = booking;
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setWorking((previous) => ({ ...previous, [id]: decision }));
    setFeedback((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    setNotice('');

    try {
      const updated = await request<Booking>(`/bookings/${id}/${decision}`, { method: 'PATCH' });
      setNotice(`Request for ${booking.studentName} ${statusLabels[updated.status].toLowerCase()}.`);
      bookings.refresh();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      const details = error instanceof ApiError ? error.details : undefined;
      if (code === 'BOOKING_ALREADY_DECIDED' || code === 'BOOKING_NOT_FOUND') {
        setNotice(details?.status ? `This request was already ${statusLabels[details.status].toLowerCase()}.` : 'This request is no longer available.');
        bookings.refresh();
      } else if (code === 'INSUFFICIENT_AVAILABILITY' && details?.available !== undefined) {
        const available = details.available;
        const stock = available === 0 ? '0 units available' : `Only ${available} ${available === 1 ? 'unit' : 'units'} available`;
        setFeedback((previous) => ({ ...previous, [id]: {
          title: 'Approval conflict', text: `${stock}. Requested ${booking.quantity}.`,
        } }));
        bookings.refresh();
      } else if (code === 'BOOKING_START_PASSED') {
        setFeedback((previous) => ({ ...previous, [id]: {
          title: 'Approval expired', text: 'The start time has passed. You can still reject this request.', expired: true,
        } }));
      } else {
        setFeedback((previous) => ({ ...previous, [id]: { title: 'Decision could not be saved', text: errorMessage(error) } }));
      }
    } finally {
      inFlight.current.delete(id);
      setWorking((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
    }
  }

  return (
    <>
      <p className="muted admin-time">Lab time ({zone})</p>
      <section className="card admin-inventory" aria-labelledby="inventory-title">
        <h2 id="inventory-title">Equipment inventory</h2>
        <p className="metadata">{equipment.length} equipment {equipment.length === 1 ? 'type' : 'types'} · {totalUnits} total {totalUnits === 1 ? 'unit' : 'units'}</p>
        {equipment.length > 0 && (
          <dl>
            {equipment.map(({ id, name, totalQuantity }) => (
              <div key={id}>
                <dt>{name}</dt>
                <dd>Max {totalQuantity} {totalQuantity === 1 ? 'unit' : 'units'}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <div className="admin-grid">
        <section aria-label="Booking requests">
          <div className="filters" role="group" aria-label="Filter requests">
            {filters.map((option) => <button type="button" className="button" key={option} aria-pressed={filter === option}
              onClick={() => setFilter(option)}>{option === 'ALL' ? 'All' : statusLabels[option]}</button>)}
          </div>
          <div className="queue-heading"><span className="metadata">Newest first</span><a className="button settings-jump" href="#booking-settings">Booking settings</a></div>
          {notice && <p className="notice neutral" role="status">{notice}</p>}
          {bookings.loading && <p role="status">Loading requests…</p>}
          {bookings.error && <div className="notice" role="alert">{bookings.error} <button type="button" className="button" onClick={bookings.refresh}>Retry</button></div>}
          {bookings.data?.length === 0 && <div className="empty-queue">
            <p>{filter === 'ALL' ? 'No booking requests yet.' : `No ${statusLabels[filter].toLowerCase()} requests.`}</p>
            {filter !== 'ALL' && <button type="button" className="button" onClick={() => setFilter('ALL')}>View all requests</button>}
          </div>}
          <div className="requests">
            {bookings.data?.map((booking) => {
              const row = feedback[booking.id];
              const pending = booking.status === 'PENDING';
              const expired = Date.parse(booking.startTime) <= now || row?.expired;
              const busy = working[booking.id];
              return (
                <article className="card request-card" key={booking.id} aria-label={`Request from ${booking.studentName}, ${booking.studentRegNo}`}>
                  <div className="request-details">
                    <div className="student-details"><h2>{booking.studentName}</h2><p className="metadata">Reg. no. {booking.studentRegNo}</p></div>
                    <div className="booking-details"><p><strong>{names.get(booking.equipmentId) ?? booking.equipmentId} · {booking.quantity} {booking.quantity === 1 ? 'unit' : 'units'}</strong></p><BookingRange booking={booking} zone={zone} /></div>
                    <span className="status" data-status={booking.status}>{statusLabels[booking.status]}</span>
                  </div>
                  {pending && <div className="request-actions">
                    {expired && !row?.expired && <p className="metadata">The start time has passed.</p>}
                    <button type="button" className="button tone" disabled={Boolean(busy || expired)} onClick={() => void decide(booking, 'approve')}>{busy === 'approve' ? 'Approving…' : 'Approve'}</button>
                    <button type="button" className="button" disabled={Boolean(busy)} onClick={() => void decide(booking, 'reject')}>{busy === 'reject' ? 'Rejecting…' : 'Reject'}</button>
                  </div>}
                  {row && <div className="notice" role="alert"><strong>{row.title}</strong><p>{row.text}</p></div>}
                </article>
              );
            })}
          </div>
        </section>
        <BookingSettings policy={policy} />
      </div>
    </>
  );
}
