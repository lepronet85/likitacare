import { Controller, Get } from '@nestjs/common';
import { MonitorsService } from './monitors.service.js';

@Controller('monitors')
export class MonitorsController {
  constructor(private readonly monitors: MonitorsService) {}

  @Get()
  findAll() {
    return this.monitors.findAll();
  }
}
