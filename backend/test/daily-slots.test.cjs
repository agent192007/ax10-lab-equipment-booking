const { getBookingDay } = require('../dist/booking/booking-day');
const { AvailabilityService } = require('../dist/equipment/availability.service');

describe('getBookingDay', () => {
  test('bounds a normal day by local midnight and returns 96 quarter-hour slots', () => {
    const day = getBookingDay('2027-01-15', 'Asia/Kolkata');

    expect(day.interval).toEqual({
      start: Date.parse('2027-01-14T18:30Z'), end: Date.parse('2027-01-15T18:30Z'),
    });
    expect(day.slots).toHaveLength(96);
    expect(day.slots[0].start).toBe(day.interval.start);
    expect(day.slots.at(-1).end).toBe(day.interval.end);
  });

  test.each([
    ['2027-03-14', 92],
    ['2027-11-07', 100],
  ])('returns continuous, distinct slots for the clock change on %s', (date, count) => {
    const day = getBookingDay(date, 'America/New_York');

    expect(day.slots).toHaveLength(count);
    expect(day.slots.every((slot, index) => index === 0 || day.slots[index - 1].end === slot.start)).toBe(true);
  });

  test.each([
    undefined,
    '2027-02-29',
    '2027-01-15T00:00Z',
    ['2027-01-15', '2027-01-16'],
  ])('rejects invalid or ambiguous dates (%j)', (date) => {
    expect(() => getBookingDay(date, 'Asia/Kolkata')).toThrow('Send a valid date');
  });

  test('rejects a calendar date skipped by a time zone change', () => {
    expect(() => getBookingDay('2011-12-30', 'Pacific/Apia')).toThrow('Send a valid date');
  });
});

test('one schedule read supplies every slot, including overlap into the day', async () => {
  const equipmentId = '2d068b66-cc21-43b9-9940-0f0edfef5906';
  const originalTimeZone = process.env.LAB_TIME_ZONE;
  process.env.LAB_TIME_ZONE = 'Asia/Kolkata';
  const repository = {
    findApprovedSchedule: jest.fn().mockResolvedValue({
      equipmentId,
      totalQuantity: 5,
      bookings: [{
        start: Date.parse('2027-01-14T23:45+05:30'),
        end: Date.parse('2027-01-15T00:10+05:30'),
        quantity: 3,
      }],
    }),
  };

  try {
    const result = await new AvailabilityService(repository).dailySlots(equipmentId, '2027-01-15');

    expect(repository.findApprovedSchedule).toHaveBeenCalledTimes(1);
    expect(repository.findApprovedSchedule).toHaveBeenCalledWith(equipmentId, {
      start: Date.parse('2027-01-14T18:30Z'), end: Date.parse('2027-01-15T18:30Z'),
    });
    expect(result).toMatchObject({ equipmentId, date: '2027-01-15', timeZone: 'Asia/Kolkata', slotMinutes: 15 });
    expect(result.slots).toHaveLength(96);
    expect(result.slots[0].freeQuantity).toBe(2);
    expect(result.slots[1].freeQuantity).toBe(5);
  } finally {
    if (originalTimeZone === undefined) {
      delete process.env.LAB_TIME_ZONE;
    } else {
      process.env.LAB_TIME_ZONE = originalTimeZone;
    }
  }
});
