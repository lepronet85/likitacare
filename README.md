# Vital Signs Monitoring Platform — Technical Exercise

Real-time monitoring platform for hospitalized patients: five simulated bedside monitors publish SpO2 and body
temperature over MQTT five times per second, alarms are raised and cleared by the simulator, nurses acknowledge
alarms, and thresholds / publishing can be controlled from the web application.

The deliverable contains:

- **API** — NestJS 12, Prisma 7 (PostgreSQL 17), MQTT ingestion with an at-least-once guarantee, REST API,
  Swagger/OpenAPI documentation and a Server-Sent Events stream.
- **Web** — Angular 22 (standalone components, signals, zoneless, new control flow) with a real-time dashboard,
  a detailed patient screen (custom SVG charts, hover cursor, thresholds preview, event journal, alarm timeline,
  acknowledgement modal) and an alarms & thresholds screen (filters, inline editing, CSV export).
- **Alarm sound engine** — critical/technical sounds, priority, 2-minute mute, new-alarm relaunch, browser audio
  activation and permanent visible state.
- **Tests** — unit tests on the important logic and a real PostgreSQL test proving duplicate MQTT deliveries are
  stored once.
- **Docker Compose** — full stack (PostgreSQL + simulator + API + web).

The user interface is in French; code, comments and documentation are in English.

---

## Quick start

### Option A — Full stack with Docker Compose (recommended to evaluate)

Prerequisites: Docker with Compose v2.

```bash
cp .env.example .env
docker compose up --build -d
```

Then open:

| URL | What |
|---|---|
| http://localhost:4200 | Angular web application |
| http://localhost:3000/api/docs | Swagger UI / OpenAPI |
| http://localhost:3000/api/health | API liveness |
| http://localhost:8080/monitors | Simulator current state (debug) |

The API container applies pending Prisma migrations automatically at startup, then connects to the simulator
over MQTT (`mqtt://simulator:1883`). The web container (nginx) serves the Angular build and proxies `/api`
(REST + SSE, buffering disabled for SSE) to the API container.

### Option B — Local development (hot reload)

Prerequisites: Node.js `^22.22.3`, `^24.15.0` or `>= 26` (Angular CLI 22 requirement; the starter also declares
`node >= 24`, tested locally with Node 26.15.1) and Docker with Compose.

```bash
cp .env.example .env
docker compose up -d db simulator   # infrastructure only
npm ci
npm run db:deploy -w @starter/api   # apply Prisma migrations
npm run dev                         # API (:3000) + web dev server (:4200)
```

Open http://localhost:4200. `npm run check-env` verifies Node, Docker, PostgreSQL, MQTT, simulator data and the
optional API health endpoint.

The connection settings come from the `DB_*` variables in `.env` (locally) or from the Compose service environment
(`db` host, port 5432); the API and Prisma build the PostgreSQL URL from them. `DATABASE_URL` remains optional and
takes precedence when set (e.g. a managed database), so credentials never need to be written as a literal URI in
tracked files.

> If the full Docker stack is already running, stop the API and web containers first
> (`docker compose stop api web`) before using `npm run dev`, otherwise ports 3000/4200 conflict.

### Useful commands

| Command | Role |
|---|---|
| `npm run dev` | API + web in watch mode (local) |
| `npm run start:api` / `npm run start:web` | Run one app locally |
| `npm run build` | Build API and web |
| `npm run db:migrate -w @starter/api` | Create/apply a migration in development |
| `npm run db:deploy -w @starter/api` | Apply existing migrations (used by the API container) |
| `npm run db:studio -w @starter/api` | Prisma Studio |
| `npm test` | API unit/integration tests + web unit tests |
| `npm run test:e2e -w @starter/api` | API e2e tests (requires PostgreSQL; see `test/health.e2e-spec.ts`) |
| `npm run lint` | API lint (oxlint, type-aware) |
| `docker compose logs -f api web` | Full-stack logs |
| `docker compose down` | Stop the full stack (add `-v` to drop the database volume) |

