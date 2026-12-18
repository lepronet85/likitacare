import type { AlarmView, MonitorView } from './models';

export type MonitorStatusCode = 'alarm' | 'technical' | 'stopped' | 'no-data' | 'stale' | 'stable';
export type MonitorTone = 'alarm' | 'technical' | 'stopped' | 'neutral' | 'ok';

export interface MonitorStatus {
  code: MonitorStatusCode;
  label: string;
  tone: MonitorTone;
}

/** No vitals received for this long while the monitor should be running => stale. */
export const STALE_DATA_MS = 5_000;

export function monitorStatus(monitor: MonitorView, nowMs: number): MonitorStatus {
  const activeAlarms = monitor.activeAlarms.filter((alarm) => alarm.active);
  const critical = activeAlarms.find((alarm) => alarm.severity === 'critical' || alarm.type === 'threshold');
  if (critical) {
    return { code: 'alarm', label: 'Alarme', tone: 'alarm' };
  }
  const technical = activeAlarms.find((alarm) => alarm.type === 'technical');
  if (technical) {
    return { code: 'technical', label: 'Capteur débranché', tone: 'technical' };
  }
  if (!monitor.running) {
    return { code: 'stopped', label: 'Envoi arrêté', tone: 'stopped' };
  }
  if (!monitor.latest) {
    return { code: 'no-data', label: 'Aucune donnée', tone: 'neutral' };
  }
  const receivedAt = Date.parse(monitor.latest.receivedAt);
  if (Number.isFinite(receivedAt) && nowMs - receivedAt > STALE_DATA_MS) {
    return { code: 'stale', label: 'Données interrompues', tone: 'neutral' };
  }
  return { code: 'stable', label: 'Stable', tone: 'ok' };
}

/** Primary active alarm to highlight on a card (critical before technical). */
export function primaryAlarm(monitor: MonitorView): AlarmView | null {
  const active = monitor.activeAlarms.filter((alarm) => alarm.active);
  const critical = active.find((alarm) => alarm.severity === 'critical' || alarm.type === 'threshold');
  if (critical) {
    return critical;
  }
  return active.find((alarm) => alarm.type === 'technical') ?? null;
}
