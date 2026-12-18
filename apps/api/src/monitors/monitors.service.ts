import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

@Injectable()
export class MonitorsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lists every known monitor with its latest ingestion state.
   * Live values and alarms are added in the MQTT ingestion step.
   */
  findAll() {
    return this.prisma.monitor.findMany({
      orderBy: { deviceId: 'asc' },
    });
  }
}
