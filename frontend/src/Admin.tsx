import { useRef, useState, type FormEvent, type CSSProperties } from 'react';
import {
  ApiError, availabilityPath, slotsPath, errorMessage, json, policyPath, request, statusLabels, useResource,
  type Availability, type DaySlots, type Booking, type BookingStatus, type Equipment, type Policy,
} from './api';
import { clock, dateLabel, labDate, useNow } from './time';

type PolicyResource = ReturnType<typeof useResource<Policy>>;
type DisplayStatus = BookingStatus | 'EXPIRED';
type Filter = DisplayStatus | 'ALL';
type Decision = 'approve' | 'reject';
const filters: Filter[] = ['PENDING', 'ALL', 'APPROVED', 'REJECTED', 'EXPIRED'];
const displayLabels = { ...statusLabels, EXPIRED: 'Expired' };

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

function AvailabilityBar({ booking, zone, name }: { booking: Booking; zone: string; name: string }) {
  const day = useResource<DaySlots>(slotsPath(booking.equipmentId, labDate(booking.startTime, zone)));
  const available = useResource<Availability>(availabilityPath(booking.equipmentId, booking.startTime, booking.endTime));
  const slots = day.data?.slots ?? [];
  const first = slots.findIndex((slot) => slot.end > booking.startTime);
  const last = slots.findIndex((slot) => slot.start >= booking.endTime);
  const start = Math.max(0, first - 4);
  const end = Math.min(slots.length, Math.max(start + 12, (last < 0 ? slots.length : last) + 4));
  const visible = first < 0 ? [] : slots.slice(start, end);
  const tickStep = Math.max(2, Math.ceil(visible.length / 12) * 2);
  const ticks = visible.flatMap((slot, i) => i % tickStep === 0 ? [{ label: clock(slot.start, zone), i }] : []);
  if (visible.length) ticks.push({ label: clock(visible[visible.length - 1].end, zone), i: visible.length });
  const free = available.data?.freeQuantity;
  return <section className="availability-preview" aria-label="Equipment availability">
    <h3>Availability ({name})</h3>
    {day.loading && <p className="metadata" role="status">Loading availability…</p>}
    {day.error && <p className="notice" role="alert">{day.error} <button className="button" onClick={day.refresh}>Retry</button></p>}
    {visible.length > 0 && <div className="availability-chart">
      <div className="availability-track" style={{ '--slot-count': visible.length } as CSSProperties}>
        {visible.map((slot) => {
          const selected = slot.start < booking.endTime && slot.end > booking.startTime;
          const conflict = slot.freeQuantity < booking.quantity;
          return <span key={slot.start} className="availability-cell" data-selected={selected} data-conflict={conflict && booking.status === 'PENDING'} title={`${clock(slot.start, zone)}–${clock(slot.end, zone)}: ${slot.freeQuantity} free${selected ? ', requested' : ''}`} />;
        })}
      </div>
      <div className="availability-ticks">{ticks.map(({label, i}) => <span key={i} style={{left: `${i * 100 / visible.length}%`}}>{label}</span>)}</div>
    </div>}
    {labDate(booking.startTime, zone) !== labDate(booking.endTime, zone) && <p className="metadata">Showing the start date; capacity checks cover the full request.</p>}
    {booking.status === 'PENDING' && (available.loading ? <p className="metadata" role="status">Checking full request capacity…</p> : available.error ? <p className="notice" role="alert">{available.error} <button className="button" onClick={available.refresh}>Retry</button></p> : free !== undefined ? <p className={`capacity-message ${free >= booking.quantity ? 'capacity-ok' : 'capacity-conflict'}`} role="status"><strong>{free >= booking.quantity ? 'Sufficient capacity' : 'Booking conflict'}</strong> · {free} {free === 1 ? 'unit' : 'units'} free</p> : null)}
  </section>;
}

