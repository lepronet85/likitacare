import type { AlarmView } from './models';
import { hasNewAudibleAlarm, isAudibleAlarm, isMuteActive, selectAlarmSound } from './sound-logic';

const alarm = (overrides: Partial<AlarmView> = {}): AlarmView => ({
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
  ...overrides,
});

const technical = (overrides: Partial<AlarmView> = {}): AlarmView =>
  alarm({
    alertId: 't1',
    type: 'technical',
    severity: 'warning',
    parameter: 'spo2',
    operator: null,
    threshold: null,
    raisedValue: null,
    message: 'Capteur SpO2 débranché',
    ...overrides,
  });

describe('sound logic', () => {
  it('returns null when there is no active unacknowledged alarm', () => {
    expect(selectAlarmSound([])).toBeNull();
    expect(selectAlarmSound([alarm({ active: false, clearedAt: '2026-12-18T12:01:00.000Z' })])).toBeNull();
    expect(selectAlarmSound([alarm({ acknowledgedAt: '2026-12-18T12:00:30.000Z', acknowledgedBy: 'H. Issa' })])).toBeNull();
  });

  it('plays critical before technical when both are active', () => {
    expect(selectAlarmSound([technical(), alarm()])).toBe('critical');
    expect(selectAlarmSound([technical()])).toBe('technical');
  });

  it('falls back to technical when the critical alarm is acknowledged', () => {
    expect(selectAlarmSound([alarm({ acknowledgedAt: '2026-12-18T12:00:30.000Z' }), technical()])).toBe('technical');
  });

  it('ignores alarms that are already acknowledged', () => {
    expect(selectAlarmSound([technical({ acknowledgedAt: '2026-12-18T12:00:30.000Z' })])).toBeNull();
  });

  it('detects a new audible alarm compared to the alarms muted at mute time', () => {
    const mutedIds = new Set(['a1']);
    expect(hasNewAudibleAlarm([alarm({ alertId: 'a1' })], mutedIds)).toBe(false);
    expect(hasNewAudibleAlarm([alarm({ alertId: 'a1' }), alarm({ alertId: 'a2' })], mutedIds)).toBe(true);
    expect(hasNewAudibleAlarm([alarm({ alertId: 'a1' }), technical({ alertId: 't2' })], mutedIds)).toBe(true);
    expect(hasNewAudibleAlarm([alarm({ alertId: 'a1', active: false })], mutedIds)).toBe(false);
  });

  it('checks whether a muted window is still active', () => {
    expect(isMuteActive(5000, 5001)).toBe(true);
    expect(isMuteActive(5000, 5000)).toBe(false);
    expect(isMuteActive(5000, null)).toBe(false);
  });

  it('considers a technical alarm audible', () => {
    expect(isAudibleAlarm(technical())).toBe(true);
    expect(isAudibleAlarm(technical({ active: false }))).toBe(false);
  });
});
