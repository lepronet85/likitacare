import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { CommandDto } from './command-builder.js';
import { CommandsService } from './commands.service.js';

@Controller('monitors/:deviceId/commands')
export class CommandsController {
  constructor(private readonly commands: CommandsService) {}

  @Post()
  @HttpCode(200)
  send(@Param('deviceId') deviceId: string, @Body() dto: CommandDto) {
    return this.commands.send(deviceId, dto);
  }
}