---

## Architecture

```
┌──────────────────────┐   MQTT 3.1.1, QoS 1   ┌──────────────────────────────────┐
│ Simulator container  │  vitals + alerts      │ NestJS API                       │
│ 5 monitors + broker  │ ────────────────────▶ │                                  │
│ HTTP GET /monitors   │ ◀──────────────────── │  MqttIngestionService            │
└──────────────────────┘  commands             │   ├ topic/JSON/schema validation │
          ▲                                     │   ├ SequenceTracker (gaps/epoch) │
          │  state reconciliation               │   ├ IngestionStore (transactions)│
          └─────────────────────────────────────│   ├ SimulatorSyncService         │
                                                │   ├ Monitors / Alarms / Commands │
                                                │   ├ RealtimeService (SSE bus)    │
                                                │   └ Swagger / OpenAPI            │
                                                └──────────────┬───────────────────┘
                                                               │ Prisma 7 + @prisma/adapter-pg
                                                               ▼
                                                ┌──────────────────────────────────┐
                                                │ PostgreSQL 17                    │
                                                │ monitors, measurements, alarms,  │
                                                │ thresholds, command_logs, events │
                                                └──────────────────────────────────┘
                                                               ▲
                                                               │ REST + SSE (EventSource)
                                                ┌──────────────┴───────────────────┐
                                                │ Angular 22 SPA                   │
                                                │  MonitorStore (signals)          │
                                                │  Dashboard / Patient detail /    │
                                                │  Alarms & thresholds             │
                                                │  VitalChart (custom SVG)         │
                                                │  AlarmSoundService               │
                                                └──────────────────────────────────┘
```

### Backend modules (`apps/api/src`)

| Module | Responsibility |
|---|---|
| `database` | `PrismaService` (single PrismaClient using the node-postgres driver adapter) |
| `ingestion` | MQTT connection, validation, sequence tracking, transactional persistence, simulator state sync |
| `monitors` | Monitor views, measurement history (cursor-paginated), chart series, event journal |
| `alarms` | Alarm list and acknowledgement (`acknowledgedBy`, `reason`) |
| `commands` | Validated commands forwarded to the simulator with audit log and local state update |
| `realtime` | SSE endpoint `/api/realtime` and in-process event bus |
| `health` | Liveness endpoint |
| `common` | Global exception filter: generic message + correlation id, technical detail only in server logs |

### Frontend structure (`apps/web/src/app`)

```
core/
  models.ts               API and SSE types
  api.service.ts          typed REST client
  realtime.service.ts     EventSource wrapper, connection state signal, manual retry on CLOSED
  monitor-store.service.ts  signal store: monitors, alarms, 60 s history, summaries, errors, clock
  monitor-status.ts       pure monitor state machine (alarm > technical > stopped > no-data/stale > stable)
  format.ts               French formatting helpers (bed label, durations, alarm messages…)
  series.ts               pure helpers: series/live merge, summary merge, normal range, timeline
  alarms-csv.ts           pure CSV export
  sound-logic.ts          pure alarm-sound selection logic
  alarm-sound.service.ts  HTMLAudio playback, mute timer, browser activation, new-alarm relaunch
shared/
  monitor-card/           dashboard card (banner, badge, vitals tiles, 60 s sparklines)
  sparkline/              lightweight SVG sparkline
  status-badge/           state badge with icon + text (never color alone)
  vital-chart/            SVG chart with thresholds, zones, alarm markers, hover cursor/tooltip
  ack-alarm-modal/        acknowledgement dialog with mandatory caregiver + reason
pages/
  dashboard/              overview (synthesis, filters, monitor grid, active alarms panel)
  patient-detail/         detail screen (period selector, charts, thresholds preview, journal, timeline)
  alarms/                 unified alarm history, CSV export, thresholds per monitor, apply to all
app.*                     shell (header, clock, connection pill, sound controls, activation banner, nav)
```

