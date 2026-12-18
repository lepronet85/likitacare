import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { IngestionStore } from './ingestion-store.js';
import { MqttIngestionService } from './mqtt-ingestion.service.js';
import { SimulatorSyncService } from './simulator-sync.service.js';

@Module({
  imports: [PrismaModule, RealtimeModule],
  providers: [IngestionStore, SimulatorSyncService, MqttIngestionService],
  exports: [IngestionStore, MqttIngestionService, SimulatorSyncService],
})
export class IngestionModule {}
