import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { BookingService } from './booking.service';

@Controller('bookings')
export class BookingController {
  constructor(private readonly bookings: BookingService) {}

  @Post()
  create(@Body() input: unknown) {
    return this.bookings.create(input);
  }

  @Get()
  list(@Query('status') status: unknown) {
    return this.bookings.list(status);
  }

  @Post(':id/status')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  lookupStatus(@Param('id') id: string, @Body() input: unknown) {
    return this.bookings.lookupStatus(id, input);
  }

  @Patch(':id/approve')
  approve(@Param('id') id: string) {
    return this.bookings.approve(id);
  }

  @Patch(':id/reject')
  reject(@Param('id') id: string) {
    return this.bookings.reject(id);
  }
}
