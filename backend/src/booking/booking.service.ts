import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Database } from '../database';
import { EquipmentRepository } from '../equipment/equipment.repository';
import { createLabClock, SLOT_MINUTES } from './booking-interval';
import { parseBookingRequest, parseBookingStatus } from './booking-request';
import { BookingRepository } from './booking.repository';

function bookingStorageError(cause: unknown): never {
  if (cause instanceof HttpException) {
    throw cause;
  }

  throw new InternalServerErrorException(
    { code: 'INTERNAL_SERVER_ERROR', message: 'Could not access booking data.' },
    { cause },
  );
}

@Injectable()
export class BookingService {
  private readonly labClock = createLabClock();

  constructor(
    private readonly database: Database,
    private readonly bookings: BookingRepository,
    private readonly equipment: EquipmentRepository,
  ) {}

  async create(input: unknown) {
    const request = parseBookingRequest(input, this.labClock);

    return this.database.transaction(async (client) => {
      const totalQuantity = await this.equipment.findTotalQuantity(request.equipmentId, client);
      if (totalQuantity === null) {
        throw new NotFoundException({ code: 'EQUIPMENT_NOT_FOUND', message: 'Equipment was not found.' });
      }

      if (request.quantity > totalQuantity) {
        throw new BadRequestException({
          code: 'INVALID_BOOKING_QUANTITY',
          message: 'Quantity cannot exceed the total inventory for this equipment.',
          details: { totalQuantity },
        });
      }

      const maxBookingMinutes = await this.bookings.getMaxBookingMinutes(client);
      const maxBookingHours = maxBookingMinutes / 60;
      if (request.start <= Date.now()) {
        throw new BadRequestException({
          code: 'BOOKING_START_NOT_IN_FUTURE',
          message: 'The booking must start in the future.',
        });
      }

      if (request.end - request.start > maxBookingMinutes * 60_000) {
        throw new BadRequestException({
          code: 'BOOKING_DURATION_EXCEEDED',
          message: `A booking cannot exceed ${maxBookingHours} hours.`,
          details: { maxBookingHours },
        });
      }

      return this.bookings.insert(request, client);
    }).catch(bookingStorageError);
  }

  async list(statusInput: unknown) {
    return this.bookings.list(parseBookingStatus(statusInput)).catch(bookingStorageError);
  }

  async getPolicy() {
    const minutes = await this.bookings.getMaxBookingMinutes().catch(bookingStorageError);
    return { maxBookingHours: minutes / 60 };
  }

  async updatePolicy(input: unknown) {
    const hours = input && typeof input === 'object' && 'maxBookingHours' in input
      ? input.maxBookingHours
      : undefined;
    const minutes = typeof hours === 'number' ? hours * 60 : NaN;

    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 2_147_483_647 || minutes % SLOT_MINUTES !== 0) {
      throw new BadRequestException({
        code: 'INVALID_MAX_BOOKING_HOURS',
        message: 'Set a positive number of hours in 15-minute increments, such as 1.5 or 24.',
      });
    }

    const savedMinutes = await this.bookings.updateMaxBookingMinutes(minutes).catch(bookingStorageError);
    return { maxBookingHours: savedMinutes / 60 };
  }
}
