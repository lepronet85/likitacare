import {
  alarmDisplayMessage,
  alarmElapsed,
  formatParameterValue,
  operatorSymbol,
  parameterLabel,
  parameterUnit,
} from './format';
import type { AlarmView } from './models';

const SEPARATOR = ';';

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (text.includes(SEPARATOR) || text.includes('"') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function alarmTypeLabel(alarm: AlarmView): string {
  if (alarm.type === 'technical') {
    return alarm.parameter === 'spo2' ? 'Capteur SpO2' : 'Capteur température';
  }
  return parameterLabel(alarm.parameter);
}

function alarmValueLabel(alarm: AlarmView): string {
  if (alarm.type === 'technical' || alarm.raisedValue === null) {
    return '—';
  }
  return `${formatParameterValue(alarm.raisedValue, alarm.parameter)} ${parameterUnit(alarm.parameter)}`;
}

function alarmThresholdLabel(alarm: AlarmView): string {
  if (alarm.type === 'technical') {
    return 'débranché';
  }
  if (alarm.threshold === null) {
    return '—';
  }
  return `${operatorSymbol(alarm.operator)} ${formatParameterValue(alarm.threshold, alarm.parameter)} ${parameterUnit(alarm.parameter)}`;
}

/**
 * CSV export of alarms (semicolon-separated, UTF-8 BOM added by the caller).
 * Uses the same French display labels as the UI.
 */
export function buildAlarmsCsv(alarms: AlarmView[], nowMs: number): string {
  const header = [
    'État',
    'Début',
    'Fin',
    'Moniteur',
    'Patient',
    'Type',
    'Paramètre',
    'Valeur',
    'Seuil',
    'Durée',
    'Acquittée par',
    'Acquittée le',
    'Motif',
    'Message',
  ];
  const lines = [header.map(csvCell).join(SEPARATOR)];
  for (const alarm of alarms) {
    const state = alarm.active ? (alarm.type === 'technical' ? 'Actif · technique' : 'Actif · critique') : 'Terminé';
    const type = alarm.type === 'technical' ? 'Technique' : 'Seuil';
    lines.push(
      [
        state,
        new Date(alarm.raisedAt).toISOString(),
        alarm.clearedAt ? new Date(alarm.clearedAt).toISOString() : '',
        alarm.deviceId,
        alarm.patientId,
        type,
        alarmTypeLabel(alarm),
        alarmValueLabel(alarm),
        alarmThresholdLabel(alarm),
        alarmElapsed(alarm, nowMs),
        alarm.acknowledgedBy ?? '',
        alarm.acknowledgedAt ? new Date(alarm.acknowledgedAt).toISOString() : '',
        alarm.acknowledgeReason ?? '',
        alarmDisplayMessage(alarm),
      ]
        .map(csvCell)
        .join(SEPARATOR),
    );
  }
  return lines.join('\r\n');
}
