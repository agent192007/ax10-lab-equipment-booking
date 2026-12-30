import { Module } from '@nestjs/common';
import { Database } from '../database';
import { AvailabilityService } from './availability.service';
import { EquipmentController } from './equipment.controller';
import { EquipmentRepository } from './equipment.repository';

@Module({
  controllers: [EquipmentController],
  providers: [Database, EquipmentRepository, AvailabilityService],
})
export class EquipmentModule {}