---

## Features

### Backend

- **MQTT ingestion** of `monitors/+/vitals` and `monitors/+/alerts` (QoS 1, MQTT 3.1.1, persistent session).
- **No-loss delivery** (see dedicated section below): PUBACK sent only after the database commit, broker-side
  queueing while the API is down, infinite retry with exponential backoff if PostgreSQL is unavailable, graceful
  shutdown, idempotent inserts.
- **Data persistence** of every measurement (raw, 5 Hz) and every alarm lifecycle (`raised` → `cleared` →
  optional acknowledgement), plus thresholds, command audit log and unified event journal.
- **Simulator state reconciliation** at startup and after MQTT (re)connections so alarms already active in the
  simulator are adopted, stale alarms from a simulator restart are closed, and duplicate active alarms are cleaned.
- **REST endpoints** (all under `/api`, documented in Swagger at `/api/docs`):

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | API liveness |
| `GET /api/monitors` | Monitors with latest vitals, thresholds, active alarms, publishing state |
| `GET /api/monitors/:deviceId` | Same view for one monitor |
| `GET /api/monitors/:deviceId/measurements?from&to&limit&cursor` | Raw history, cursor-paginated (max 1000/page) |
| `GET /api/monitors/:deviceId/series?from&to&points` | Chart series: PostgreSQL `date_bin` buckets + exact raw summary (min/max/avg) |
| `GET /api/monitors/:deviceId/events?from&to&limit` | Unified journal (alarms, acknowledgements, commands, gaps, resets) |
| `GET /api/alarms?state=active\|cleared\|all&deviceId&limit` | Active and/or past alarms |
| `POST /api/alarms/:alertId/ack` | Acknowledge an active alarm with `{ acknowledgedBy, reason }` (idempotent, 409 if ended) |
| `POST /api/monitors/:deviceId/commands` | `start`, `stop`, `set-parameters`, `set-threshold`, `remove-threshold`, `set-scenario` |
| `GET /api/realtime` | SSE stream: `connected`, `heartbeat` (15 s), `vitals`, `alarm`, `monitor` |

- **Commands**: validated (DTO + pure `buildCommand`), sent to the broker QoS 1 (awaited PUBACK) then persisted in
  one transaction with the state update and audit event. `remove-threshold` also closes locally the matching
  active alarms because the simulator clears them silently without a `cleared` message.
- **Errors**: unexpected errors never leak technical details to the client; the existing global filter returns a
  generic message and a `correlationId`, with stack traces only in logs.

### Frontend

- **Dashboard** `/moniteurs`: synthesis cards, filters with counts, search, sort (severity first), 5 monitor cards,
  active-alarms side panel. Each card shows patient/monitor, SpO2 and temperature, 60 s sparklines, last data age
  and sequence number. States are always explicit with icon + text: `Alarme`, `Capteur débranché`, `Envoi arrêté`,
  `Aucune donnée`, `Données interrompues`, `Stable`, loading spinner, empty state, generic error banner with retry,
  server-disconnection banner.
- **Patient detail** `/patients/:deviceId`: patient banner with `Arrêter / Démarrer l'envoi`, alarm banner with
  `Acquitter…`, period selector `1 min / 15 min / 1 h`, `Suivre en direct`, `Marqueurs d'alarme`, `Zone normale`;
  two custom SVG charts (SpO2, Température) with hover cursor + tooltip (time, value, alarm info), threshold dashed
  lines, normal/abnormal zones, alarm marker bands/icons, statistics (min/max/avg, time outside thresholds);
  editable thresholds with **live preview before applying** (curves, zones, stats, card borders update while
  dragging; `Aperçu non appliqué` / `Seuils appliqués`; `Annuler` / `Appliquer`); event journal; last-hour alarm
  timeline; acknowledgement modal with mandatory caregiver and reason.
