import { Module } from '@nestjs/common';
import { BookingModule } from './booking/booking.module';
import { EquipmentModule } from './equipment/equipment.module';

@Module({ imports: [EquipmentModule, BookingModule] })
export class AppModule {}
