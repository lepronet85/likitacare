import { Controller, Get, Param, Query } from '@nestjs/common';
import { EventsQueryDto, MeasurementsQueryDto } from './monitors.dto.js';
import { MonitorsService } from './monitors.service.js';

@Controller('monitors')
export class MonitorsController {
  constructor(private readonly monitors: MonitorsService) {}

  @Get()
  findAll() {
    return this.monitors.listMonitors();
  }

  @Get(':deviceId/measurements')
  getMeasurements(@Param('deviceId') deviceId: string, @Query() query: MeasurementsQueryDto) {
    return this.monitors.getMeasurements(deviceId, query);
  }

  @Get(':deviceId/events')
  getEvents(@Param('deviceId') deviceId: string, @Query() query: EventsQueryDto) {
    return this.monitors.getEvents(deviceId, query);
  }

  @Get(':deviceId')
  findOne(@Param('deviceId') deviceId: string) {
    return this.monitors.getMonitor(deviceId);
  }
}