- **Alarms & thresholds** `/alarmes`: filter chips (Toutes/Actives/Critiques/Techniques), monitor and period
  selects, unified alarm table with active highlighting, acknowledgement action, detail link, CSV export of the
  filtered list; per-monitor thresholds table with inline editing (`Modifier` → `Annuler`/`Enregistrer`), publishing
  flags, row state (`Actif`/`En attente…`/`Arrêté`), `Démarrer` for stopped monitors, and `Appliquer à tous` modal.
- **Sound alarms**:
  - critical (`severity: "critical"`) → `alarm-critical.wav` looped while active and not acknowledged;
  - technical (`type: "technical"`) → `alarm-technical.wav` looped; one sound at a time, critical wins;
  - `Couper 2 min`: pauses sound, keeps alarms displayed, shows countdown; a new audible alarm relaunches sound
    immediately; at expiry sound resumes if still needed; sound stops when the alarm is cleared/acknowledged;
  - `Activer le son` button in the header (browser autoplay policy), visible state (`Son désactivé`,
    `Son actif`, `Alarme sonore`, `Son coupé · 01:42`), plus a global warning banner when an alarm is active while
    sound is disabled.
- **Accessibility / French UI**: every status uses icon + text, never color alone; aria labels on cards/charts/actions;
  responsive layouts.

---

## Data model and choices

PostgreSQL schema (`apps/api/prisma/schema.prisma`), migrations in `apps/api/prisma/migrations/`:

- **`monitors`** — one row per bedside monitor/patient (`device_id` PK, `patient_id`), current publishing state
  (`running`, `spo2_enabled`, `temperature_enabled`), scenario, sequence checkpoint (`last_sequence`) and
  `stream_epoch` (incremented when the simulator restarts and its sequence resets to 1), last received/measurement
  timestamps.
- **`measurements`** — one row per vitals message (5 Hz × 5 monitors = 25 rows/s). `spo2` and `temperature` are
  nullable (`null` when parameter disabled or SpO2 probe disconnected). **Unique `(device_id, stream_epoch,
  sequence)`** is the idempotence key: an MQTT redelivery cannot insert the same message twice, while measurements
  from a new simulator run (sequence back to 1) are stored in a new epoch instead of being rejected. Index
  `(device_id, timestamp)` for time-range queries.
- **`alarms`** — one row per alarm, PK = simulator `alert_id`; full lifecycle in one row: type
  (`threshold`/`technical`), severity, parameter/operator/threshold, message, `raised_at`/`raised_value`,
  `cleared_at`/`cleared_value`, acknowledgement (`acknowledged_at`, `acknowledged_by`, `acknowledge_reason`),
  `last_event_at`. An alarm is active while `cleared_at IS NULL`. Indexes on `(device_id, raised_at)` and
  `cleared_at`.
- **`thresholds`** — unique `(device_id, parameter, operator)` mirroring the simulator's one-threshold-per-pair rule.
- **`command_logs`** — audit trail of every accepted command (JSON payload).
- **`event_logs`** — unified timeline for the detail journal and alarm timeline: `alarm_raised`, `alarm_cleared`
  (with reason), `alarm_acknowledged`, `command_sent`, `sequence_gap`, `sequence_reset`.

Details:

- `timestamptz(3)` everywhere (simulator timestamps have millisecond precision); enums in PostgreSQL for alarm
  type/severity/parameter/operator; FK to `monitors` with `ON DELETE CASCADE`.
- `BIGINT` autoincrement IDs for measurements/events (25 rows/s would overflow a 32-bit id within weeks).
- **Prisma 7** with `prisma-client` generator and `@prisma/adapter-pg` (node-postgres pool): declarative schema,
  SQL migrations, typed client, `createMany({ skipDuplicates: true })`, transactions. Generated client is ignored
  in Git and produced by `postinstall` (`prisma generate`).
