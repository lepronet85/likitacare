import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

export interface HealthStatus {
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  // Reports that the process is up. It does not check any dependency yet.
  @Get()
  @ApiOperation({ summary: 'Liveness check of the API process' })
  @ApiOkResponse({
    description: 'Process is up',
    schema: {
      example: { status: 'ok', uptimeSeconds: 42, timestamp: '2026-12-18T12:00:00.000Z' },
    },
  })
  check(): HealthStatus {
    return {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
