import { BadRequestException } from '@nestjs/common';

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function assertEquipmentId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !uuid.test(value)) {
    throw new BadRequestException({
      code: 'INVALID_EQUIPMENT_ID',
      message: 'Equipment ID must be a UUID.',
    });
  }
}
