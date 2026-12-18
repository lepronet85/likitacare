import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { AlertMessage, VitalsMessage } from '@starter/contracts';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../database/prisma.service.js';
import { resolveDatabaseUrl } from '../database/database-url.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { IngestionStore } from './ingestion-store.js';

/**
 * Real PostgreSQL test proving the database-level idempotence guarantee
 * (duplicate MQTT deliveries are never stored twice).
 * Skipped automatically when PostgreSQL is not reachable.
 */
if (!process.env.DATABASE_URL) {
  for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      break;
    }
  }
}

const connectionString = resolveDatabaseUrl(process.env);
let client: PrismaClient | null = null;

const candidate = new PrismaClient({
  adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 2_000 }),
});
try {
  await Promise.race([
    candidate.$queryRaw`SELECT 1`,
    new Promise((_, reject) => setTimeout(() => reject(new Error('database timeout')), 3_000)),
  ]);
  client = candidate;
} catch {
  await candidate.$disconnect().catch(() => undefined);
}

const describeDb = client ? describe : describe.skip;
const prefix = `TEST-${randomUUID()}`;
const deviceId = `${prefix}-MON`;

const vitals = (sequence: number, timestampMs: number): VitalsMessage => ({
  deviceId,
  patientId: 'PAT-TEST',
  sequence,
  timestamp: new Date(timestampMs).toISOString(),
  scenario: 'normal',
  spo2: { value: 97, unit: '%' },
  temperature: { value: 36.9, unit: '°C' },
});

