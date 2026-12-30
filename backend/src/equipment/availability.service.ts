import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { getFreeQuantity } from '../booking/availability-calculator';
import { getBookingDay } from '../booking/booking-day';
import { createLabClock, getLabTimeZone, parseBookingInterval, SLOT_MINUTES } from '../booking/booking-interval';
import type { BookingInterval } from '../booking/booking-interval';
import { assertUuid } from '../identifier';
import { EquipmentRepository } from './equipment.repository';

@Injectable()
export class AvailabilityService {
  private readonly timeZone = getLabTimeZone();
  private readonly labClock = createLabClock(this.timeZone);

  constructor(private readonly equipmentRepository: EquipmentRepository) {}

  async check(equipmentId: string, start: unknown, end: unknown) {
    assertUuid(equipmentId, 'EQUIPMENT');
    const interval = parseBookingInterval(start, end, this.labClock);
    const schedule = await this.loadSchedule(equipmentId, interval);

    return {
      equipmentId: schedule.equipmentId,
      totalQuantity: schedule.totalQuantity,
      freeQuantity: getFreeQuantity(schedule.totalQuantity, interval, schedule.bookings),
    };
  }

  async dailySlots(equipmentId: string, dateInput: unknown) {
    assertUuid(equipmentId, 'EQUIPMENT');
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
