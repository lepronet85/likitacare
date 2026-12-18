import { monitorStatus, STALE_DATA_MS } from './monitor-status';
import type { AlarmView, MonitorView } from './models';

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

const monitor = (nowMs: number, overrides: Partial<MonitorView> = {}): MonitorView => ({
  deviceId: 'MON-001',
  patientId: 'PAT-0001',
  scenario: 'normal',
  running: true,
  spo2Enabled: true,
  temperatureEnabled: true,
  lastSequence: 10,
  lastReceivedAt: new Date(nowMs).toISOString(),
  lastMeasurementAt: new Date(nowMs).toISOString(),
  latest: {
    sequence: 10,
    timestamp: new Date(nowMs).toISOString(),
    scenario: 'normal',
    spo2: 97,
    temperature: 37,
    receivedAt: new Date(nowMs).toISOString(),
  },
  thresholds: [],
  activeAlarms: [],
  ...overrides,
});

describe('monitorStatus', () => {
  const now = Date.parse('2026-12-18T12:00:10.000Z');

  it('is stable when running with fresh data', () => {
    expect(monitorStatus(monitor(now), now)).toMatchObject({ code: 'stable', tone: 'ok' });
  });

  it('prioritises critical alarms over everything else', () => {
    const status = monitorStatus(
      monitor(now, { running: false, activeAlarms: [alarm(), alarm({ alertId: 'a2', type: 'technical', severity: 'warning' })] }),
      now,
    );
    expect(status).toMatchObject({ code: 'alarm', tone: 'alarm', label: 'Alarme' });
  });

  it('shows technical state for a disconnected probe', () => {
    const status = monitorStatus(
      monitor(now, { activeAlarms: [alarm({ type: 'technical', severity: 'warning', operator: null, threshold: null })] }),
      now,
    );
    expect(status).toMatchObject({ code: 'technical', label: 'Capteur débranché' });
  });

  it('shows stopped when publishing is stopped', () => {
    expect(monitorStatus(monitor(now, { running: false }), now)).toMatchObject({ code: 'stopped', tone: 'stopped' });
  });

  it('shows no-data when no measurement exists', () => {
    expect(monitorStatus(monitor(now, { latest: null }), now)).toMatchObject({ code: 'no-data' });
  });

  it('shows stale when the last measurement is too old', () => {
    const old = now - STALE_DATA_MS - 1;
    expect(monitorStatus(monitor(old), now)).toMatchObject({ code: 'stale', label: 'Données interrompues' });
  });
});
