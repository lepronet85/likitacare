export type Parameter = 'spo2' | 'temperature';
export type Operator = 'lt' | 'gt';

export interface ThresholdView {
  parameter: Parameter;
  operator: Operator;
  value: number;
}

export interface AlarmView {
  alertId: string;
  deviceId: string;
  patientId: string;
  type: 'threshold' | 'technical';
  severity: 'critical' | 'warning';
  parameter: Parameter;
  operator: Operator | null;
  threshold: number | null;
  message: string;
  raisedAt: string;
  raisedValue: number | null;
  clearedAt: string | null;
  clearedValue: number | null;
  lastEventAt: string;
  active: boolean;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  acknowledgeReason: string | null;
}

export interface MonitorLatestView {
  sequence: number;
  timestamp: string;
  scenario: string | null;
  spo2: number | null;
  temperature: number | null;
  receivedAt: string;
}

export interface MonitorView {
  deviceId: string;
  patientId: string;
  scenario: string | null;
  running: boolean;
  spo2Enabled: boolean;
  temperatureEnabled: boolean;
  lastSequence: number | null;
  lastReceivedAt: string | null;
  lastMeasurementAt: string | null;
  latest: MonitorLatestView | null;
  thresholds: ThresholdView[];
  activeAlarms: AlarmView[];
}

export interface VitalsEvent {
  deviceId: string;
  patientId: string;
  sequence: number;
  timestamp: string;
  scenario: string;
  spo2: number | null;
  temperature: number | null;
  receivedAt: string;
}

export interface AlarmRealtimeData {
  action: 'raised' | 'cleared' | 'acknowledged';
  alarm: AlarmView;
}

export interface RealtimeEnvelope<T = unknown> {
  type: 'connected' | 'heartbeat' | 'vitals' | 'alarm' | 'monitor';
  data: T;
  timestamp: string;
}

export interface MeasurementView {
  id: string;
  deviceId: string;
  sequence: number;
  timestamp: string;
  scenario: string | null;
  spo2: number | null;
  temperature: number | null;
  receivedAt: string;
}

export interface MeasurementsPage {
  items: MeasurementView[];
  nextCursor: string | null;
}

export interface SeriesPoint {
  timestamp: string;
  spo2: number | null;
  temperature: number | null;
  samples: number;
}

export interface SeriesMetricSummary {
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
}

export interface SeriesResponse {
  from: string;
  to: string;
  bucketSeconds: number;
  points: SeriesPoint[];
  summary: {
    spo2: SeriesMetricSummary;
    temperature: SeriesMetricSummary;
  };
}

export interface EventLogView {
  id: string;
  deviceId: string;
  timestamp: string;
  kind: string;
  payload: unknown;
}

export interface EventsPage {
  items: EventLogView[];
  nextCursor: string | null;
}

export interface SendCommandRequest {
  command: 'start' | 'stop' | 'set-parameters' | 'set-threshold' | 'remove-threshold' | 'set-scenario';
  spo2?: boolean;
  temperature?: boolean;
  parameter?: Parameter;
  operator?: Operator;
  value?: number;
  scenario?: 'normal' | 'desaturation' | 'fever' | 'hypothermia' | 'sensor-disconnected';
}

export interface SendCommandResponse {
  command: SendCommandRequest;
  monitor: MonitorView;
  clearedAlarms: AlarmView[];
}

export interface AlarmListQuery {
  state?: 'active' | 'cleared' | 'all';
  deviceId?: string;
  limit?: number;
}

export interface MeasurementQuery {
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
}
