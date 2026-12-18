import type { Alarm } from '../generated/prisma/client.js';

export interface AlarmView {
  alertId: string;
  deviceId: string;
  patientId: string;
  type: 'threshold' | 'technical';
  severity: 'critical' | 'warning';
  parameter: 'spo2' | 'temperature';
  operator: 'lt' | 'gt' | null;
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

export function toAlarmView(alarm: Alarm): AlarmView {
  return {
    alertId: alarm.alertId,
    deviceId: alarm.deviceId,
    patientId: alarm.patientId,
    type: alarm.type,
    severity: alarm.severity,
    parameter: alarm.parameter,
    operator: alarm.operator,
    threshold: alarm.threshold,
    message: alarm.message,
    raisedAt: alarm.raisedAt.toISOString(),
    raisedValue: alarm.raisedValue,
    clearedAt: alarm.clearedAt?.toISOString() ?? null,
    clearedValue: alarm.clearedValue,
    lastEventAt: alarm.lastEventAt.toISOString(),
    active: alarm.clearedAt === null,
    acknowledgedAt: alarm.acknowledgedAt?.toISOString() ?? null,
    acknowledgedBy: alarm.acknowledgedBy,
    acknowledgeReason: alarm.acknowledgeReason,
  };
}
