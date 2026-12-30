import { BadRequestException } from '@nestjs/common';
import { Temporal } from '@js-temporal/polyfill';
import { SLOT_MINUTES } from './booking-interval';
import type { BookingInterval } from './booking-interval';

const isoCalendarDate = /^(?!0000)\d{4}-\d{2}-\d{2}$/;

interface BookingDay {
  date: string;
  interval: BookingInterval;
  slots: BookingInterval[];
}

function invalidDate(): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_DATE',
    message: 'Send a valid date in YYYY-MM-DD format for the lab time zone.',
  });
}

export function getBookingDay(dateInput: unknown, timeZone: string): BookingDay {
  if (typeof dateInput !== 'string' || !isoCalendarDate.test(dateInput)) {
    throw invalidDate();
  }

  let day: Temporal.PlainDate;
  try {
    day = Temporal.PlainDate.from(dateInput);
  } catch {
    throw invalidDate();
  }

  const dayStart = day.toZonedDateTime(timeZone);
  const dayEnd = day.add({ days: 1 }).toZonedDateTime(timeZone);
  const interval = { start: dayStart.epochMilliseconds, end: dayEnd.epochMilliseconds };
  if (interval.start >= interval.end) {
    throw invalidDate();
  }

  const roundUp = { smallestUnit: 'minute', roundingIncrement: SLOT_MINUTES, roundingMode: 'ceil' } as const;
  const slots: BookingInterval[] = [];
  let slotStart = dayStart.round(roundUp);

  while (slotStart.epochMilliseconds < interval.end) {
    const slotEnd = slotStart.add({ minutes: SLOT_MINUTES });
    const nextBoundary = slotEnd.round(roundUp);
    if (slotEnd.epochMilliseconds <= interval.end && slotEnd.equals(nextBoundary)) {
      slots.push({ start: slotStart.epochMilliseconds, end: slotEnd.epochMilliseconds });
    }
    slotStart = nextBoundary;
  }

  return { date: dateInput, interval, slots };
}
