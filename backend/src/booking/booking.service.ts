import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Database } from '../database';
import { EquipmentRepository } from '../equipment/equipment.repository';
import { assertUuid } from '../identifier';
import { getFreeQuantity } from './availability-calculator';
import { createLabClock, SLOT_MINUTES } from './booking-interval';
import { parseBookingRequest, parseBookingStatus } from './booking-request';
import { BookingRepository } from './booking.repository';

function bookingNotFound(): NotFoundException {
  return new NotFoundException({ code: 'BOOKING_NOT_FOUND', message: 'Booking was not found.' });
}

function startHasPassed(): ConflictException {
  return new ConflictException({ code: 'BOOKING_START_PASSED', message: 'The booking start time has passed.' });
}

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

  async lookupStatus(id: string, input: unknown) {
    assertUuid(id, 'BOOKING');
    const { studentName, studentRegNo } = (input ?? {}) as Record<string, unknown>;
    if (typeof studentName !== 'string' || !studentName.trim() ||
        typeof studentRegNo !== 'string' || !studentRegNo.trim()) {
      throw new BadRequestException({
        code: 'INVALID_STUDENT_DETAILS',
        message: 'A registration number and display name are required.',
      });
    }

    const match = await this.bookings.findStatus(id, studentName.trim(), studentRegNo.trim())
      .catch(bookingStorageError);
    if (!match) {
      throw new NotFoundException({
        code: 'BOOKING_NOT_FOUND',
        message: 'No booking matched those details.',
      });
    }

    const expired = match.status === 'PENDING' && match.startTime.getTime() <= Date.now();
    return { status: expired ? 'EXPIRED' : match.status };
  }

  async approve(bookingId: string) {
    assertUuid(bookingId, 'BOOKING');

    return this.database.transaction(async (client) => {
      const equipmentLocked = await this.bookings.lockEquipmentForBooking(bookingId, client);
      if (!equipmentLocked) {
        throw bookingNotFound();
      }

      const booking = await this.lockPendingBooking(bookingId, client);
      const interval = { start: booking.startTime.getTime(), end: booking.endTime.getTime() };
      if (interval.start <= Date.now()) {
        throw startHasPassed();
      }

      const schedule = await this.equipment.findApprovedSchedule(booking.equipmentId, interval, client);
      if (!schedule) {
        throw new Error('The booking equipment is missing.');
      }

      const available = getFreeQuantity(schedule.totalQuantity, interval, schedule.bookings);
      if (booking.quantity > available) {
        throw new ConflictException({
          code: 'INSUFFICIENT_AVAILABILITY',
          message: available === 1 ? 'Only 1 unit is available' : `Only ${available} units are available`,
          details: { available },
        });
      }

      const approved = await this.bookings.setDecision(bookingId, 'APPROVED', client);
      if (!approved) {
        throw startHasPassed();
      }

      return approved;
    }).catch(bookingStorageError);
  }

  async reject(bookingId: string) {
    assertUuid(bookingId, 'BOOKING');

    return this.database.transaction(async (client) => {
      await this.lockPendingBooking(bookingId, client);
      const rejected = await this.bookings.setDecision(bookingId, 'REJECTED', client);
      if (!rejected) {
        throw new Error('Could not save the booking rejection.');
      }

      return rejected;
    }).catch(bookingStorageError);
  }

  private async lockPendingBooking(bookingId: string, client: PoolClient) {
    const booking = await this.bookings.lockBooking(bookingId, client);
    if (!booking) {
      throw bookingNotFound();
    }

    if (booking.status !== 'PENDING') {
      throw new ConflictException({
        code: 'BOOKING_ALREADY_DECIDED',
        message: 'Only pending bookings can be approved or rejected.',
        details: { status: booking.status },
      });
    }

    return booking;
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
