import { Injectable } from '@nestjs/common';
import { merge, Observable, Subject, interval } from 'rxjs';
import { map } from 'rxjs/operators';

export type RealtimeEventType = 'vitals' | 'alarm' | 'monitor';

export interface RealtimeEnvelope {
  type: RealtimeEventType | 'connected' | 'heartbeat';
  data: unknown;
  timestamp: string;
}

/**
 * In-process pub/sub for Server-Sent Events. Controllers and services publish
 * envelopes; every connected browser receives them through GET /api/realtime.
 */
@Injectable()
export class RealtimeService {
  private readonly events$ = new Subject<RealtimeEnvelope>();

  publish(type: RealtimeEventType, data: unknown): void {
    this.events$.next({ type, data, timestamp: new Date().toISOString() });
  }

  stream(): Observable<{ data: string }> {
    const now = new Date().toISOString();
    const connected: RealtimeEnvelope = { type: 'connected', data: { timestamp: now }, timestamp: now };
    const heartbeats = interval(15_000).pipe(
      map((): RealtimeEnvelope => {
        const timestamp = new Date().toISOString();
        return { type: 'heartbeat', data: { timestamp }, timestamp };
      }),
    );
    return merge(
      new Observable<RealtimeEnvelope>((subscriber) => {
        subscriber.next(connected);
      }),
      this.events$,
      heartbeats,
    ).pipe(map((event) => ({ data: JSON.stringify(event) })));
  }
}
