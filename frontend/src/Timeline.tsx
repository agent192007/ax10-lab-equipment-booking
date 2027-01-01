import { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { slotsPath, useResource, type DaySlots, type Equipment, type Slot } from './api';
import { clock, dateLabel, periods } from './time';

export interface Selection {
  start: string;
  end: string;
}

interface TimelineProps {
  equipment?: Equipment[];
  chosenId?: string;
  onOtherSlot?: (item: Equipment, slot: Slot) => void;
  durationMinutes?: number;
  maxMinutes?: number;
  onDuration?: (minutes: number) => void;
  date: string;
  zone: string;
  period: number;
  onPeriod: (period: number) => void;
  slotMinutes?: number;
  slots?: Slot[];
  loading: boolean;
  error?: string;
  retry: () => void;
  quantity: number;
  now: number;
  selection?: Selection;
  disabled: boolean;
  onSelect: (slot: Slot) => void;
  onClear: () => void;
}

function ResourceRow({ item, date, zone, firstHour, quantity, now, disabled, onSelect }: { item: Equipment; date: string; zone: string; firstHour: number; quantity: number; now: number; disabled: boolean; onSelect: (slot: Slot) => void }) {
  const day = useResource<DaySlots>(slotsPath(item.id, date));
  const slots = day.data?.slots.filter((slot) => {const hour = Number(clock(slot.start, zone).slice(0, 2)); return hour >= firstHour && hour < firstHour + 3;}) ?? [];
  return <div className="resource-row compare-row"><div className="resource-label"><strong>{item.name}</strong><span>{item.totalQuantity} {item.totalQuantity === 1 ? 'unit' : 'units'}</span></div><div className="resource-track" style={{'--columns': slots.length || 12} as CSSProperties}>
    {day.loading ? <span className="resource-message">Loading…</span> : day.error ? <button className="button resource-message" onClick={day.refresh}>Retry availability</button> : slots.map((slot) => {
      const past = Date.parse(slot.start) <= now;
      const unavailable = past || slot.freeQuantity < quantity;
      const detail = past ? 'Past' : `${slot.freeQuantity} free`;
      return <button key={slot.start} type="button" className="resource-slot" data-state={unavailable ? 'unavailable' : 'available'} disabled={unavailable || disabled} aria-label={`${item.name}, ${clock(slot.start, zone)}, ${detail}`} title={`${clock(slot.start, zone)} · ${detail}`} onClick={() => onSelect(slot)}>{!past && <span className="slot-free">{slot.freeQuantity}</span>}</button>;
    })}
  </div></div>;
}

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('.slot:not(:disabled)'));
  const current = buttons.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  const next = current + (event.key === 'ArrowRight' ? 1 : -1);
  if (buttons[next]) {
    event.preventDefault();
    buttons[next].focus();
  }
}

