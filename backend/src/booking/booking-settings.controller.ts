import { Body, Controller, Get, Patch } from '@nestjs/common';
import { BookingService } from './booking.service';

@Controller('settings/booking')
export class BookingSettingsController {
  constructor(private readonly bookingService: BookingService) {}

  @Get()
  getPolicy() {
    return this.bookingService.getPolicy();
  }

  @Patch()
  updatePolicy(@Body() input: unknown) {
    return this.bookingService.updatePolicy(input);
  }
}
