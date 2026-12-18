# AI Usage

This exercise was built as a pair-programming session with an AI coding agent, under my direction and with
systematic verification against the simulator, PostgreSQL and a real browser.

## Tools used

- **OpenCode CLI agent (DeepSeek model)** — architecture proposals, step-by-step implementation, code generation,
  test writing, documentation drafting, and live verification (commands, HTTP requests, database queries).
- **Figma MCP server** — design context extraction from the provided Figma file (screen structure, component
  variants, design tokens, layout measurements, text content). The Figma MCP hit its Starter plan quota during the
  last screen; I used an earlier exported overview image for the remaining screen and the already extracted tokens.
- **Chrome browser automation** — visual verification of the Angular UI (screenshots, DOM assertions, simulated
  pointer events for the chart tooltip, form interactions, audio API instrumentation to verify the sound engine
  without blasting the room).

## How AI was used

- I chose the key technical options first: **Prisma 7 + PostgreSQL** (transactional schema, migrations, typed client),
  **SSE** for server → browser real-time, **custom SVG charts** (no chart library), and **Angular signals / standalone
  components / zoneless / new control flow**.
- The agent wrote most of the code and tests; every step ended with a build, lint, unit tests, and a live check
  against the running simulator and database. The `README_PRESENTATION.md` file is my private French oral-exam
  cheat sheet (ignored in Git) and documents the concepts used.
- Design tokens from the Figma mockups were used as a guide and adapted to the starter `_tokens.scss` / `_theme.scss`
  theme; the user interface is in French, code and comments in English.

## Example where an AI proposal was corrected or rejected

Several AI proposals were rejected or corrected after checking the real behaviour of the simulator:

1. **MQTT acknowledgement strategy (rejected proposal)**. The initial plan was to batch database writes and rely on
   an MQTT 5 `customHandleAcks`/manual-ack option to send PUBACK after the batch commit. Probing the simulator
   broker showed it only accepts **MQTT 3.1.1** (`Connection refused: Unacceptable protocol version` for MQTT 5),
   and `mqtt.js` has no `manualAcks` for 3.1.1. I rejected the batching-with-manual-acks approach and we implemented
   a strict per-message `client.handleMessage` override that commits to PostgreSQL before sending PUBACK, relying
   on mqtt.js's one-message-at-a-time pump for backpressure. This also keeps the "no loss" story simple and honest.
2. **Sequence reset after simulator restart (data model correction)**. The first schema used
   `UNIQUE (device_id, sequence)`. While testing we realised the simulator resets `sequence` to 1 when it restarts,
   which would have made the database reject every new measurement as a duplicate. I had the model corrected with
   `(device_id, stream_epoch, sequence)` and an epoch increment in `SequenceTracker`, plus a migration.
3. **Active alarms before API startup (rejected assumption)**. The initial assumption was that MQTT alert messages
   would always be enough. A real browser check showed the dashboard displaying SpO2 83 % as "Stable" because the
   simulator had raised that alarm before the API started and does not retain alerts. We added
   `SimulatorSyncService` (HTTP `GET /monitors`) with stale-alarm closing, duplicate cleanup, and reconciliation
   between adopted alarms and real MQTT raise/clear messages.
4. **Figma MCP access failure**. The first Figma link returned `Figma could not access the requested file` even
   after OAuth re-authentication. Instead of retrying the same call in a loop, I switched to the authenticated
   browser session to read the file metadata and later used the accessible copy of the mockups; the agent also
   recorded the limitation as MCP feedback.

All code was reviewed, explained step by step, and tested with `npm test`, `npm run build`, `npm run lint`, live API
calls, and browser checks; the test that proves a duplicated MQTT message is stored once runs against the real
PostgreSQL database when Docker is up.
