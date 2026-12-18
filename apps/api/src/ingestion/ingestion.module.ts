import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { IngestionStore } from './ingestion-store.js';
import { MqttIngestionService } from './mqtt-ingestion.service.js';

@Module({
  imports: [PrismaModule, RealtimeModule],
  providers: [IngestionStore, MqttIngestionService],
  exports: [IngestionStore, MqttIngestionService],
})
export class IngestionModule {}
