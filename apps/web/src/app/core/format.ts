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
