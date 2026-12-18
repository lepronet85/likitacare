import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { EventsQueryDto, MeasurementsQueryDto } from './monitors.dto.js';
import { MonitorsService } from './monitors.service.js';

@ApiTags('monitors')
@Controller('monitors')
export class MonitorsController {
  constructor(private readonly monitors: MonitorsService) {}

  @Get()
  @ApiOperation({ summary: 'List monitors with latest vitals, thresholds and active alarms' })
  @ApiOkResponse({
    description: 'All known monitors, ordered by deviceId',
    schema: {
      example: [
        {
          deviceId: 'MON-002',
          patientId: 'PAT-0002',
          scenario: 'desaturation',
          running: true,
          spo2Enabled: true,
          temperatureEnabled: true,
          lastSequence: 128,
          lastReceivedAt: '2026-12-18T12:00:00.000Z',
          lastMeasurementAt: '2026-12-18T12:00:00.000Z',
          latest: {
            sequence: 128,
            timestamp: '2026-12-18T12:00:00.000Z',
            scenario: 'desaturation',
            spo2: 86,
            temperature: 36.9,
            receivedAt: '2026-12-18T12:00:00.010Z',
          },
          thresholds: [{ parameter: 'spo2', operator: 'lt', value: 90 }],
          activeAlarms: [],
        },
      ],
    },
  })
  findAll() {
    return this.monitors.listMonitors();
  }

  @Get(':deviceId/measurements')
  @ApiOperation({ summary: 'History of measurements for a monitor over a period (cursor paginated, ascending)' })
  @ApiParam({ name: 'deviceId', example: 'MON-002' })
  @ApiOkResponse({
    description: 'Page of measurements and the cursor for the next page (null when done)',
    schema: {
      example: {
        items: [
          {
            id: '19404',
            deviceId: 'MON-002',
            sequence: 128,
            timestamp: '2026-12-18T12:00:00.000Z',
            scenario: 'desaturation',
            spo2: 86,
            temperature: 36.9,
            receivedAt: '2026-12-18T12:00:00.010Z',
          },
        ],
        nextCursor: '19404',
      },
    },
  })
  getMeasurements(@Param('deviceId') deviceId: string, @Query() query: MeasurementsQueryDto) {
    return this.monitors.getMeasurements(deviceId, query);
  }

  @Get(':deviceId/events')
  @ApiOperation({ summary: 'Event journal for a monitor (alarms, commands, sequence gaps and resets)' })
  @ApiParam({ name: 'deviceId', example: 'MON-002' })
  @ApiOkResponse({
    description: 'Events ordered from newest to oldest',
    schema: {
      example: {
        items: [
          {
            id: '42',
            deviceId: 'MON-002',
            timestamp: '2026-12-18T12:00:05.000Z',
            kind: 'alarm_raised',
            payload: { alertId: 'uuid', type: 'threshold', severity: 'critical', value: 89 },
          },
        ],
        nextCursor: null,
      },
    },
  })
  getEvents(@Param('deviceId') deviceId: string, @Query() query: EventsQueryDto) {
    return this.monitors.getEvents(deviceId, query);
  }

  @Get(':deviceId')
  @ApiOperation({ summary: 'Get one monitor with latest vitals, thresholds and active alarms' })
  @ApiParam({ name: 'deviceId', example: 'MON-002' })
  @ApiOkResponse({ description: 'Monitor view (404 when unknown)' })
  findOne(@Param('deviceId') deviceId: string) {
    return this.monitors.getMonitor(deviceId);
  }
}
