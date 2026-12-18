import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './database/prisma.module.js';
import { IngestionModule } from './ingestion/ingestion.module.js';
import { MonitorsModule } from './monitors/monitors.module.js';

/**
 * Prisma (PostgreSQL through the pg driver adapter) stores measurements and alarms.
 * Connection settings come from environment variables (see .env.example).
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../../.env'] }),
    PrismaModule,
    HealthModule,
    IngestionModule,
    MonitorsModule,
  ],
})
export class AppModule {}
