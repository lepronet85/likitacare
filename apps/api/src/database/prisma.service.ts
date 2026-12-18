import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { buildDatabaseUrl } from './database-url.js';

/**
 * Single PrismaClient for the whole app (Nest singleton).
 *
 * Prisma 7 uses a driver adapter: queries go through node-postgres (pg) with a
 * connection pool instead of Prisma's own Rust query engine binary.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(config: ConfigService) {
    const connectionString =
      config.get<string>('DATABASE_URL') ??
      buildDatabaseUrl({
        DB_USER: config.get<string>('DB_USER'),
        DB_PASSWORD: config.get<string>('DB_PASSWORD'),
        DB_HOST: config.get<string>('DB_HOST'),
        DB_PORT: config.get<string>('DB_PORT'),
        DB_NAME: config.get<string>('DB_NAME'),
      });
    super({ adapter: new PrismaPg({ connectionString }) });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
