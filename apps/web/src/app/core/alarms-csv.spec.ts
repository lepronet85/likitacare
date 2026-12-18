import { buildAlarmsCsv } from './alarms-csv';
import type { AlarmView } from './models';

const baseAlarm: AlarmView = {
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

describe('buildAlarmsCsv', () => {
  it('exports header and alarm rows with French labels and semicolons', () => {
    const now = Date.parse('2026-12-18T12:00:42.000Z');
    const csv = buildAlarmsCsv(
      [
        baseAlarm,
        {
          ...baseAlarm,
          alertId: 'a2',
          type: 'technical',
          severity: 'warning',
          parameter: 'temperature',
          operator: null,
          threshold: null,
          raisedValue: null,
          clearedAt: '2026-12-18T12:00:10.000Z',
          active: false,
        },
      ],
      now,
    );
    const lines = csv.split('\r\n');
    expect(lines[0]).toContain('État;Début;Fin;Moniteur;Patient;Type;Paramètre;Valeur;Seuil;Durée;Acquittée par');
    expect(lines[1]).toContain('Actif · critique;2026-12-18T12:00:00.000Z;;MON-002;PAT-0002;Seuil;SpO2;86 %;< 90 %;00:42');
    expect(lines[2]).toContain('Terminé;2026-12-18T12:00:00.000Z;2026-12-18T12:00:10.000Z;MON-002;PAT-0002;Technique;Capteur température;—;débranché;00:10');
  });

  it('escapes quotes, separators and newlines in acknowledged reasons', () => {
    const csv = buildAlarmsCsv(
      [
        {
          ...baseAlarm,
          acknowledgedBy: 'A. "Moussa"',
          acknowledgedAt: '2026-12-18T12:00:20.000Z',
          acknowledgeReason: 'Patient vérifié; "capteur" repositionné\nsuite',
        },
      ],
      Date.parse('2026-12-18T12:00:42.000Z'),
    );
    const line = csv.split('\r\n')[1];
    expect(line).toContain('"A. ""Moussa"""');
    expect(line).toContain('"Patient vérifié; ""capteur"" repositionné\nsuite"');
  });
});
