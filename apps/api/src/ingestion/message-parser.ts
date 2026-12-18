import type { AlertMessage, Measurement, VitalsMessage } from '@starter/contracts';

export type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function parseTimestamp(value: unknown): { ok: true; iso: string; ms: number } | { ok: false; reason: string } {
  if (!isNonEmptyString(value)) {
    return { ok: false, reason: 'timestamp must be a non-empty string' };
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    return { ok: false, reason: 'timestamp is not a valid ISO date' };
  }
  return { ok: true, iso: value, ms };
}

function parseMeasurement(value: unknown, field: string): ParseResult<Measurement | null> {
  if (value === null || value === undefined) {
    return { ok: true, value: null };
  }
  if (!isRecord(value) || !isFiniteNumber(value['value']) || !isNonEmptyString(value['unit'])) {
    return { ok: false, reason: `${field} must be null or { value: number, unit: string }` };
  }
  return { ok: true, value: { value: value['value'], unit: value['unit'] } };
}

export function parseJsonPayload(payload: Buffer | string): ParseResult<unknown> {
  try {
    const text = typeof payload === 'string' ? payload : payload.toString('utf8');
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, reason: 'payload is not valid JSON' };
  }
}

/**
 * Runtime validation: MQTT payloads are untrusted external input even if the
 * TypeScript contract describes their shape.
 */
export function parseVitalsMessage(input: unknown): ParseResult<VitalsMessage> {
  if (!isRecord(input)) {
    return { ok: false, reason: 'message must be a JSON object' };
  }
  if (!isNonEmptyString(input['deviceId'])) {
    return { ok: false, reason: 'deviceId must be a non-empty string' };
  }
  if (!isNonEmptyString(input['patientId'])) {
    return { ok: false, reason: 'patientId must be a non-empty string' };
  }
  const sequence = input['sequence'];
  if (typeof sequence !== 'number' || !Number.isInteger(sequence) || sequence < 1) {
    return { ok: false, reason: 'sequence must be a positive integer' };
  }
  const timestamp = parseTimestamp(input['timestamp']);
  if (!timestamp.ok) {
    return timestamp;
  }
  if (!isNonEmptyString(input['scenario'])) {
    return { ok: false, reason: 'scenario must be a non-empty string' };
  }
  const spo2 = parseMeasurement(input['spo2'], 'spo2');
  if (!spo2.ok) {
    return spo2;
  }
  const temperature = parseMeasurement(input['temperature'], 'temperature');
  if (!temperature.ok) {
    return temperature;
  }

  return {
    ok: true,
    value: {
      deviceId: input['deviceId'],
      patientId: input['patientId'],
      sequence,
      timestamp: timestamp.iso,
      // scenario is informational for storage; accept any non-empty string
      scenario: input['scenario'] as VitalsMessage['scenario'],
      spo2: spo2.value,
      temperature: temperature.value,
    },
  };
}

const ALERT_TYPES = new Set(['threshold', 'technical']);
const ALERT_STATES = new Set(['raised', 'cleared']);
const ALERT_SEVERITIES = new Set(['critical', 'warning']);
const ALERT_PARAMETERS = new Set(['spo2', 'temperature']);
const ALERT_OPERATORS = new Set(['lt', 'gt']);

export function parseAlertMessage(input: unknown): ParseResult<AlertMessage> {
  if (!isRecord(input)) {
    return { ok: false, reason: 'message must be a JSON object' };
  }
  if (!isNonEmptyString(input['alertId'])) {
    return { ok: false, reason: 'alertId must be a non-empty string' };
  }
  if (!isNonEmptyString(input['deviceId'])) {
    return { ok: false, reason: 'deviceId must be a non-empty string' };
  }
  if (!isNonEmptyString(input['patientId'])) {
    return { ok: false, reason: 'patientId must be a non-empty string' };
  }
  const timestamp = parseTimestamp(input['timestamp']);
  if (!timestamp.ok) {
    return timestamp;
  }
  const type = input['type'];
  if (typeof type !== 'string' || !ALERT_TYPES.has(type)) {
    return { ok: false, reason: 'type must be threshold or technical' };
  }
  const state = input['state'];
  if (typeof state !== 'string' || !ALERT_STATES.has(state)) {
    return { ok: false, reason: 'state must be raised or cleared' };
  }
  const severity = input['severity'];
  if (typeof severity !== 'string' || !ALERT_SEVERITIES.has(severity)) {
    return { ok: false, reason: 'severity must be critical or warning' };
  }
  const parameter = input['parameter'];
  if (typeof parameter !== 'string' || !ALERT_PARAMETERS.has(parameter)) {
    return { ok: false, reason: 'parameter must be spo2 or temperature' };
  }
  const value = input['value'];
  if (value !== null && !isFiniteNumber(value)) {
    return { ok: false, reason: 'value must be a finite number or null' };
  }
  if (!isNonEmptyString(input['message'])) {
    return { ok: false, reason: 'message must be a non-empty string' };
  }

  let operator: 'lt' | 'gt' | undefined;
  let threshold: number | undefined;
  if (type === 'threshold') {
    const rawOperator = input['operator'];
    if (typeof rawOperator !== 'string' || !ALERT_OPERATORS.has(rawOperator)) {
      return { ok: false, reason: 'threshold alerts require operator lt or gt' };
    }
    if (!isFiniteNumber(input['threshold'])) {
      return { ok: false, reason: 'threshold alerts require a finite threshold' };
    }
    operator = rawOperator as 'lt' | 'gt';
    threshold = input['threshold'] as number;
  }

  return {
    ok: true,
    value: {
      alertId: input['alertId'],
      deviceId: input['deviceId'],
      patientId: input['patientId'],
      timestamp: timestamp.iso,
      type: type as AlertMessage['type'],
      state: state as AlertMessage['state'],
      severity: severity as AlertMessage['severity'],
      parameter: parameter as AlertMessage['parameter'],
      ...(operator !== undefined ? { operator } : {}),
      ...(threshold !== undefined ? { threshold } : {}),
      value: value as number | null,
      message: input['message'],
    },
  };
}
