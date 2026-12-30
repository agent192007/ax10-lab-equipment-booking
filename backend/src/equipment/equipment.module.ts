import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database';
import { AvailabilityService } from './availability.service';
import { EquipmentController } from './equipment.controller';
import { EquipmentRepository } from './equipment.repository';

@Module({
  imports: [DatabaseModule],
  controllers: [EquipmentController],
  providers: [EquipmentRepository, AvailabilityService],
  exports: [EquipmentRepository],
})
export class EquipmentModule {}
