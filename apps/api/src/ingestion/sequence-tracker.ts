export type SequenceVerdict =
  | { kind: 'first' }
  | { kind: 'in-order' }
  | { kind: 'gap'; previousSequence: number; receivedSequence: number; missing: number }
  | { kind: 'duplicate'; lastSequence: number }
  | { kind: 'reset'; previousLastSequence: number; receivedSequence: number; epoch: number };

interface DeviceSequenceState {
  lastSequence: number;
  lastTimestampMs: number;
  epoch: number;
}

/**
 * Tracks the simulator `sequence` per monitor to detect gaps (lost messages)
 * and restarts (the simulator resets `sequence` to 1). Pure in-memory logic,
 * seeded from PostgreSQL at startup.
 *
 * `epoch` identifies one simulator run so measurements from a new run (sequence
 * back to 1) do not collide with the previous run's (deviceId, sequence).
 */
export class SequenceTracker {
  private readonly states = new Map<string, DeviceSequenceState>();

  seed(deviceId: string, lastSequence: number, lastTimestampMs: number, epoch = 0): void {
    this.states.set(deviceId, { lastSequence, lastTimestampMs, epoch });
  }

  observe(deviceId: string, sequence: number, timestampMs: number): SequenceVerdict {
    const state = this.states.get(deviceId);
    if (!state) {
      this.states.set(deviceId, { lastSequence: sequence, lastTimestampMs: timestampMs, epoch: 0 });
      return { kind: 'first' };
    }

    if (sequence === state.lastSequence + 1) {
      state.lastSequence = sequence;
      state.lastTimestampMs = Math.max(state.lastTimestampMs, timestampMs);
      return { kind: 'in-order' };
    }

    if (sequence > state.lastSequence + 1) {
      const previousSequence = state.lastSequence;
      state.lastSequence = sequence;
      state.lastTimestampMs = Math.max(state.lastTimestampMs, timestampMs);
      return {
        kind: 'gap',
        previousSequence,
        receivedSequence: sequence,
        missing: sequence - previousSequence - 1,
      };
    }

    // sequence <= lastSequence: either a redelivered duplicate or a simulator restart.
    if (timestampMs > state.lastTimestampMs) {
      const previousLastSequence = state.lastSequence;
      state.lastSequence = sequence;
      state.lastTimestampMs = timestampMs;
      state.epoch += 1;
      return { kind: 'reset', previousLastSequence, receivedSequence: sequence, epoch: state.epoch };
    }

    return { kind: 'duplicate', lastSequence: state.lastSequence };
  }

  getLastSequence(deviceId: string): number | undefined {
    return this.states.get(deviceId)?.lastSequence;
  }

  getEpoch(deviceId: string): number {
    return this.states.get(deviceId)?.epoch ?? 0;
  }
}
