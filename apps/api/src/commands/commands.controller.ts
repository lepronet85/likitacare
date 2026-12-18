import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { CommandDto } from './command-builder.js';
import { CommandsService } from './commands.service.js';

@ApiTags('commands')
@Controller('monitors/:deviceId/commands')
export class CommandsController {
  constructor(private readonly commands: CommandsService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Send a command to a monitor simulator',
    description:
      'Validation, MQTT QoS 1 publication and state update. Examples: {"command":"stop"}, {"command":"start"}, {"command":"set-parameters","spo2":true,"temperature":false}, {"command":"set-threshold","parameter":"temperature","operator":"lt","value":30}, {"command":"remove-threshold","parameter":"temperature","operator":"lt"}, {"command":"set-scenario","scenario":"fever"}.',
  })
  @ApiParam({ name: 'deviceId', example: 'MON-001' })
  @ApiBody({ type: CommandDto, examples: { setThreshold: { value: { command: 'set-threshold', parameter: 'temperature', operator: 'lt', value: 30 } }, stop: { value: { command: 'stop' } } } })
  @ApiOkResponse({
    description: 'Command published; monitor view after update and alarms closed locally by remove-threshold',
    schema: {
      example: {
        command: { command: 'set-threshold', parameter: 'temperature', operator: 'lt', value: 30 },
        monitor: { deviceId: 'MON-001', running: true, thresholds: [{ parameter: 'temperature', operator: 'lt', value: 30 }] },
        clearedAlarms: [],
      },
    },
  })
  send(@Param('deviceId') deviceId: string, @Body() dto: CommandDto) {
    return this.commands.send(deviceId, dto);
  }
}
