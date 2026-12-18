import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { topics, type Command } from '@starter/contracts';
import { connect, type DoneCallback, type IPublishPacket, type MqttClient } from 'mqtt';
import { toAlarmView } from '../alarms/alarm-view.js';
import { PrismaService } from '../database/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { IngestionStore } from './ingestion-store.js';
import { parseAlertMessage, parseJsonPayload, parseVitalsMessage } from './message-parser.js';
import { SequenceTracker } from './sequence-tracker.js';
import { SimulatorSyncService } from './simulator-sync.service.js';
import { parseMonitorTopic } from './topic.js';

class ShutdownAbortError extends Error {
  constructor() {
    super('Ingestion aborted during shutdown');
  }
}

const sleepMs = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Consumes the simulator MQTT stream with an at-least-once guarantee:
 *
 * - Persistent session (`clean: false`, stable clientId) + QoS 1: the broker
 *   queues messages while the API is down or disconnected.
 * - `handleMessage` is overridden to delay the MQTT PUBACK until the message
 *   has been committed to PostgreSQL. mqtt.js processes one message at a time,
 *   so a slow database naturally backpressures ingestion instead of dropping
 *   data. If the API crashes before the commit, the unacknowledged message is
 *   redelivered on the next connection (and deduplicated by the database).
 */
