import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import type { RealtimeEnvelope } from './models';

export type RealtimeConnection = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

/**
 * Wraps the browser EventSource for GET /api/realtime.
 * EventSource reconnects automatically on network errors; a manual retry timer
 * covers cases where the browser closes the stream (e.g. HTTP error status).
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private source: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private stopped = false;

  private readonly eventsSubject = new Subject<RealtimeEnvelope>();
  readonly events$ = this.eventsSubject.asObservable();
  readonly status = signal<RealtimeConnection>('connecting');

  connect(): void {
    if (this.source || typeof EventSource === 'undefined') {
      if (typeof EventSource === 'undefined') {
        this.status.set('disconnected');
      }
      return;
    }
    this.stopped = false;
    this.openStream();
  }

  disconnect(): void {
    this.stopped = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeSource();
    this.status.set('disconnected');
  }

  private openStream(): void {
    if (this.stopped || this.source) {
      return;
    }
    this.status.update((current) => (current === 'connected' ? 'reconnecting' : current === 'reconnecting' ? 'reconnecting' : 'connecting'));
    let source: EventSource;
    try {
      source = new EventSource('/api/realtime');
    } catch {
      this.status.set('disconnected');
      this.scheduleReconnect();
      return;
    }
    this.source = source;

    source.onopen = () => {
      if (this.source === source) {
        this.status.set('connected');
      }
    };

    source.onmessage = (event: MessageEvent<string>) => {
      if (this.source !== source) {
        return;
      }
      try {
        const envelope = JSON.parse(event.data) as RealtimeEnvelope;
        if (envelope.type === 'connected') {
          this.status.set('connected');
        }
        this.eventsSubject.next(envelope);
      } catch {
        // Ignore malformed SSE frames rather than breaking the stream.
      }
    };

    source.onerror = () => {
      if (this.source !== source || this.stopped) {
        return;
      }
      const closed = source.readyState === EventSource.CLOSED;
      this.status.set(closed ? 'disconnected' : 'reconnecting');
      if (closed) {
        this.closeSource();
        this.scheduleReconnect();
      }
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer !== null) {
      return;
    }
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openStream();
    }, 3_000);
  }

  private closeSource(): void {
    if (!this.source) {
      return;
    }
    this.source.onopen = null;
    this.source.onmessage = null;
    this.source.onerror = null;
    this.source.close();
    this.source = null;
  }
}
