import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { getFreeQuantity } from '../booking/availability-calculator';
import { getBookingDay } from '../booking/booking-day';
import { parseBookingInterval, SLOT_MINUTES } from '../booking/booking-interval';
import type { BookingInterval } from '../booking/booking-interval';
import { EquipmentRepository } from './equipment.repository';

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

@Injectable()
export class AvailabilityService {
  private readonly timeZone = process.env.LAB_TIME_ZONE ?? 'Asia/Kolkata';
  private readonly labClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: this.timeZone,
    minute: '2-digit',
    second: '2-digit',
  });

  constructor(private readonly equipmentRepository: EquipmentRepository) {}

  async check(equipmentId: string, start: unknown, end: unknown) {
    this.validateEquipmentId(equipmentId);
    const interval = parseBookingInterval(start, end, this.labClock);
    const schedule = await this.loadSchedule(equipmentId, interval);

    return {
      equipmentId: schedule.equipmentId,
      totalQuantity: schedule.totalQuantity,
      freeQuantity: getFreeQuantity(schedule.totalQuantity, interval, schedule.bookings),
    };
  }

  async dailySlots(equipmentId: string, dateInput: unknown) {
    this.validateEquipmentId(equipmentId);
    const day = getBookingDay(dateInput, this.timeZone);
    const schedule = await this.loadSchedule(equipmentId, day.interval);

    return {
      equipmentId: schedule.equipmentId,
      totalQuantity: schedule.totalQuantity,
      date: day.date,
      timeZone: this.timeZone,
      slotMinutes: SLOT_MINUTES,
      slots: day.slots.map((slot) => ({
        start: new Date(slot.start).toISOString(),
        end: new Date(slot.end).toISOString(),
        freeQuantity: getFreeQuantity(schedule.totalQuantity, slot, schedule.bookings),
      })),
    };
  }

  private validateEquipmentId(equipmentId: string): void {
    if (!uuid.test(equipmentId)) {
      throw new BadRequestException({
        code: 'INVALID_EQUIPMENT_ID',
        message: 'Equipment ID must be a UUID.',
      });
    }
  }

  private async loadSchedule(equipmentId: string, interval: BookingInterval) {
    const schedule = await this.equipmentRepository.findApprovedSchedule(equipmentId, interval).catch((cause) => {
      throw new InternalServerErrorException(
        { code: 'INTERNAL_SERVER_ERROR', message: 'Could not check equipment availability.' },
        { cause },
      );
    });

    if (!schedule) {
      throw new NotFoundException({ code: 'EQUIPMENT_NOT_FOUND', message: 'Equipment was not found.' });
    }

    return schedule;
  }
}
