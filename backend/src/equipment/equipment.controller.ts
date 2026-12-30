import { Controller, Get, InternalServerErrorException, Param, Query } from '@nestjs/common';
import { AvailabilityService } from './availability.service';
import { Equipment, EquipmentRepository } from './equipment.repository';

@Controller('equipment')
export class EquipmentController {
  constructor(
    private readonly equipmentRepository: EquipmentRepository,
    private readonly availability: AvailabilityService,
  ) {}

  @Get()
  async list(): Promise<Equipment[]> {
    try {
      return await this.equipmentRepository.list();
    } catch (cause) {
      throw new InternalServerErrorException(
        { code: 'INTERNAL_SERVER_ERROR', message: 'Could not read the equipment catalog.' },
        { cause },
      );
    }
  }

  @Get(':id/availability')
  checkAvailability(@Param('id') id: string, @Query('start') start: unknown, @Query('end') end: unknown) {
    return this.availability.check(id, start, end);
  }

  @Get(':id/availability/slots')
  getDailySlots(@Param('id') id: string, @Query('date') date: unknown) {
    return this.availability.dailySlots(id, date);
  }
}
