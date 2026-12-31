import { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import type { Slot } from './api';
import { clock, dateLabel, periods } from './time';

export interface Selection {
  start: string;
  end: string;
}

interface TimelineProps {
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
            <div className="timeline-ticks" aria-hidden="true">
              {ticks.map(({ label, index }) => <span key={index} style={{ left: `${index * 100 / columns}%` }}>{label}</span>)}
            </div>
            <div className="slot-track">
              {row.map(({ slot, label }) => {
                const past = Date.parse(slot.start) <= now;
                const short = slot.freeQuantity < quantity;
                const picked = Boolean(selection && slot.start >= selection.start && slot.end <= selection.end);
                const state = past ? 'Past' : short ? 'Unavailable for this quantity' : picked ? 'Selected' : 'Available';
                const end = clock(slot.end, zone);
                const offset = (labelCounts.get(label) ?? 0) > 1 ? ` (${new Intl.DateTimeFormat('en', {
                  timeZone: zone, timeZoneName: 'shortOffset',
                }).formatToParts(new Date(slot.start)).find((part) => part.type === 'timeZoneName')?.value ?? zone})` : '';
                const name = `${label} to ${end}${offset}, ${state}`;
                return <button type="button" key={slot.start} className="slot" data-state={past || short ? 'unavailable' : picked ? 'selected' : 'available'}
                  aria-label={name} title={name} aria-pressed={picked && !past && !short} disabled={past || short || disabled}
                  onClick={() => onSelect(slot)} />;
              })}
            </div>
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
      <p className="muted picker-instruction">{selection ? 'Select outside the range to extend it, or inside to trim the nearer end.' : `Choose a ${slotMinutes}-minute slot to start your range.`}</p>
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