- **Why Prisma**: good readability, migration history and typed queries; trade-off: code generation step and less
  transparency for advanced SQL. For the chart aggregation endpoint we use `prisma.$queryRaw` with PostgreSQL
  `date_bin` to stay efficient.

### Reliability / "no data loss" design

MQTT QoS 1 means **at least once**: duplicates are possible, loss is not. The pipeline is designed so that no
message is acknowledged before it is safely committed:

1. **Persistent MQTT session** (`clean: false`, stable `clientId`, QoS 1 subscriptions): while the API is down or
   disconnected, the broker queues unacknowledged QoS 1 messages and delivers them on reconnect (verified: session
   present and queued messages received after reconnect). The broker only supports MQTT 3.1.1 (MQTT 5 is refused).
2. **PUBACK after PostgreSQL commit**: `mqtt.js` has no `manualAcks` option for MQTT 3.1.1, so we override
   `client.handleMessage(packet, callback)`. The callback (which sends PUBACK) is called only after the message is
   parsed, validated and committed to PostgreSQL. mqtt.js processes messages one at a time, so a slow database
   naturally backpressures ingestion instead of dropping messages.
3. **Database outage**: writes are retried forever with exponential backoff (200 ms → 5 s); the message stays
   unacknowledged. The connection stays open, no message is acknowledged while unpersisted.
4. **Crash before commit**: no PUBACK → the broker redelivers the message on the next session. If the crash happened
   after the commit but before/around the PUBACK, the redelivered duplicate is neutralized by the unique constraint
   (`skipDuplicates`) and the sequence checkpoint.
5. **Duplicate detection**: DB unique constraint + in-memory `SequenceTracker` seeded from PostgreSQL at startup.
   `sequence_gap` events are recorded with the number of missing messages; `sequence_reset` increments the epoch so
   simulator restarts do not reject new data.
6. **Graceful shutdown** (`enableShutdownHooks`, `OnModuleDestroy`): stop accepting new work, let the in-flight
   message commit and send its PUBACK (5 s grace), otherwise abort retries and close without acknowledging so the
   broker redelivers it next time.
7. **Simulator truth reconciliation**: the simulator does not retain alerts; `SimulatorSyncService` reads
   `GET /monitors` at startup and 1.5 s after each MQTT connection to adopt already-active alarms, close stale ones
   after a simulator restart, remove duplicate active alarms and resync thresholds/publishing flags. Synthetic
   adopted alarms (`alertId` `simulator:…`) are reconciled when the real MQTT `raised`/`cleared` arrives
   (`superseded_by_monitor_alert`, or closing the matching active alarm for a late `cleared` with unknown alertId).
8. **Known limitation (honest trade-off)**: the simulator broker itself does not persist messages on disk; if the
   broker container restarts while the API is down, messages published during that window are lost at the broker
   level and cannot be recovered (no historical endpoint on the simulator). With the full stack, both restart
   together under Compose (`restart: unless-stopped`). Next step would be a local disk spool / durable broker
   configuration.

### Other trade-offs

- **SSE vs WebSocket**: the server → browser flow is unidirectional (vitals, alarms, monitor updates); SSE is
  native in Nest (`@Sse`) and in browsers (auto-reconnect), simpler through proxies, with a heartbeat every 15 s.
  Commands go through REST POST. Limitation: the event bus is in-process (single API instance); multi-instance
  deployment would need PostgreSQL `LISTEN/NOTIFY` or Redis pub/sub.
- **Chart data**: `/series` returns at most ~600 averaged buckets via PostgreSQL `date_bin` plus an exact raw
  `COUNT/MIN/MAX/AVG` summary; the frontend merges live SSE points after `series.to` and refreshes every 30 s. The
  separate `/measurements` endpoint remains raw, cursor-paginated, max 1000 rows per request for exports/drill-down.