describeDb('IngestionStore (PostgreSQL)', () => {
  const prisma = client as PrismaClient;
  const store = new IngestionStore(prisma as unknown as PrismaService);

  afterAll(async () => {
    await prisma.monitor.deleteMany({ where: { deviceId: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it('stores a vitals message once even when it is received twice', async () => {
    const message = vitals(1, Date.parse('2026-12-08T13:00:00.000Z'));
    const receivedAt = new Date();

    const first = await store.persistVitals({
      message,
      verdict: { kind: 'first' },
      epoch: 0,
      receivedAt,
    });
    const second = await store.persistVitals({
      message,
      verdict: { kind: 'in-order' },
      epoch: 0,
      receivedAt,
    });

    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(false);

    const rows = await prisma.measurement.findMany({ where: { deviceId, sequence: 1 } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.spo2).toBe(97);
    expect(rows[0]?.temperature).toBe(36.9);
  });

  it('records a sequence gap event in the same transaction', async () => {
    const message = vitals(4, Date.parse('2026-12-08T13:00:00.600Z'));
    const result = await store.persistVitals({
      message,
      verdict: { kind: 'gap', previousSequence: 1, receivedSequence: 4, missing: 2 },
      epoch: 0,
      receivedAt: new Date(),
    });
    expect(result.inserted).toBe(true);

    const events = await prisma.eventLog.findMany({ where: { deviceId, kind: 'sequence_gap' } });
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({ previousSequence: 1, receivedSequence: 4, missing: 2 });

    const monitor = await prisma.monitor.findUniqueOrThrow({ where: { deviceId } });
    expect(monitor.lastSequence).toBe(4);
  });

  it('stores measurements from a new simulator run (sequence restarts at 1) in a new epoch', async () => {
    const message = vitals(1, Date.parse('2026-12-08T13:05:00.000Z'));
    const result = await store.persistVitals({
      message,
      verdict: { kind: 'reset', previousLastSequence: 4, receivedSequence: 1, epoch: 1 },
      epoch: 1,
      receivedAt: new Date(),
    });
    expect(result.inserted).toBe(true);

    const rows = await prisma.measurement.findMany({ where: { deviceId, sequence: 1 } });
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.streamEpoch).sort((a, b) => a - b)).toEqual([0, 1]);

    const monitor = await prisma.monitor.findUniqueOrThrow({ where: { deviceId } });
    expect(monitor.streamEpoch).toBe(1);
    expect(monitor.lastSequence).toBe(1);
  });

  it('keeps a single alarm row across duplicate raised/cleared messages', async () => {
    const alertId = `${prefix}-ALERT`;
    const raised: AlertMessage = {
      alertId,
      deviceId,
      patientId: 'PAT-TEST',
      timestamp: '2026-12-08T13:00:01.000Z',
      type: 'threshold',
      state: 'raised',
      severity: 'critical',
      parameter: 'temperature',
      operator: 'lt',
      threshold: 35,
      value: 34.2,
      message: 'Température 34,2 °C < 35 °C',
    };
    const cleared: AlertMessage = { ...raised, state: 'cleared', timestamp: '2026-12-08T13:00:05.000Z', value: 36 };

    const r1 = await store.persistAlert({ message: raised, receivedAt: new Date() });
    const r2 = await store.persistAlert({ message: raised, receivedAt: new Date() });
    expect(r1).toMatchObject({ action: 'raised', lateClear: false });
    expect(r2).toMatchObject({ action: 'duplicate', lateClear: false });

    const c1 = await store.persistAlert({ message: cleared, receivedAt: new Date() });
    const c2 = await store.persistAlert({ message: cleared, receivedAt: new Date() });
    expect(c1).toMatchObject({ action: 'cleared', lateClear: false });
    expect(c2).toMatchObject({ action: 'duplicate', lateClear: false });

    const alarms = await prisma.alarm.findMany({ where: { alertId } });
    expect(alarms).toHaveLength(1);
    expect(alarms[0]?.raisedValue).toBe(34.2);
    expect(alarms[0]?.clearedValue).toBe(36);
    expect(alarms[0]?.clearedAt).toEqual(new Date(cleared.timestamp));

    const events = await prisma.eventLog.findMany({ where: { deviceId, kind: { in: ['alarm_raised', 'alarm_cleared'] } } });
    expect(events.map((e) => e.kind).sort()).toEqual(['alarm_cleared', 'alarm_raised']);

    const threshold = await prisma.threshold.findUnique({
      where: { deviceId_parameter_operator: { deviceId, parameter: 'temperature', operator: 'lt' } },
    });
    expect(threshold?.value).toBe(35);
  });

  it('reconciles a sync-seeded active alarm with the real monitor raise and clear', async () => {
    const syntheticId = `${prefix}-SYNTH`;
    const raisedAt = new Date('2026-12-08T13:10:00.000Z');
    await prisma.alarm.create({
      data: {
        alertId: syntheticId,
        deviceId,
        patientId: 'PAT-TEST',
        type: 'threshold',
        severity: 'critical',
        parameter: 'temperature',
        operator: 'gt',
        threshold: 38.5,
        message: 'Temperature 39 °C > 38.5 °C',
        raisedAt,
        raisedValue: 39,
        lastEventAt: raisedAt,
      },
    });

    const realRaise: AlertMessage = {
      alertId: `${prefix}-REAL`,
      deviceId,
      patientId: 'PAT-TEST',
      timestamp: '2026-12-08T13:10:05.000Z',
      type: 'threshold',
      state: 'raised',
      severity: 'critical',
      parameter: 'temperature',
      operator: 'gt',
      threshold: 38.5,
      value: 39.2,
      message: 'Temperature 39.2 °C > 38.5 °C',
    };
    const raised = await store.persistAlert({ message: realRaise, receivedAt: new Date() });
    expect(raised.action).toBe('raised');
    expect(raised.replacedAlarms.map((alarm) => alarm.alertId)).toEqual([syntheticId]);

    const synthetic = await prisma.alarm.findUniqueOrThrow({ where: { alertId: syntheticId } });
    expect(synthetic.clearedAt).not.toBeNull();

    // A cleared message with an unknown alertId closes the matching active alarm.
    const cleared = await store.persistAlert({
      message: {
        ...realRaise,
        alertId: `${prefix}-OTHER`,
        state: 'cleared',
        timestamp: '2026-12-08T13:10:15.000Z',
        value: 37,
      },
      receivedAt: new Date(),
    });
    expect(cleared).toMatchObject({ action: 'cleared', lateClear: false });

    const active = await prisma.alarm.findMany({
      where: { deviceId, type: 'threshold', parameter: 'temperature', operator: 'gt', clearedAt: null },
    });
    expect(active).toHaveLength(0);
  });
});
