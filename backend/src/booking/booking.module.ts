import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database';
import { EquipmentModule } from '../equipment/equipment.module';
import { BookingSettingsController } from './booking-settings.controller';
import { BookingController } from './booking.controller';
import { BookingRepository } from './booking.repository';
import { BookingService } from './booking.service';

@Module({
  imports: [DatabaseModule, EquipmentModule],
  controllers: [BookingController, BookingSettingsController],
  providers: [BookingRepository, BookingService],
})
export class BookingModule {}
