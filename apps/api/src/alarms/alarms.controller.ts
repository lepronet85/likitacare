import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AckAlarmDto, ListAlarmsQueryDto } from './alarms.dto.js';
import { AlarmsService } from './alarms.service.js';

@Controller('alarms')
export class AlarmsController {
  constructor(private readonly alarms: AlarmsService) {}

  @Get()
  findAll(@Query() query: ListAlarmsQueryDto) {
    return this.alarms.listAlarms(query);
  }

  @Post(':alertId/ack')
  acknowledge(@Param('alertId') alertId: string, @Body() dto: AckAlarmDto) {
    return this.alarms.acknowledge(alertId, dto);
  }
}