export function Admin({ equipment, zone }: { equipment: Equipment[]; zone: string }) {
  const now = useNow();
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [working, setWorking] = useState<Record<string, Decision>>({});
  const [feedback, setFeedback] = useState<Record<string, { title: string; text: string; expired?: boolean }>>({});
  const [notice, setNotice] = useState('');
  const inFlight = useRef(new Set<string>());
  const bookings = useResource<Booking[]>('/bookings');
  const names = new Map(equipment.map(({ id, name }) => [id, name]));
  const displayStatus = (booking: Booking): DisplayStatus =>
    booking.status === 'PENDING' && (Date.parse(booking.startTime) <= now || feedback[booking.id]?.expired)
      ? 'EXPIRED'
      : booking.status;
  const counts = (status: BookingStatus) => bookings.data?.filter((booking) => displayStatus(booking) === status).length;
  const query = search.trim().toLowerCase();
  const filtered = bookings.data?.filter((booking) => (filter === 'ALL' || displayStatus(booking) === filter) && (!query || [booking.studentName, booking.studentRegNo, names.get(booking.equipmentId), booking.id].some((value) => value?.toLowerCase().includes(query)))) ?? [];
  const active = filtered.find((booking) => booking.id === selectedId) ?? filtered[0];

  const activeStatus = active && displayStatus(active);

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
          title: 'Approval expired', text: 'The start time has passed.', expired: true,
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
      <div className="metrics" aria-label="Booking totals">
        {(['PENDING', 'APPROVED', 'REJECTED'] as const).map((status) => <div className="metric" key={status} data-status={status}><span>{statusLabels[status]}</span><strong>{counts(status) ?? '—'}</strong></div>)}
      </div>
      <div className="inbox-toolbar">
        <div className="filters" role="group" aria-label="Filter requests">
          {filters.map((option) => <button type="button" className="button" key={option} aria-pressed={filter === option} onClick={() => { setFilter(option); setSelectedId(undefined); }}>{option === 'ALL' ? 'All' : displayLabels[option]}</button>)}
        </div>
        <input className="request-search" type="search" aria-label="Search requests" placeholder="Search requests…" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {notice && <p className="notice neutral" role="status">{notice}</p>}
      <div className="admin-grid">
        <section className="card inbox" aria-label="Booking requests">
          <div className="queue-heading"><strong>Request queue</strong><span className="metadata">{filtered.length} requests · newest first</span></div>
          {bookings.loading && <p className="queue-state" role="status">Loading requests…</p>}
          {bookings.error && <div className="notice" role="alert">{bookings.error} <button type="button" className="button" onClick={bookings.refresh}>Retry</button></div>}
          {bookings.data && filtered.length === 0 && <div className="empty-queue"><p>{query ? 'No matching requests.' : filter === 'ALL' ? 'No booking requests yet.' : `No ${displayLabels[filter].toLowerCase()} requests.`}</p>{filter !== 'ALL' && <button type="button" className="button" onClick={() => setFilter('ALL')}>View all requests</button>}</div>}
          <div className="requests">
            {filtered.map((booking) => <article className="request-card" key={booking.id} aria-label={`Request from ${booking.studentName}, ${booking.studentRegNo}`}>
              <button className="request-select" type="button" aria-pressed={active?.id === booking.id} onClick={() => { setSelectedId(booking.id); if (window.innerWidth <= 760) requestAnimationFrame(() => document.getElementById('selected-request')?.scrollIntoView({block: 'start'})); }}>
                <span className="request-name">{booking.studentName}</span><span className="status" data-status={displayStatus(booking)}>{displayLabels[displayStatus(booking)]}</span>
                <span className="request-equipment">{names.get(booking.equipmentId) ?? booking.equipmentId} · {booking.quantity} {booking.quantity === 1 ? 'unit' : 'units'}</span>
                <span className="metadata">{dateLabel(labDate(booking.startTime, zone))} · {clock(booking.startTime, zone)}–{clock(booking.endTime, zone)}</span>
              </button>
            </article>)}
          </div>
        </section>
        {active ? <section id="selected-request" className="card request-panel" aria-label={`Selected request from ${active.studentName}, ${active.studentRegNo}`}>
          <div className="detail-heading"><div><h2>Request details</h2><p className="metadata request-id">{active.id}</p></div><span className="status" data-status={activeStatus}>{activeStatus && displayLabels[activeStatus]}</span></div>
          <dl className="detail-fields">
            <div><dt>Student</dt><dd>{active.studentName}</dd></div><div><dt>Registration number</dt><dd>{active.studentRegNo}</dd></div>
            <div><dt>Equipment</dt><dd>{names.get(active.equipmentId) ?? active.equipmentId}</dd></div><div><dt>Quantity</dt><dd>{active.quantity} {active.quantity === 1 ? 'unit' : 'units'}</dd></div>
            <div className="detail-range"><dt>Booking interval</dt><dd><BookingRange booking={active} zone={zone} /></dd></div>
          </dl>
          {activeStatus === 'EXPIRED'
            ? <p className="metadata">The start time passed before this request was approved.</p>
            : <AvailabilityBar key={`${active.id}:${active.status}`} booking={active} zone={zone} name={names.get(active.equipmentId) ?? 'Equipment'} />}
          {feedback[active.id] && <div className="notice" role="alert"><strong>{feedback[active.id].title}</strong><p>{feedback[active.id].text}</p></div>}
          {activeStatus === 'PENDING' && <div className="request-actions">
            <button type="button" className="button reject-button" disabled={Boolean(working[active.id])} onClick={() => void decide(active, 'reject')}>{working[active.id] === 'reject' ? 'Rejecting…' : 'Reject'}</button>
            <button type="button" className="button approve-button" disabled={Boolean(working[active.id])} onClick={() => void decide(active, 'approve')}>{working[active.id] === 'approve' ? 'Approving…' : 'Approve'}</button>
          </div>}
        </section> : <section className="card request-panel empty-panel"><h2>Request details</h2><p className="muted">Select a request to check availability and review it.</p></section>}
      </div>
    </>
  );
}

export function AdminSettings({ equipment, zone, policy }: { equipment: Equipment[]; zone: string; policy: PolicyResource }) {
  const totalUnits = equipment.reduce((total, item) => total + item.totalQuantity, 0);
  return <>
      <div className="admin-bottom"><BookingSettings policy={policy} /><section className="card admin-inventory" aria-labelledby="inventory-title"><h2 id="inventory-title">Equipment inventory</h2><p className="metadata">{equipment.length} types · {totalUnits} total units</p><dl>{equipment.map(({id, name, totalQuantity}) => <div key={id}><dt>{name}</dt><dd>{totalQuantity} {totalQuantity === 1 ? 'unit' : 'units'}</dd></div>)}</dl></section></div>
      <p className="metadata admin-zone">Lab time ({zone})</p>
  </>;
}