export function Timeline(props: TimelineProps) {
  const { date, zone, period, onPeriod, slots, loading, error, retry, quantity, now, selection, disabled, onSelect, onClear } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  const slotMinutes = props.slotMinutes ?? 15;
  const daySlots = slots?.map((slot) => ({ slot, label: clock(slot.start, zone) }));
  const labelCounts = new Map<string, number>();
  for (const { label } of daySlots ?? []) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);

  function renderRow(firstHour: number) {
    const row = daySlots?.filter(({ label }) => {
      const localHour = Number(label.slice(0, 2));
      return localHour >= firstHour && localHour < firstHour + 3;
    }) ?? [];
    if (row.length === 0) return <p className="empty-track" key={firstHour}>No slots in this part of the day.</p>;
    const columns = row.length;
    const ticks = row.flatMap(({ label }, index) => index === 0 || label.endsWith(':00') ? [{ label, index }] : []);
    ticks.push({ label: clock(row[row.length - 1].slot.end, zone), index: columns });
    return (
      <div className="timeline-row" key={firstHour}>
        <div className="slot-scroll">
          <div className="timeline-band" style={{ '--columns': columns } as CSSProperties}>
            <div className="timeline-axis"><span className="resource-axis-label">Equipment</span><div className="timeline-ticks" aria-hidden="true">
              {ticks.map(({ label, index }) => <span key={index} style={{ left: `${index * 100 / columns}%` }}>{label}</span>)}
            </div></div>
            <div className="resource-row active-resource"><div className="resource-label"><strong>{props.equipment?.find((item) => item.id === props.chosenId)?.name}</strong><span>{props.equipment?.find((item) => item.id === props.chosenId)?.totalQuantity} units</span></div><div className="slot-track">
              {row.map(({ slot, label }) => {
                const past = Date.parse(slot.start) <= now;
                const fixedEnd = Date.parse(slot.start) + (props.durationMinutes ?? 0) * 60000;
                const short = slot.freeQuantity < quantity || Boolean(props.durationMinutes && slots?.some((part) => part.start >= slot.start && Date.parse(part.start) < fixedEnd && part.freeQuantity < quantity));
                const picked = Boolean(selection && slot.start >= selection.start && slot.end <= selection.end);
                const state = past ? 'Past' : short ? 'Unavailable for this quantity' : picked ? 'Selected' : 'Available';
                const end = clock(slot.end, zone);
                const offset = (labelCounts.get(label) ?? 0) > 1 ? ` (${new Intl.DateTimeFormat('en', {
                  timeZone: zone, timeZoneName: 'shortOffset',
                }).formatToParts(new Date(slot.start)).find((part) => part.type === 'timeZoneName')?.value ?? zone})` : '';
                const name = `${label} to ${end}${offset}, ${state}${past ? '' : `, ${slot.freeQuantity} free`}`;
                return <button type="button" key={slot.start} className="slot" data-state={past || short ? 'unavailable' : picked ? 'selected' : 'available'}
                  aria-label={name} title={name} aria-pressed={picked && !past && !short} disabled={past || short || disabled}
                  onClick={() => onSelect(slot)}><span className="slot-label">{label}</span>{!past && <span className="slot-free">{slot.freeQuantity}</span>}</button>;
              })}
            </div></div>
            {props.equipment?.filter((item) => item.id !== props.chosenId).map((item) => <ResourceRow key={item.id} item={item} date={date} zone={zone} firstHour={firstHour} quantity={quantity} now={now} disabled={disabled} onSelect={(slot) => props.onOtherSlot?.(item, slot)} />)}
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className="timeline" aria-labelledby="time-title" onKeyDown={moveFocus}>
      <div className="section-heading">
        <h2 id="time-title" tabIndex={-1} ref={heading}>Time range</h2>
        {selection && <button type="button" className="button clear-range" disabled={disabled} onClick={() => { onClear(); heading.current?.focus(); }}>Clear</button>}
      </div>
      <p className="muted picker-instruction">{props.durationMinutes ? 'Select an available start time for the chosen duration.' : selection ? 'Select outside the range to extend it, or inside to trim the nearer end.' : `Choose a ${slotMinutes}-minute slot to start your range.`}</p>
      <label className="duration-picker">Booking duration<select value={props.durationMinutes ?? 0} onChange={(event) => props.onDuration?.(Number(event.target.value))} disabled={disabled}><option value={0}>Select a range</option>{Array.from({length: Math.min(16, Math.floor((props.maxMinutes ?? 240) / 15))}, (_, index) => (index + 1) * 15).map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}</select></label>
      <div className="period-switch" role="group" aria-label="Time of day">
        {periods.map((label, index) => <button type="button" key={label} aria-pressed={period === index} onClick={() => onPeriod(index)}>{label}</button>)}
      </div>
      <p className="timeline-date">{dateLabel(date)}</p>
      {loading && <div className="time-loading" role="status">
        <p className="metadata">Loading time slots…</p><div aria-hidden="true" /><div aria-hidden="true" />
      </div>}
      {error && <div className="notice" role="alert">{error} <button type="button" className="button" onClick={retry}>Retry</button></div>}
      {slots && (slots.length ? (
        <div aria-label={`${periods[period]} slots on ${dateLabel(date)}`}>
          {renderRow(period * 6)}
          {renderRow(period * 6 + 3)}
          <div className="slot-legend">
            {['Available', 'Selected', 'Unavailable'].map((value) => <span key={value}><i data-state={value.toLowerCase()} />{value}</span>)}
          </div>
        </div>
      ) : <p>No time slots on this date.</p>)}
    </section>
  );
}
