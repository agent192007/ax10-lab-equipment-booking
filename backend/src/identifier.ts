import { BadRequestException } from '@nestjs/common';

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function assertUuid(value: unknown, resource: 'EQUIPMENT' | 'BOOKING'): asserts value is string {
  if (typeof value !== 'string' || !uuid.test(value)) {
    const name = resource === 'EQUIPMENT' ? 'Equipment' : 'Booking';
    throw new BadRequestException({
      code: `INVALID_${resource}_ID`,
      message: `${name} ID must be a UUID.`,
    });
  }
}
