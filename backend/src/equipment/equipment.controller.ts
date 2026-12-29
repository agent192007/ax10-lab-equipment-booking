import { Controller, Get, InternalServerErrorException } from '@nestjs/common';
import { Equipment, EquipmentRepository } from './equipment.repository';

@Controller('equipment')
export class EquipmentController {
  constructor(private readonly equipmentRepository: EquipmentRepository) {}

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
}