- **Alarm list in the store**: the frontend loads up to 500 alarms (`GET /alarms?limit=500`) and keeps them updated
  through SSE; no server-side pagination on the alarms endpoint yet (next step).
- **Acknowledgement**: idempotent (second call keeps the first caregiver/reason), refused on cleared alarms. Both
  critical and technical alarms stop sounding once acknowledged; critical priority remains otherwise.
- **CSV export**: generated client-side from the filtered list (semicolon separator, UTF-8 BOM for French Excel).
- **Security**: no authentication is required by the exercise; in production the API would need auth/roles
  (caregiver identity is currently free text in the acknowledgement form), TLS for MQTT/HTTP and audit hardening.

---

## Tests

- **API: 27 tests** (`npm test -w @starter/api`):
  - `message-parser.spec.ts`: topic parsing, vitals/alert runtime validation, malformed payload rejection;
  - `sequence-tracker.spec.ts`: in-order, gaps, duplicates, simulator reset/epoch;
  - `command-builder.spec.ts`: command validation rules;
  - `ingestion-store.spec.ts` (real PostgreSQL, skipped automatically if DB unreachable): **a vitals message received
    twice is stored once**, gap event creation, duplicate alarm lifecycle, epoch storage after simulator restart,
    reconciliation of sync-seeded alarms with real MQTT raise/clear;
  - `health.controller.spec.ts`.
- **Web: 28 tests** (`npm test -w @starter/web -- --watch=false`): app shell, monitor status state machine, French
  formatting helpers, alarm banner/CSV helpers, series logic (live merge, summary merge, out-of-range duration,
  normal range, timeline segments/markers), sound logic (priority, acknowledgement exclusion, new-alarm detection,
  mute expiration).
- **E2E**: starter health e2e (`apps/api/test/health.e2e-spec.ts`) boots the Nest application; requires PostgreSQL.

---

## What I would do next

- Broker/API durability hardening: durable broker persistence or local write-ahead spool for very long outages;
  multi-instance SSE with PostgreSQL `LISTEN/NOTIFY`.
- Alarm history pagination (cursor) and server-side retention/archiving for measurements (daily partitions).
- Authentication/roles (who acknowledges), HTTPS and secure MQTT, rate limiting on commands, full audit export.
- More automated tests: Playwright e2e for the UI interactions (hover tooltip, thresholds preview, acknowledgement),
  command pipeline integration tests with a real broker, load test at 25 msg/s+ during DB slowdown.
- Accessibility audit (axe), i18n extraction, tablet/mobile layout refinements.
- Metrics/observability: OpenTelemetry traces, ingestion lag, queue depth, gap counters, alerting.

---

## Troubleshooting

- **`Tried writing to closed dispatcher` / `sass-embedded` on macOS 13**: `sass-embedded` ≥ 1.98 requires macOS 14+;
  the root `package.json` pins `sass-embedded` to `1.97.3` through `overrides`. If `node_modules/sass-embedded` shows
  a newer version, remove `node_modules` and `package-lock.json` and run `npm install` again (npm reuses its hidden
  lockfile otherwise). Alternative: `NG_BUILD_SASS_EMBEDDED=0` (slower pure-JS Sass). On macOS 14+ the override can be
  removed.
- **Angular CLI refuses to start**: Angular 22 requires Node `^22.22.3`, `^24.15.0` or `>= 26` (`nvm use 24`/`26`).
- **PostgreSQL port already used locally**: set `DB_PORT` and `DATABASE_URL` in `.env` consistently (e.g. 5433) and
  restart `docker compose up -d db`; `docker-compose.yml` and `npm run check-env` both read `DB_PORT`.
- **Full stack vs local dev**: `docker compose up -d` starts all four services; for `npm run dev` on the host use
  only `docker compose up -d db simulator` (or stop `api`/`web` containers) to avoid port conflicts.
