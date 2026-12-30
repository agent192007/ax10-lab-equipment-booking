import { BadRequestException } from '@nestjs/common';

const isoTimestamp = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

export const SLOT_MINUTES = 15;

export interface BookingInterval {
  start: number;
  end: number;
}

export function getLabTimeZone(): string {
  return process.env.LAB_TIME_ZONE ?? 'Asia/Kolkata';
}

export function createLabClock(timeZone = getLabTimeZone()): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-GB', { timeZone, minute: '2-digit', second: '2-digit' });
}

function parseTimestamp(value: unknown): number | null {
  if (typeof value !== 'string' || !isoTimestamp.test(value) || value.startsWith('0000-')) {
    return null;
  }

  const timestamp = Date.parse(value);
  const calendarDay = value.slice(0, 10);
  const checkedDay = new Date(calendarDay + 'T00:00:00Z');

  if (!Number.isFinite(timestamp) || checkedDay.toISOString().slice(0, 10) !== calendarDay) {
    return null;
  }

  const utcYear = new Date(timestamp).getUTCFullYear();
  return utcYear >= 1 && utcYear <= 9999 ? timestamp : null;
}

function isSlotBoundary(timestamp: number, labClock: Intl.DateTimeFormat): boolean {
  const parts = labClock.formatToParts(timestamp);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  const second = Number(parts.find((part) => part.type === 'second')?.value);
  return minute % SLOT_MINUTES === 0 && second === 0 && timestamp % 1000 === 0;
}

export function parseBookingInterval(
  startInput: unknown,
  endInput: unknown,
  labClock: Intl.DateTimeFormat,
): BookingInterval {
  const start = parseTimestamp(startInput);
  const end = parseTimestamp(endInput);

  if (start === null || end === null || start >= end) {
    throw new BadRequestException({
      code: 'INVALID_INTERVAL',
      message: 'Send start and end as ISO 8601 timestamps with explicit offsets, with start before end.',
    });
  }

  if (!isSlotBoundary(start, labClock) || !isSlotBoundary(end, labClock)) {
    throw new BadRequestException({
      code: 'INVALID_SLOT_BOUNDARY',
      message: `Start and end must align to ${SLOT_MINUTES}-minute slots in the lab time zone.`,
    });
  }

  return { start, end };
}
