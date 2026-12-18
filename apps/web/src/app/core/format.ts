import type { AlarmView, Parameter } from './models';

const bedRegex = /^MON-0*(\d+)$/i;

/** Friendly bed label derived from the simulator monitor id (MON-002 -> Lit 2). */
export function bedLabel(deviceId: string): string {
  const match = bedRegex.exec(deviceId);
  return match ? `Lit ${Number(match[1])}` : deviceId;
}

export function formatSpO2(value: number | null): string {
  if (value === null) {
    return '--';
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',');
}

export function formatTemperature(value: number | null): string {
  if (value === null) {
    return '--';
  }
  return value.toFixed(1).replace('.', ',');
}

export function parameterLabel(parameter: Parameter): string {
  return parameter === 'spo2' ? 'SpO2' : 'Température';
}

export function parameterUnit(parameter: Parameter): string {
  return parameter === 'spo2' ? '%' : '°C';
}

export function operatorSymbol(operator: 'lt' | 'gt' | null): string {
  return operator === 'gt' ? '>' : '<';
}

export function formatParameterValue(value: number, parameter: Parameter): string {
  return parameter === 'spo2' ? formatSpO2(value) : formatTemperature(value);
}

/** French display text derived from the structured alarm fields. */
export function alarmDisplayMessage(alarm: AlarmView): string {
  if (alarm.type === 'technical') {
    return alarm.message;
  }
  if (alarm.raisedValue === null || alarm.threshold === null) {
    return alarm.message;
  }
  const label = parameterLabel(alarm.parameter);
  const unit = parameterUnit(alarm.parameter);
  const value = formatParameterValue(alarm.raisedValue, alarm.parameter);
  const threshold = formatParameterValue(alarm.threshold, alarm.parameter);
  return `${label} ${value} ${unit} ${operatorSymbol(alarm.operator)} ${threshold} ${unit}`;
}

/** mm:ss (or h:mm:ss) for elapsed alarm durations. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number): string => String(value).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

/** Human readable age: 0 s, 42 s, 6 min, 6 min 12 s. */
export function formatAge(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds} s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds} s`;
}

const weekdayFormatter = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const timeFormatter = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** Header clock, e.g. "mar. 18 déc. · 14:32:07" */
export function formatHeaderClock(ms: number): string {
  const date = new Date(ms);
  return `${weekdayFormatter.format(date)} · ${timeFormatter.format(date)}`;
}

/** Since when an alarm is active, e.g. "00:42". */
export function alarmElapsed(alarm: AlarmView, nowMs: number): string {
  const end = alarm.clearedAt ? Date.parse(alarm.clearedAt) : nowMs;
  return formatDuration(end - Date.parse(alarm.raisedAt));
}

export function formatTime(ms: number, withSeconds = true): string {
  const date = new Date(ms);
  if (withSeconds) {
    return timeFormatter.format(date);
  }
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/** Statistic duration, e.g. "0 s", "42 s", "1 min 52 s". */
export function formatStatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds} s`;
  }
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours} h ${String(minutes).padStart(2, '0')} min`;
  }
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds} s`;
}

export function alarmBannerTitle(alarm: AlarmView): string {
  if (alarm.type === 'technical') {
    const sensor = alarm.parameter === 'spo2' ? 'Capteur SpO2 débranché' : 'Capteur température débranché';
    return `Alerte technique · ${sensor}`;
  }
  const prefix = alarm.severity === 'critical' ? 'Alarme critique' : 'Alarme';
  if (alarm.raisedValue === null || alarm.threshold === null) {
    return `${prefix} · ${alarmDisplayMessage(alarm)}`;
  }
  const label = parameterLabel(alarm.parameter);
  const unit = parameterUnit(alarm.parameter);
  const value = formatParameterValue(alarm.raisedValue, alarm.parameter);
  const threshold = formatParameterValue(alarm.threshold, alarm.parameter);
  const relation =
    alarm.operator === 'gt'
      ? `au-dessus du seuil de ${threshold} ${unit}`
      : `sous le seuil de ${threshold} ${unit}`;
  return `${prefix} · ${label} ${value} ${unit} ${relation}`;
}

export function alarmBannerSubtitle(alarm: AlarmView, nowMs: number): string {
  const since = formatDuration(nowMs - Date.parse(alarm.raisedAt));
  const raisedAt = formatTime(Date.parse(alarm.raisedAt));
  if (alarm.acknowledgedAt && alarm.acknowledgedBy) {
    return `Depuis ${since} · déclenchée à ${raisedAt} · acquittée par ${alarm.acknowledgedBy} à ${formatTime(Date.parse(alarm.acknowledgedAt))}`;
  }
  return `Depuis ${since} · déclenchée à ${raisedAt} · non acquittée`;
}

export function parameterLabelFull(parameter: Parameter): string {
  return parameter === 'spo2' ? 'SpO2' : 'Température';
}

export function formatThreshold(parameter: Parameter, value: number): string {
  return `${formatParameterValue(value, parameter)} ${parameterUnit(parameter)}`;
}

/** French summary of a stored simulator command payload (event journal). */
export function commandSummary(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) {
    return 'commande';
  }
  const record = payload as Record<string, unknown>;
  const command = record['command'];
  switch (command) {
    case 'start':
      return "Démarrer l'envoi";
    case 'stop':
      return "Arrêter l'envoi";
    case 'set-parameters': {
      const spo2 = record['spo2'] === false ? 'SpO2 désactivé' : 'SpO2 activé';
      const temperature = record['temperature'] === false ? 'température désactivée' : 'température activée';
      return `Paramètres · ${spo2}, ${temperature}`;
    }
    case 'set-threshold': {
      const parameter = record['parameter'];
      const parameterName = parameter === 'temperature' ? 'température' : 'SpO2';
      const operator = record['operator'] === 'gt' ? '>' : '<';
      const value = typeof record['value'] === 'number' ? record['value'] : '?';
      const unit = parameter === 'temperature' ? '°C' : '%';
      return `Seuil ${parameterName} ${operator} ${String(value).replace('.', ',')} ${unit}`;
    }
    case 'remove-threshold': {
      const parameter = record['parameter'];
      const parameterName = parameter === 'temperature' ? 'température' : 'SpO2';
      const operator = record['operator'] === 'gt' ? '>' : '<';
      return `Suppression du seuil ${parameterName} ${operator}`;
    }
    case 'set-scenario':
      return `Scénario ${String(record['scenario'] ?? '')}`;
    default:
      return 'commande';
  }
}

export function isSameLocalDay(first: Date, second: Date): boolean {
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

/** Sort critical alarms before technical ones, newest first inside each group. */
export function compareAlarmPriority(first: AlarmView, second: AlarmView): number {
  const firstPriority = first.severity === 'critical' ? 0 : 1;
  const secondPriority = second.severity === 'critical' ? 0 : 1;
  if (firstPriority !== secondPriority) {
    return firstPriority - secondPriority;
  }
  return Date.parse(second.raisedAt) - Date.parse(first.raisedAt);
}
