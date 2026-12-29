import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { EquipmentModule } from './equipment/equipment.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(EquipmentModule);
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
}

void bootstrap();
