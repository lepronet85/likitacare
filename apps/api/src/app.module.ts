import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AlarmsModule } from './alarms/alarms.module.js';
import { CommandsModule } from './commands/commands.module.js';
import { PrismaModule } from './database/prisma.module.js';
import { HealthModule } from './health/health.module.js';
import { IngestionModule } from './ingestion/ingestion.module.js';
import { MonitorsModule } from './monitors/monitors.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';

/**
 * Prisma (PostgreSQL through the pg driver adapter) stores measurements and alarms.
 * Connection settings come from environment variables (see .env.example).
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../../.env'] }),
    PrismaModule,
    RealtimeModule,
    HealthModule,
    IngestionModule,
    MonitorsModule,
    AlarmsModule,
    CommandsModule,
  ],
})
export class AppModule {}
