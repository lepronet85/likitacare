import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { IngestionStore } from './ingestion-store.js';
import { MqttIngestionService } from './mqtt-ingestion.service.js';

@Module({
  imports: [PrismaModule],
  providers: [IngestionStore, MqttIngestionService],
  exports: [IngestionStore],
})
export class IngestionModule {}
