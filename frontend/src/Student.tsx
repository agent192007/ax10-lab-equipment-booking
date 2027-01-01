import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ApiError, availabilityPath, bookingStatusUrl, errorMessage, json, request, slotsPath, useResource,
  type Availability, type Booking, type DaySlots, type Equipment, type Policy, type Slot,
} from './api';
import { Timeline, type Selection } from './Timeline';
import { clock, dateLabel, duration, hourMs, labDate, moveDate, periodFor, useNow } from './time';

interface StudentProps {
  equipment: Equipment[];
  zone: string;
  onZone: (zone: string) => void;
  policy: ReturnType<typeof useResource<Policy>>;
  onSubmitting: (value: boolean) => void;
}

function Chevron({ next }: { next?: boolean }) {
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={next ? 'm6 3 5 5-5 5' : 'm10 3-5 5 5 5'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function DateStrip({ date, today, onDate, disabled }: { date: string; today: string; onDate: (date: string) => void; disabled: boolean }) {
  const before = moveDate(date, -1);
  const first = before < today ? today : before;
  return (
    <section className="date-picker" aria-labelledby="date-heading">
      <h2 id="date-heading" className="field-title">Date</h2>
      <div className="date-strip">
        <button type="button" className="button icon-button" aria-label="Previous date" onClick={() => onDate(before)} disabled={disabled || before < today}><Chevron /></button>
        <div className="date-options">
          {[0, 1, 2, 3, 4].map((offset) => {
            const option = moveDate(first, offset);
            return <button type="button" key={option} className="date-option" aria-label={dateLabel(option, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              aria-pressed={option === date} disabled={disabled} onClick={() => onDate(option)}>
              <span>{dateLabel(option, { weekday: 'short' })}</span><strong>{dateLabel(option)}</strong>
            </button>;
          })}
        </div>
        <button type="button" className="button icon-button" aria-label="Next date" onClick={() => onDate(moveDate(date, 1))} disabled={disabled}><Chevron next /></button>
      </div>
    </section>
  );
}

function isShort(slots: Slot[] | undefined, range: Selection, quantity: number) {
  return slots?.some((slot) => slot.start < range.end && slot.end > range.start && slot.freeQuantity < quantity);
}

export function Student({ equipment, zone, onZone, policy, onSubmitting }: StudentProps) {
  const now = useNow();
  const today = labDate(now, zone);
  const [chosenId, setChosenId] = useState(equipment[0].id);
  const item = equipment.find(({ id }) => id === chosenId) ?? equipment[0];
  const [quantity, setQuantity] = useState(1);
  const [chosenDate, setChosenDate] = useState<string>();
  const date = chosenDate && chosenDate >= today ? chosenDate : today;
  const [periodsByDate, setPeriodsByDate] = useState<Record<string, number>>({});
  const period = periodsByDate[date] ?? periodFor(now, zone);
  const [selection, setSelection] = useState<Selection>();
  const [durationMinutes, setDurationMinutes] = useState(0);
  const [studentName, setStudentName] = useState('');
  const [studentRegNo, setStudentRegNo] = useState('');
  const [message, setMessage] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState<Booking>();
  const [copyNotice, setCopyNotice] = useState<{ message: string; id: number }>();
  const copyNoticeId = useRef(0);
  const submitting = useRef(false);
  const previousRange = useRef<Selection | undefined>(undefined);
  const confirmationTitle = useRef<HTMLHeadingElement>(null);
  const day = useResource<DaySlots>(slotsPath(item.id, date));
  const availability = useResource<Availability>(selection ? availabilityPath(item.id, selection.start, selection.end) : null);
  const selectionMs = selection ? Date.parse(selection.end) - Date.parse(selection.start) : 0;
  const cap = policy.data?.maxBookingHours;
  const past = Boolean(selection && Date.parse(selection.start) <= now);
  const tooLong = cap !== undefined && selectionMs > cap * hourMs;
  const ready = Boolean(selection && !past && !tooLong && cap !== undefined && availability.data && availability.data.freeQuantity >= quantity);
  const startDate = selection ? labDate(selection.start, zone) : '';
  const endDate = selection ? labDate(selection.end, zone) : '';
  const returnedZone = day.data?.timeZone;
  const statusLink = confirmation ? absoluteStatusLink(confirmation.id) : '';

  useEffect(() => { if (returnedZone) onZone(returnedZone); }, [returnedZone, onZone]);
  useEffect(() => { if (confirmation) confirmationTitle.current?.focus(); }, [confirmation]);
  useEffect(() => {
    if (!copyNotice) return;
    const timeout = window.setTimeout(() => setCopyNotice(undefined), 2600);
    return () => window.clearTimeout(timeout);
  }, [copyNotice]);
  useEffect(() => {
    if (selection && availability.data && availability.data.freeQuantity < quantity) {
      const previous = previousRange.current;
      previousRange.current = undefined;
      setSelection(previous);
      setMessage(previous ? 'That extension crosses unavailable time. Choose a different slot.' : 'That range is unavailable for this quantity. Choose a new time.');
      day.refresh();
    }
  }, [availability.data, day.refresh, quantity, selection]);

  function changeEquipment(id: string) {
    previousRange.current = undefined;
    setChosenId(id);
    setQuantity(1);
    setSelection(undefined);
    setConfirmation(undefined);
    setMessage('');
    setSubmitError('');
  }

  function changeQuantity(next: number) {
    previousRange.current = undefined;
    setQuantity(next);
    setConfirmation(undefined);
    setSubmitError('');
    if (selection && ((availability.data && availability.data.freeQuantity < next) || isShort(day.data?.slots, selection, next))) {
      setSelection(undefined);
      setMessage(`Choose a new time for ${next} units. The previous range is unavailable.`);
    } else {
      setMessage('');
    }
  }

  function changeDate(next: string) {
    if (next === date) return;
    setChosenDate(next);
    setPeriodsByDate((viewed) => {
      let nextPeriod = viewed[next] ?? (selection ? (next > date ? 0 : 3) : period);
      if (selection) {
        const last = Date.parse(selection.end) - 1;
        const lastDate = labDate(last, zone);
        if (startDate <= next && next <= lastDate) {
          const firstPeriod = next === startDate ? periodFor(selection.start, zone) : 0;
          const lastPeriod = next === lastDate ? periodFor(last, zone) : 3;
          nextPeriod = Math.max(firstPeriod, Math.min(nextPeriod, lastPeriod));
        }
      }
      return { ...viewed, [date]: period, [next]: nextPeriod };
    });
    setMessage('');
  }

  function clearSelection() {
    previousRange.current = undefined;
    setSelection(undefined);
    setSubmitError('');
    setMessage('');
  }

  function selectSlot(slot: Slot) {
    const clickedAt = Date.now();
    if (saving || Date.parse(slot.start) <= clickedAt || slot.freeQuantity < quantity) return;
    const current = selection && Date.parse(selection.start) > clickedAt ? selection : undefined;
    const inside = current && current.start < slot.start && slot.end < current.end;
    const trimStart = inside && Date.parse(slot.start) - Date.parse(current.start) < Date.parse(current.end) - Date.parse(slot.end);
    const next = durationMinutes ? { start: slot.start, end: new Date(Date.parse(slot.start) + durationMinutes * 60000).toISOString() } : {
      start: current && !trimStart && current.start < slot.start ? current.start : slot.start,
      end: current && (!inside || trimStart) && current.end > slot.end ? current.end : slot.end,
    };
    if (cap !== undefined && Date.parse(next.end) - Date.parse(next.start) > cap * hourMs) {
      setMessage(`Choose a range of ${duration(cap * hourMs)} or less.`);
      return;
    }
    if (isShort(day.data?.slots, next, quantity)) {
      setMessage('That range crosses unavailable time. Choose a different slot.');
      return;
    }
    setMessage('');
    setSubmitError('');
    setConfirmation(undefined);
    if (!current) previousRange.current = undefined;
    else if (availability.data && availability.data.freeQuantity >= quantity) previousRange.current = current;
    setSelection(next);
  }

  function selectOtherSlot(other: Equipment, slot: Slot) {
    const nextQuantity = Math.min(quantity, other.totalQuantity);
    if (slot.freeQuantity < nextQuantity || Date.parse(slot.start) <= Date.now()) return;
    changeEquipment(other.id);
    setDurationMinutes(0);
    setQuantity(nextQuantity);
    setSelection({start: slot.start, end: slot.end});
  }

  function absoluteStatusLink(id: string) {
    return new URL(bookingStatusUrl(id), window.location.href).href;
  }

  async function copyStatusLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopyNotice({ message: 'Link copied', id: ++copyNoticeId.current });
    } catch {
      setCopyNotice({ message: 'Couldn’t copy. You can select and copy the link manually.', id: ++copyNoticeId.current });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection || !ready || submitting.current) return;
    const name = studentName.trim();
    const registration = studentRegNo.trim();
    if (!name || !registration) {
      setSubmitError('Enter your name and registration number.');
      return;
    }
    submitting.current = true;
    setSaving(true);
    onSubmitting(true);
    setSubmitError('');
    try {
      const booking = await request<Booking>('/bookings', json('POST', {
        equipmentId: item.id, quantity, studentName: name, studentRegNo: registration,
        startTime: selection.start, endTime: selection.end,
      }));
      setConfirmation(booking);
      void copyStatusLink(absoluteStatusLink(booking.id));
      previousRange.current = undefined;
      setSelection(undefined);
      setMessage('');
      day.refresh();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'BOOKING_START_NOT_IN_FUTURE') {
        clearSelection();
        setSubmitError('The selected start has passed. Choose a new time.');
        day.refresh();
      } else if (error instanceof ApiError && error.code === 'BOOKING_DURATION_EXCEEDED') {
        const updated = error.details?.maxBookingHours;
        setSubmitError(updated === undefined ? 'Choose a shorter range.' : `Choose a range of ${duration(updated * hourMs)} or less.`);
        policy.refresh();
      } else {
        setSubmitError(error instanceof ApiError ? errorMessage(error) : 'The service did not confirm this request. Check with the admin before submitting it again.');
      }
    } finally {
      submitting.current = false;
      setSaving(false);
      onSubmitting(false);
    }
  }

  const equipmentDropdown = (
    <div className="equipment-dropdown">
      <select aria-label="Equipment type" value={item.id} disabled={saving} onChange={(event) => changeEquipment(event.target.value)}>
        {equipment.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
  );

  return (
    <div className="student-grid">
      <div className="student-choices">
        <section className="equipment-picker" aria-labelledby="equipment-heading">
          <h2 id="equipment-heading" className="field-title">Equipment type</h2>
          <div className="equipment-options" data-count={equipment.length}>
            {equipment.length <= 4 && <div className="equipment-cards" role="group" aria-label="Equipment type">
              {equipment.map(({ id, name }) => <button type="button" key={id} className="button" aria-pressed={id === item.id} disabled={saving} onClick={() => changeEquipment(id)}>{name}</button>)}
            </div>}
            {equipmentDropdown}
          </div>
        </section>
        <section className="quantity-picker" aria-labelledby="quantity-heading">
          <h2 id="quantity-heading" className="field-title">Quantity</h2>
          <div className="stepper">
            <button type="button" aria-label="Decrease quantity" disabled={quantity <= 1 || saving} onClick={() => changeQuantity(quantity - 1)}>−</button>
            <output aria-label="Requested quantity">{quantity}</output>
            <button type="button" aria-label="Increase quantity" disabled={quantity >= item.totalQuantity || saving} onClick={() => changeQuantity(quantity + 1)}>+</button>
          </div>
        </section>
      </div>
      <div className="student-schedule">
        <DateStrip date={date} today={today} onDate={changeDate} disabled={saving} />
        <Timeline equipment={equipment} chosenId={item.id} onOtherSlot={selectOtherSlot} durationMinutes={durationMinutes} maxMinutes={cap === undefined ? undefined : cap * 60} onDuration={(minutes) => { setDurationMinutes(minutes); clearSelection(); }} date={date} zone={zone} period={period} onPeriod={(next) => setPeriodsByDate((viewed) => ({ ...viewed, [date]: next }))} slots={day.data?.slots}
          slotMinutes={day.data?.slotMinutes} loading={day.loading} error={day.error} retry={day.refresh} quantity={quantity}
          now={now} selection={selection} disabled={saving} onSelect={selectSlot} onClear={clearSelection} />
        {message && <p className="notice" role="status">{message}</p>}
        {ready && selection && !saving && <div className="quick-review">
          <p><strong>{item.name} · {quantity} {quantity === 1 ? 'unit' : 'units'}</strong><span><time dateTime={selection.start}>{dateLabel(startDate)}, {clock(selection.start, zone)}</time> - <time dateTime={selection.end}>{startDate !== endDate && `${dateLabel(endDate)}, `}{clock(selection.end, zone)}</time></span>
            <span className="metadata">{duration(selectionMs)} selected</span></p>
          <a className="button tone" href="#review-title">Review booking</a>
        </div>}
      </div>
      <aside className="card review" aria-labelledby="review-title">
        {confirmation ? <>
          <h2 id="review-title" tabIndex={-1} ref={confirmationTitle}>Pending approval</h2>
          <p>Booking ID <strong className="booking-id">{confirmation.id}</strong></p>
          <p className="muted">Pending requests reserve no units.</p>
          <div className="booking-status-link">
            <a href={statusLink}>{statusLink}</a>
            <button type="button" className="button tone" onClick={() => void copyStatusLink(statusLink)}>Copy link</button>
          </div>
          <button type="button" className="button" onClick={() => setConfirmation(undefined)}>Make another request</button>
        </> : <>
          <h2 id="review-title" tabIndex={-1}>Review request</h2>
          <p className="review-equipment">{item.name} · {quantity} {quantity === 1 ? 'unit' : 'units'}</p>
          {selection ? <dl className="review-times">
            <dt>Starts</dt><dd><time dateTime={selection.start}>{dateLabel(startDate)} at {clock(selection.start, zone)}</time></dd>
            <dt>Ends</dt><dd><time dateTime={selection.end}>{dateLabel(endDate)} at {clock(selection.end, zone)}</time></dd>
          </dl> : <p className="muted">Choose a time range.</p>}
          {cap !== undefined && <p className="metadata">{selection && `${duration(selectionMs)} · `}Max {duration(cap * hourMs)} · Lab time <span className="visually-hidden">({zone})</span></p>}
          {policy.loading && <p role="status">Loading the duration limit…</p>}
          {policy.error && <div className="notice" role="alert">Could not load the duration limit. <button type="button" className="button" onClick={policy.refresh}>Retry</button></div>}
          {availability.loading && <p role="status">Checking the selected range…</p>}
          {availability.error && <div className="notice" role="alert">{availability.error} <button type="button" className="button" onClick={availability.refresh}>Retry</button></div>}
          {past && <p className="notice" role="status">The selected start has passed. Choose a new time.</p>}
          {tooLong && cap !== undefined && <p className="notice" role="status">Choose a range of {duration(cap * hourMs)} or less.</p>}
          <form className="review-form" onSubmit={submit}>
            <label>Student name<input name="studentName" autoComplete="name" required disabled={saving} value={studentName} onChange={(event) => setStudentName(event.target.value)} /></label>
            <label>Registration number<input name="studentRegNo" type="text" required disabled={saving} value={studentRegNo} onChange={(event) => setStudentRegNo(event.target.value)} /></label>
            {submitError && <p className="notice" role="alert">{submitError}</p>}
            <button type="submit" className="button primary" disabled={!ready || saving}>{saving ? 'Submitting…' : 'Submit request'}</button>
          </form>
        </>}
      </aside>
      <div className="copy-notice-region" role="status" aria-atomic="true">
        {confirmation && copyNotice && <div key={copyNotice.id} className="copy-notice">{copyNotice.message}</div>}
      </div>
    </div>
  );
}