@Injectable()
export class MqttIngestionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttIngestionService.name);
  private readonly tracker = new SequenceTracker();
  private readonly shutdown = new AbortController();
  private client: MqttClient | null = null;
  private inFlight: Promise<void> | null = null;
  private closing = false;
  private connectionLostLogged = false;
  private syncTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly store: IngestionStore,
    private readonly realtime: RealtimeService,
    private readonly simulatorSync: SimulatorSyncService,
  ) {}

  /** Publishes a validated command to one monitor (QoS 1). */
  async publishCommand(deviceId: string, command: Command): Promise<void> {
    const client = this.client;
    if (!client || !client.connected || this.closing) {
      throw new ServiceUnavailableException('The monitor command could not be sent');
    }
    try {
      await client.publishAsync(topics.commands(deviceId), JSON.stringify(command), { qos: 1 });
    } catch (error) {
      this.logger.error(
        `Failed to publish command to ${deviceId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new ServiceUnavailableException('The monitor command could not be sent');
    }
  }

  async onModuleInit(): Promise<void> {
    // Adopt alarms/thresholds that were already active in the simulator.
    await this.simulatorSync.sync();
    await this.loadSequenceCheckpoints();

    const url = this.config.get<string>('MQTT_URL') ?? 'mqtt://localhost:1883';
    const clientId = this.config.get<string>('MQTT_CLIENT_ID') ?? 'vitals-api-ingestor';
    const target = this.describeBroker(url);
    this.logger.log(`Connecting to MQTT broker ${target} as ${clientId} (persistent session, QoS 1)`);

    const client = connect(url, {
      clientId,
      clean: false,
      protocolVersion: 4, // MQTT 3.1.1: the simulator broker rejects MQTT 5
      reconnectPeriod: 2_000,
      connectTimeout: 10_000,
      keepalive: 30,
      resubscribe: false,
      queueQoSZero: false,
    });
    this.client = client;

    // Delay PUBACK until persistence succeeded (see class comment).
    client.handleMessage = (packet: IPublishPacket, callback: DoneCallback): void => {
      this.handlePacket(packet, callback);
    };

    client.on('connect', (connack) => {
      this.connectionLostLogged = false;
      this.logger.log(`Connected to MQTT broker (sessionPresent=${connack.sessionPresent})`);
      this.subscribe(client);
      this.scheduleSync();
    });
    client.on('offline', () => {
      if (!this.connectionLostLogged) {
        this.connectionLostLogged = true;
        this.logger.warn('MQTT broker unreachable; the persistent session keeps queued messages for reconnect');
      }
    });
    client.on('error', (error) => {
      this.logger.error(`MQTT client error: ${error.message}`);
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.closing = true;
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    const client = this.client;
    if (!client) {
      return;
    }

    // Give the current message a chance to commit so it is acknowledged cleanly.
    if (this.inFlight) {
      await Promise.race([this.inFlight.catch(() => undefined), sleepMs(5_000)]);
    }
    if (this.inFlight) {
      // Still failing: stop retrying, leave it unacknowledged for the broker to redeliver.
      this.shutdown.abort();
      await Promise.race([this.inFlight.catch(() => undefined), sleepMs(500)]);
    }

    try {
      await Promise.race([client.endAsync(false), sleepMs(3_000).then(() => Promise.reject(new Error('timeout')))]);
    } catch {
      this.logger.warn('MQTT graceful close timed out; forcing disconnection');
      try {
        client.end(true);
      } catch {
        // already closed
      }
    }
    this.client = null;
    this.logger.log('MQTT ingestion stopped');
  }

  private scheduleSync(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
    }
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      if (!this.closing) {
        void this.simulatorSync.sync();
      }
    }, 1_500);
  }

  private async loadSequenceCheckpoints(): Promise<void> {
    const monitors = await this.prisma.monitor.findMany({
      where: { lastSequence: { not: null } },
      select: { deviceId: true, lastSequence: true, lastMeasurementAt: true, streamEpoch: true },
    });
    for (const monitor of monitors) {
      if (monitor.lastSequence !== null) {
        this.tracker.seed(
          monitor.deviceId,
          monitor.lastSequence,
          monitor.lastMeasurementAt?.getTime() ?? 0,
          monitor.streamEpoch,
        );
      }
    }
    this.logger.log(`Loaded sequence checkpoints for ${monitors.length} monitor(s)`);
  }

  private subscribe(client: MqttClient): void {
    client.subscribe([topics.allVitals, topics.allAlerts], { qos: 1 }, (error, granted) => {
      if (error) {
        this.logger.error(`MQTT subscription failed: ${error.message}`);
        return;
      }
      const summary = (granted ?? []).map((grant) => `${grant.topic} (qos ${grant.qos})`).join(', ');
      this.logger.log(`Subscribed to ${summary || 'no topic'}`);
    });
  }

  private handlePacket(packet: IPublishPacket, callback: DoneCallback): void {
    if (this.closing) {
      // Do not acknowledge: the broker will redeliver it on the next session.
      return;
    }
    const task: Promise<void> = this.processPacket(packet, callback).finally(() => {
      if (this.inFlight === task) {
        this.inFlight = null;
      }
    });
    this.inFlight = task;
  }

  private async processPacket(packet: IPublishPacket, callback: DoneCallback): Promise<void> {
    try {
      await this.ingestPacket(packet);
      callback(); // sends PUBACK now that the message is persisted
    } catch (error) {
      if (error instanceof ShutdownAbortError) {
        this.logger.warn(`API stopping: message on ${packet.topic} kept unacknowledged for redelivery`);
        return;
      }
      // Never acknowledge a message that could not be persisted.
      this.logger.error(
        `Unhandled ingestion error on ${packet.topic}; message kept unacknowledged`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async ingestPacket(packet: IPublishPacket): Promise<void> {
    const topic = parseMonitorTopic(packet.topic);
    if (!topic) {
      this.logger.warn(`Ignoring message on unsupported topic ${packet.topic}`);
      return;
    }
    const json = parseJsonPayload(packet.payload);
    if (!json.ok) {
      this.logger.warn(`Invalid payload on ${packet.topic}: ${json.reason}`);
      return;
    }

    if (topic.kind === 'vitals') {
      const parsed = parseVitalsMessage(json.value);
      if (!parsed.ok) {
        this.logger.warn(`Invalid vitals message on ${packet.topic}: ${parsed.reason}`);
        return;
      }
      if (parsed.value.deviceId !== topic.deviceId) {
        this.logger.warn(
          `Ignoring vitals message on ${packet.topic}: payload deviceId ${parsed.value.deviceId} does not match topic`,
        );
        return;
      }
      await this.ingestVitals(parsed.value);
      return;
    }

    const parsed = parseAlertMessage(json.value);
    if (!parsed.ok) {
      this.logger.warn(`Invalid alert message on ${packet.topic}: ${parsed.reason}`);
      return;
    }
    if (parsed.value.deviceId !== topic.deviceId) {
      this.logger.warn(
        `Ignoring alert message on ${packet.topic}: payload deviceId ${parsed.value.deviceId} does not match topic`,
      );
      return;
    }
    await this.ingestAlert(parsed.value);
  }

  private async ingestVitals(message: Parameters<IngestionStore['persistVitals']>[0]['message']): Promise<void> {
    const timestampMs = Date.parse(message.timestamp);
    const verdict = this.tracker.observe(message.deviceId, message.sequence, timestampMs);
    const epoch = this.tracker.getEpoch(message.deviceId);

    if (verdict.kind === 'gap') {
      this.logger.warn(
        `Sequence gap on ${message.deviceId}: ${verdict.missing} message(s) missing between #${verdict.previousSequence} and #${verdict.receivedSequence}`,
      );
    } else if (verdict.kind === 'reset') {
      this.logger.warn(
        `Sequence reset on ${message.deviceId}: #${verdict.previousLastSequence} -> #${verdict.receivedSequence} (simulator restarted, epoch ${epoch})`,
      );
    }

    const receivedAt = new Date();
    const result = await this.persistWithRetry(() =>
      this.store.persistVitals({ message, verdict, epoch, receivedAt }),
    );
    if (result.inserted) {
      this.realtime.publish('vitals', {
        deviceId: message.deviceId,
        patientId: message.patientId,
        sequence: message.sequence,
        timestamp: message.timestamp,
        scenario: message.scenario,
        spo2: message.spo2?.value ?? null,
        temperature: message.temperature?.value ?? null,
        receivedAt: receivedAt.toISOString(),
      });
    } else if (verdict.kind === 'duplicate') {
      this.logger.debug(`Duplicate vitals ${message.deviceId}#${message.sequence} ignored`);
    }
  }

  private async ingestAlert(message: Parameters<IngestionStore['persistAlert']>[0]['message']): Promise<void> {
    const receivedAt = new Date();
    const result = await this.persistWithRetry(() => this.store.persistAlert({ message, receivedAt }));
    const label = `${message.type}/${message.severity} on ${message.deviceId}: ${message.message}`;
    if (result.action === 'raised') {
      this.logger.log(`Alarm raised (${label})`);
    } else if (result.action === 'cleared') {
      if (result.lateClear) {
        this.logger.warn(`Alarm cleared without a prior raised message (${label})`);
      } else {
        this.logger.log(`Alarm cleared (${label})`);
      }
    } else {
      this.logger.debug(`Duplicate alert message ignored (${message.alertId})`);
    }
    for (const replaced of result.replacedAlarms) {
      this.realtime.publish('alarm', { action: 'cleared', alarm: toAlarmView(replaced) });
    }
    if (result.action !== 'duplicate') {
      this.realtime.publish('alarm', {
        action: result.action,
        alarm: toAlarmView(result.alarm),
      });
    }
  }

  private async persistWithRetry<T>(operation: () => Promise<T>): Promise<T> {
    let attempt = 0;
    for (;;) {
      try {
        return await operation();
      } catch (error) {
        attempt += 1;
        if (this.shutdown.signal.aborted) {
          throw new ShutdownAbortError();
        }
        const delayMs = Math.min(5_000, 200 * 2 ** Math.min(attempt - 1, 5));
        this.logger.error(
          `Database write failed (attempt ${attempt}); message kept unacknowledged, retrying in ${delayMs} ms: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        await this.sleep(delayMs, this.shutdown.signal);
      }
    }
  }

  private sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new ShutdownAbortError());
        return;
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = (): void => {
        clearTimeout(timer);
        reject(new ShutdownAbortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  private describeBroker(url: string): string {
    try {
      const parsed = new URL(url);
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return 'broker';
    }
  }
}
