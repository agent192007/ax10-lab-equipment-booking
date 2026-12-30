const { BookingService } = require('../dist/booking/booking.service');

const equipmentId = '2d068b66-cc21-43b9-9940-0f0edfef5906';
const overnight = {
  equipmentId,
  studentRegNo: ' 0017 ',
  studentName: ' Lab Student ',
  quantity: 2,
  startTime: '2027-01-15T23:30+05:30',
  endTime: '2027-01-16T01:00+05:30',
};

describe('booking requests and policy', () => {
  const client = {};
  let bookingService;
  let repository;

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-15T12:00Z'));
    repository = {
      getMaxBookingMinutes: jest.fn().mockResolvedValue(90),
      insert: jest.fn().mockResolvedValue({ status: 'PENDING' }),
      list: jest.fn().mockResolvedValue([]),
      updateMaxBookingMinutes: jest.fn().mockImplementation(async (minutes) => minutes),
    };
    const database = { transaction: async (operation) => operation(client) };
    const equipment = { findTotalQuantity: jest.fn().mockResolvedValue(5) };
    bookingService = new BookingService(database, repository, equipment);
  });

  afterEach(() => jest.restoreAllMocks());

  test('accepts an overnight request at the cap and preserves leading zeros in the registration number', async () => {
    await expect(bookingService.create(overnight)).resolves.toEqual({ status: 'PENDING' });
    expect(repository.getMaxBookingMinutes).toHaveBeenCalledWith(client);
    expect(repository.insert).toHaveBeenCalledWith(expect.objectContaining({
      equipmentId, studentRegNo: '0017', studentName: 'Lab Student',
    }), client);
  });

  test('uses the new cap for the next request', async () => {
    repository.getMaxBookingMinutes.mockResolvedValueOnce(75);
    await expect(bookingService.create(overnight)).rejects.toThrow('A booking cannot exceed 1.25 hours.');
    expect(repository.insert).not.toHaveBeenCalled();
  });

  test('rejects starts that have already passed', async () => {
    const request = { ...overnight, startTime: '2027-01-15T17:30+05:30', endTime: '2027-01-15T18:00+05:30' };
    await expect(bookingService.create(request)).rejects.toThrow('The booking must start in the future.');
    expect(repository.insert).not.toHaveBeenCalled();
  });

  test('saves the cap as whole minutes', async () => {
    await expect(bookingService.updatePolicy({ maxBookingHours: 1.25 })).resolves.toEqual({ maxBookingHours: 1.25 });
    expect(repository.updateMaxBookingMinutes).toHaveBeenCalledWith(75);
  });

  test.each([0, -1, 1.1, '24', 50_000_000])('rejects an invalid cap (%j)', async (maxBookingHours) => {
    await expect(bookingService.updatePolicy({ maxBookingHours })).rejects.toThrow('Set a positive number of hours');
    expect(repository.updateMaxBookingMinutes).not.toHaveBeenCalled();
  });

  test('passes valid filters to the repository and rejects an invalid status', async () => {
    await bookingService.list('PENDING');
    expect(repository.list).toHaveBeenCalledWith('PENDING');
    await expect(bookingService.list('ALL')).rejects.toThrow('Status must be PENDING, APPROVED or REJECTED.');
    expect(repository.list).toHaveBeenCalledTimes(1);
  });
});
