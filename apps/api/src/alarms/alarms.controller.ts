import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { AckAlarmDto, ListAlarmsQueryDto } from './alarms.dto.js';
import { AlarmsService } from './alarms.service.js';

const ALARM_EXAMPLE = {
  alertId: '4f8f5ce0-a03a-42c3-b322-23e9a6bb63d3',
  deviceId: 'MON-002',
  patientId: 'PAT-0002',
  type: 'threshold',
  severity: 'critical',
  parameter: 'spo2',
  operator: 'lt',
  threshold: 90,
  message: 'SpO2 86 % < 90 %',
  raisedAt: '2026-12-18T12:00:00.000Z',
  raisedValue: 86,
  clearedAt: null,
  clearedValue: null,
  lastEventAt: '2026-12-18T12:00:00.000Z',
  active: true,
  acknowledgedAt: null,
  acknowledgedBy: null,
  acknowledgeReason: null,
};

@ApiTags('alarms')
@Controller('alarms')
export class AlarmsController {
  constructor(private readonly alarms: AlarmsService) {}

  @Get()
  @ApiOperation({ summary: 'List active and/or past alarms' })
  @ApiOkResponse({ description: 'Alarms ordered by raisedAt descending', schema: { example: [ALARM_EXAMPLE] } })
  findAll(@Query() query: ListAlarmsQueryDto) {
    return this.alarms.listAlarms(query);
  }

  @Post(':alertId/ack')
  @ApiOperation({ summary: 'Acknowledge an active alarm (idempotent)', description: 'Stores who acknowledged, when and why. A second acknowledgement keeps the first one.' })
  @ApiParam({ name: 'alertId', example: '4f8f5ce0-a03a-42c3-b322-23e9a6bb63d3' })
  @ApiBody({ type: AckAlarmDto })
  @ApiOkResponse({ description: 'Alarm with acknowledgement fields', schema: { example: { ...ALARM_EXAMPLE, acknowledgedAt: '2026-12-18T12:01:00.000Z', acknowledgedBy: 'A. Moussa', acknowledgeReason: 'Patient vérifié' } } })
  acknowledge(@Param('alertId') alertId: string, @Body() dto: AckAlarmDto) {
    return this.alarms.acknowledge(alertId, dto);
  }
}
