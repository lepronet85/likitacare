import { Controller, Sse } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Observable } from 'rxjs';
import { RealtimeService } from './realtime.service.js';

@ApiTags('realtime')
@Controller('realtime')
export class RealtimeController {
  constructor(private readonly realtime: RealtimeService) {}

  @Sse()
  @ApiOperation({
    summary: 'Server-Sent Events stream of live vitals, alarm and monitor updates',
    description:
      'Each SSE message is `data: {"type":"connected|heartbeat|vitals|alarm|monitor","data":...,"timestamp":"..."}`. A heartbeat is sent every 15 seconds.',
  })
  @ApiProduces('text/event-stream')
  @ApiOkResponse({ description: 'Persistent text/event-stream response (one JSON envelope per SSE message)' })
  stream(): Observable<MessageEvent> {
    return this.realtime.stream();
  }
}
