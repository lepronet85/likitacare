import { Module } from '@nestjs/common';
import { IngestionModule } from '../ingestion/ingestion.module.js';
import { MonitorsModule } from '../monitors/monitors.module.js';
import { CommandsController } from './commands.controller.js';
import { CommandsService } from './commands.service.js';

@Module({
  imports: [IngestionModule, MonitorsModule],
  controllers: [CommandsController],
  providers: [CommandsService],
})
export class CommandsModule {}
