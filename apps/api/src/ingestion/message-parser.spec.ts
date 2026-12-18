import { describe, expect, it } from 'vitest';
import {
  parseAlertMessage,
  parseJsonPayload,
  parseVitalsMessage,
} from './message-parser.js';
import { parseMonitorTopic } from './topic.js';

describe('parseMonitorTopic', () => {
  it('accepts vitals and alerts topics', () => {
    expect(parseMonitorTopic('monitors/MON-001/vitals')).toEqual({ kind: 'vitals', deviceId: 'MON-001' });
    expect(parseMonitorTopic('monitors/MON-002/alerts')).toEqual({ kind: 'alerts', deviceId: 'MON-002' });
  });

  it('rejects command topics and wildcards', () => {
    expect(parseMonitorTopic('monitors/MON-001/commands')).toBeNull();
    expect(parseMonitorTopic('monitors/+/vitals')).toBeNull();
    expect(parseMonitorTopic('monitors/#')).toBeNull();
    expect(parseMonitorTopic('other/MON-001/vitals')).toBeNull();
  });
});

describe('parseVitalsMessage', () => {
  const valid = {
    deviceId: 'MON-002',
    patientId: 'PAT-0002',
    sequence: 128,
    timestamp: '2026-12-08T13:38:42.644Z',
    scenario: 'desaturation',
    spo2: { value: 95, unit: '%' },
    temperature: { value: 36.6, unit: '°C' },
  };

  it('parses a valid message', () => {
    const result = parseVitalsMessage(valid);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.sequence).toBe(128);
      expect(result.value.spo2).toEqual({ value: 95, unit: '%' });
    }
  });

  it('accepts null measurements (disabled parameter or disconnected probe)', () => {
    const result = parseVitalsMessage({ ...valid, spo2: null, temperature: null });
    expect(result.ok).toBe(true);
  });

  it('rejects invalid payloads', () => {
    expect(parseVitalsMessage(null).ok).toBe(false);
    expect(parseVitalsMessage({ ...valid, sequence: 0 }).ok).toBe(false);
    expect(parseVitalsMessage({ ...valid, sequence: 1.5 }).ok).toBe(false);
    expect(parseVitalsMessage({ ...valid, timestamp: 'not-a-date' }).ok).toBe(false);
    expect(parseVitalsMessage({ ...valid, spo2: { value: '95', unit: '%' } }).ok).toBe(false);
    expect(parseVitalsMessage({ ...valid, temperature: { value: 36.6 } }).ok).toBe(false);
  });

  it('rejects invalid JSON payloads', () => {
    expect(parseJsonPayload('{oops').ok).toBe(false);
    expect(parseJsonPayload('{"a":1}').ok).toBe(true);
  });
});

describe('parseAlertMessage', () => {
  const threshold = {
    alertId: '4f8f5ce0-a03a-42c3-b322-23e9a6bb63d3',
    deviceId: 'MON-002',
    patientId: 'PAT-0002',
    timestamp: '2026-12-08T13:38:46.647Z',
    type: 'threshold',
    state: 'raised',
    severity: 'critical',
    parameter: 'spo2',
    operator: 'lt',
    threshold: 90,
    value: 89,
    message: 'SpO2 89 % < 90 %',
  };

  it('parses a threshold alarm', () => {
    const result = parseAlertMessage(threshold);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.operator).toBe('lt');
      expect(result.value.threshold).toBe(90);
    }
  });

  it('parses a technical alarm without operator/threshold', () => {
    const result = parseAlertMessage({
      ...threshold,
      type: 'technical',
      severity: 'warning',
      state: 'cleared',
      operator: undefined,
      threshold: undefined,
      value: null,
      message: 'Capteur SpO2 reconnecté',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.type).toBe('technical');
      expect(result.value.value).toBeNull();
    }
  });

  it('rejects invalid alerts', () => {
    expect(parseAlertMessage({ ...threshold, type: 'other' }).ok).toBe(false);
    expect(parseAlertMessage({ ...threshold, state: 'pending' }).ok).toBe(false);
    expect(parseAlertMessage({ ...threshold, operator: undefined }).ok).toBe(false);
    expect(parseAlertMessage({ ...threshold, threshold: undefined }).ok).toBe(false);
    expect(parseAlertMessage({ ...threshold, value: 'high' }).ok).toBe(false);
    expect(parseAlertMessage({ ...threshold, message: '' }).ok).toBe(false);
  });
});
