import { Module } from '@nestjs/common';
import { Database } from '../database';
import { EquipmentController } from './equipment.controller';
import { EquipmentRepository } from './equipment.repository';

@Module({
  controllers: [EquipmentController],
  providers: [Database, EquipmentRepository],
})
export class EquipmentModule {}
