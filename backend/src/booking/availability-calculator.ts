import type { BookingInterval } from './booking-interval';

export interface ApprovedBooking extends BookingInterval {
  quantity: number;
}

export function getFreeQuantity(
  totalQuantity: number,
  interval: BookingInterval,
  bookings: readonly ApprovedBooking[],
): number {
  const changes = new Map<number, number>();

  for (const booking of bookings) {
    const start = Math.max(interval.start, booking.start);
    const end = Math.min(interval.end, booking.end);

    if (start >= end) {
      continue;
    }

    changes.set(start, (changes.get(start) ?? 0) + booking.quantity);
    changes.set(end, (changes.get(end) ?? 0) - booking.quantity);
  }

  const sortedChanges = [...changes].sort(([firstTime], [secondTime]) => firstTime - secondTime);
  let inUse = 0;
  let peakInUse = 0;

  for (const [, change] of sortedChanges) {
    inUse += change;
    peakInUse = Math.max(peakInUse, inUse);
  }

  return Math.max(0, totalQuantity - peakInUse);
}
