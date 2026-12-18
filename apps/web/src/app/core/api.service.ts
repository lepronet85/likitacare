import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AlarmListQuery,
  AlarmView,
  EventsPage,
  MeasurementQuery,
  MeasurementsPage,
  MonitorView,
  SendCommandRequest,
  SendCommandResponse,
  SeriesResponse,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  getMonitors(): Observable<MonitorView[]> {
    return this.http.get<MonitorView[]>('/api/monitors');
  }

  getMonitor(deviceId: string): Observable<MonitorView> {
    return this.http.get<MonitorView>(`/api/monitors/${encodeURIComponent(deviceId)}`);
  }

  getMeasurements(deviceId: string, query: MeasurementQuery = {}): Observable<MeasurementsPage> {
    return this.http.get<MeasurementsPage>(`/api/monitors/${encodeURIComponent(deviceId)}/measurements`, {
      params: this.toParams(query),
    });
  }

  getSeries(
    deviceId: string,
    query: { from?: string; to?: string; points?: number } = {},
  ): Observable<SeriesResponse> {
    return this.http.get<SeriesResponse>(`/api/monitors/${encodeURIComponent(deviceId)}/series`, {
      params: this.toParams(query),
    });
  }

  getEvents(deviceId: string, query: { from?: string; to?: string; limit?: number } = {}): Observable<EventsPage> {
    return this.http.get<EventsPage>(`/api/monitors/${encodeURIComponent(deviceId)}/events`, {
      params: this.toParams(query),
    });
  }

  getAlarms(query: AlarmListQuery = {}): Observable<AlarmView[]> {
    return this.http.get<AlarmView[]>('/api/alarms', { params: this.toParams(query) });
  }

  acknowledgeAlarm(alertId: string, body: { acknowledgedBy: string; reason: string }): Observable<AlarmView> {
    return this.http.post<AlarmView>(`/api/alarms/${encodeURIComponent(alertId)}/ack`, body);
  }

  sendCommand(deviceId: string, command: SendCommandRequest): Observable<SendCommandResponse> {
    return this.http.post<SendCommandResponse>(`/api/monitors/${encodeURIComponent(deviceId)}/commands`, command);
  }

  private toParams(query: object): HttpParams {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        params = params.set(key, String(value));
      }
    }
    return params;
  }
}
