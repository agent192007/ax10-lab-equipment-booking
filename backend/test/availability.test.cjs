const { getFreeQuantity } = require('../dist/booking/availability-calculator');
const { parseBookingInterval } = require('../dist/booking/booking-interval');

describe('getFreeQuantity', () => {
  const interval = { start: 0, end: 30 };

  test('uses the peak when approved bookings overlap for only part of the request', () => {
    const bookings = [
      { start: 0, end: 20, quantity: 3 },
      { start: 10, end: 30, quantity: 1 },
    ];

    expect(getFreeQuantity(5, interval, bookings)).toBe(1);
  });

  test('combines a booking end and start at the same time', () => {
    const bookings = [
      { start: 0, end: 10, quantity: 3 },
      { start: 10, end: 20, quantity: 3 },
    ];

    expect(getFreeQuantity(5, interval, bookings)).toBe(2);
  });

  test('clips the results to the request and ignores bookings that only touch its ends', () => {
    const bookings = [
      { start: -20, end: 0, quantity: 5 },
      { start: -10, end: 40, quantity: 2 },
      { start: 20, end: 40, quantity: 1 },
      { start: 30, end: 40, quantity: 5 },
    ];

    expect(getFreeQuantity(5, interval, bookings)).toBe(2);
  });

  test('returns all stock for an empty schedule and zero at full capacity', () => {
    expect(getFreeQuantity(5, interval, [])).toBe(5);
    expect(getFreeQuantity(5, interval, [{ start: 10, end: 20, quantity: 5 }])).toBe(0);
  });
});

describe('parseBookingInterval', () => {
  const india = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', minute: '2-digit', second: '2-digit',
  });

  test('accepts quarter-hour boundaries with different offsets', () => {
    const start = '2027-01-15T04:30:00Z';
    const end = '2027-01-15T10:15:00+05:30';

    expect(parseBookingInterval(start, end, india)).toEqual({
      start: Date.parse(start), end: Date.parse(end),
    });
  });

  test('accepts an interval that crosses midnight', () => {
    const start = '2027-01-15T23:45+05:30';
    const end = '2027-01-16T00:15+05:30';

    expect(parseBookingInterval(start, end, india)).toEqual({ start: Date.parse(start), end: Date.parse(end) });
  });

  test.each([
    '2027-01-15T10:05+05:30',
    '2027-01-15T10:10+05:30',
    '2027-01-15T10:00:01+05:30',
    '2027-01-15T10:00:00.001+05:30',
  ])('rejects a start between boundaries (%s)', (start) => {
    expect(() => parseBookingInterval(start, '2027-01-15T10:30+05:30', india))
      .toThrow('Start and end must align');
  });

  test.each([
    ['2027-01-15T10:00', '2027-01-15T10:30+05:30'],
    ['2027-02-29T10:00+05:30', '2027-03-01T10:30+05:30'],
    ['2027-01-15T10:30+05:30', '2027-01-15T10:00+05:30'],
    ['2027-01-15T04:30Z', '2027-01-15T10:00+05:30'],
  ])('rejects an invalid interval from %s to %s', (start, end) => {
    expect(() => parseBookingInterval(start, end, india)).toThrow('Send start and end as ISO 8601');
  });
});

test('deliberate failure to verify the CI gate', () => { expect(1).toBe(2); });
