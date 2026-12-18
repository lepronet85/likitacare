import { alarmElapsed, alarmDisplayMessage, alarmBannerTitle, bedLabel, commandSummary, formatAge, formatDuration, formatHeaderClock, formatSpO2, formatStatDuration, formatTemperature } from './format';
import type { AlarmView } from './models';

describe('format helpers', () => {
  it('derives bed labels from monitor ids', () => {
    expect(bedLabel('MON-002')).toBe('Lit 2');
    expect(bedLabel('MON-010')).toBe('Lit 10');
    expect(bedLabel('CUSTOM')).toBe('CUSTOM');
  });

  it('formats vitals in French', () => {
    expect(formatSpO2(97)).toBe('97');
    expect(formatSpO2(null)).toBe('--');
    expect(formatTemperature(36.9)).toBe('36,9');
    expect(formatTemperature(null)).toBe('--');
  });

  it('formats durations and ages', () => {
    expect(formatDuration(42_000)).toBe('00:42');
    expect(formatDuration(3_723_000)).toBe('1:02:03');
    expect(formatAge(8_000)).toBe('8 s');
    expect(formatAge(72_000)).toBe('1 min 12 s');
    expect(formatAge(360_000)).toBe('6 min');
  });

  it('formats the header clock in French', () => {
    const label = formatHeaderClock(Date.parse('2026-12-18T14:32:07'));
    expect(label).toContain('·');
    expect(label).toContain('14:32:07');
  });

  it('computes alarm elapsed time until cleared', () => {
    const base: AlarmView = {
      alertId: 'a1',
      deviceId: 'MON-002',
      patientId: 'PAT-0002',
      type: 'threshold',
      severity: 'critical',
      parameter: 'spo2',
      operator: 'lt',
      threshold: 90,
      message: 'SpO2 86 % < 90 %',
      raisedAt: '2026-12-18T12:00:00.000Z',
      raisedValue: 86,
      clearedAt: null,
      clearedValue: null,
      lastEventAt: '2026-12-18T12:00:00.000Z',
      active: true,
      acknowledgedAt: null,
      acknowledgedBy: null,
      acknowledgeReason: null,
    };
    expect(alarmElapsed(base, Date.parse('2026-12-18T12:00:42.000Z'))).toBe('00:42');
    expect(alarmElapsed({ ...base, clearedAt: '2026-12-18T12:00:05.000Z', active: false }, Date.parse('2026-12-18T12:10:00.000Z'))).toBe('00:05');
    expect(alarmDisplayMessage(base)).toBe('SpO2 86 % < 90 %');
    expect(
      alarmDisplayMessage({ ...base, parameter: 'temperature', operator: 'gt', threshold: 38.5, raisedValue: 39.6 }),
    ).toBe('Température 39,6 °C > 38,5 °C');
    expect(alarmBannerTitle(base)).toBe('Alarme critique · SpO2 86 % sous le seuil de 90 %');
    expect(formatStatDuration(112_000)).toBe('1 min 52 s');
    expect(commandSummary({ command: 'set-threshold', parameter: 'temperature', operator: 'lt', value: 30 })).toBe(
      'Seuil température < 30 °C',
    );
  });
});
