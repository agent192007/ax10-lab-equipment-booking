import { BadRequestException } from '@nestjs/common';
import { assertEquipmentId } from '../equipment/equipment-id';
import { parseBookingInterval } from './booking-interval';
import type { BookingInterval } from './booking-interval';

const bookingStatuses = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type BookingStatus = typeof bookingStatuses[number];

export interface BookingRequest extends BookingInterval {
  equipmentId: string;
  studentRegNo: string;
  studentName: string;
  quantity: number;
}

export function parseBookingRequest(input: unknown, labClock: Intl.DateTimeFormat): BookingRequest {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException({ code: 'INVALID_BOOKING_REQUEST', message: 'Send a booking request as a JSON object.' });
  }

  const { equipmentId, studentRegNo, studentName, quantity, startTime, endTime } = input as Record<string, unknown>;
  assertEquipmentId(equipmentId);

  if (typeof studentRegNo !== 'string' || !studentRegNo.trim() ||
      typeof studentName !== 'string' || !studentName.trim()) {
    throw new BadRequestException({
      code: 'INVALID_STUDENT_DETAILS',
      message: 'A registration number and display name are required.',
    });
  }

  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1) {
    throw new BadRequestException({
      code: 'INVALID_BOOKING_QUANTITY',
      message: 'Quantity must be a positive integer.',
    });
  }

  return {
    equipmentId,
    studentRegNo: studentRegNo.trim(),
    studentName: studentName.trim(),
    quantity,
    ...parseBookingInterval(startTime, endTime, labClock),
  };
}

export function parseBookingStatus(input: unknown): BookingStatus | undefined {
  if (input === undefined) {
    return undefined;
  }

  const status = bookingStatuses.find((validStatus) => validStatus === input);
  if (!status) {
    throw new BadRequestException({
      code: 'INVALID_BOOKING_STATUS',
      message: 'Status must be PENDING, APPROVED or REJECTED.',
    });
  }

  return status;
}
