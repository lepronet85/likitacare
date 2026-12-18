import { describe, expect, it } from 'vitest';
import { SequenceTracker } from './sequence-tracker.js';

describe('SequenceTracker', () => {
  it('starts at first message then advances in order', () => {
    const tracker = new SequenceTracker();
    expect(tracker.observe('MON-001', 1, 1000)).toEqual({ kind: 'first' });
    expect(tracker.observe('MON-001', 2, 1200)).toEqual({ kind: 'in-order' });
    expect(tracker.getLastSequence('MON-001')).toBe(2);
  });

  it('detects gaps and reports the number of missing messages', () => {
    const tracker = new SequenceTracker();
    tracker.seed('MON-001', 10, 1000);
    expect(tracker.observe('MON-001', 14, 2000)).toEqual({
      kind: 'gap',
      previousSequence: 10,
      receivedSequence: 14,
      missing: 3,
    });
    expect(tracker.getLastSequence('MON-001')).toBe(14);
  });

  it('treats a redelivered message as duplicate and keeps the checkpoint', () => {
    const tracker = new SequenceTracker();
    tracker.seed('MON-001', 10, 2000);
    expect(tracker.observe('MON-001', 10, 2000)).toEqual({ kind: 'duplicate', lastSequence: 10 });
    expect(tracker.observe('MON-001', 9, 1800)).toEqual({ kind: 'duplicate', lastSequence: 10 });
    expect(tracker.getLastSequence('MON-001')).toBe(10);
  });

  it('detects a simulator restart when sequence goes back to 1 with a newer timestamp', () => {
    const tracker = new SequenceTracker();
    tracker.seed('MON-001', 50, 1000);
    expect(tracker.observe('MON-001', 1, 5000)).toEqual({
      kind: 'reset',
      previousLastSequence: 50,
      receivedSequence: 1,
      epoch: 1,
    });
    expect(tracker.getEpoch('MON-001')).toBe(1);
    expect(tracker.observe('MON-001', 2, 5200)).toEqual({ kind: 'in-order' });
  });

  it('detects a restart even when the first received sequence is not 1', () => {
    const tracker = new SequenceTracker();
    tracker.seed('MON-001', 50, 1000);
    expect(tracker.observe('MON-001', 7, 5000)).toEqual({
      kind: 'reset',
      previousLastSequence: 50,
      receivedSequence: 7,
      epoch: 1,
    });
  });

  it('keeps the epoch across a seed/restart and increments it again on another reset', () => {
    const tracker = new SequenceTracker();
    tracker.seed('MON-001', 10, 1000, 2);
    expect(tracker.getEpoch('MON-001')).toBe(2);
    expect(tracker.observe('MON-001', 1, 5000)).toMatchObject({ kind: 'reset', epoch: 3 });
  });

  it('tracks each monitor independently', () => {
    const tracker = new SequenceTracker();
    tracker.seed('MON-001', 10, 1000);
    expect(tracker.observe('MON-002', 1, 1100)).toEqual({ kind: 'first' });
    expect(tracker.observe('MON-001', 11, 1200)).toEqual({ kind: 'in-order' });
  });
});
