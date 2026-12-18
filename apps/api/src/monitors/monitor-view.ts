import type { AlarmView } from '../alarms/alarm-view.js';

export interface ThresholdView {
  parameter: 'spo2' | 'temperature';
  operator: 'lt' | 'gt';
  value: number;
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
