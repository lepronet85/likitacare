import { describe, expect, it } from 'vitest';
import { buildCommand, type CommandDto } from './command-builder.js';

describe('buildCommand', () => {
  it('builds simple start/stop commands', () => {
    expect(buildCommand({ command: 'start' })).toEqual({ ok: true, command: { command: 'start' } });
    expect(buildCommand({ command: 'stop' })).toEqual({ ok: true, command: { command: 'stop' } });
  });

  it('builds set-parameters with provided flags only', () => {
    expect(buildCommand({ command: 'set-parameters', spo2: true })).toEqual({
      ok: true,
      command: { command: 'set-parameters', spo2: true },
    });
    expect(buildCommand({ command: 'set-parameters' }).ok).toBe(false);
  });

  it('builds threshold commands', () => {
    expect(
      buildCommand({ command: 'set-threshold', parameter: 'temperature', operator: 'lt', value: 30 }),
    ).toEqual({
      ok: true,
      command: {
        command: 'set-threshold',
        parameter: 'temperature',
        operator: 'lt',
        value: 30,
      },
    });
    expect(
      buildCommand({ command: 'remove-threshold', parameter: 'spo2', operator: 'lt' }),
    ).toEqual({
      ok: true,
      command: { command: 'remove-threshold', parameter: 'spo2', operator: 'lt' },
    });
  });

  it('builds set-scenario', () => {
    expect(buildCommand({ command: 'set-scenario', scenario: 'fever' })).toEqual({
      ok: true,
      command: { command: 'set-scenario', scenario: 'fever' },
    });
  });

  it('rejects invalid payloads', () => {
    const cases: CommandDto[] = [
      { command: 'unknown' as CommandDto['command'] },
      { command: 'set-threshold', parameter: 'spo2', operator: 'lt' },
      { command: 'set-threshold', parameter: 'spo2', operator: 'eq', value: 90 },
      { command: 'set-threshold', parameter: 'heart', operator: 'lt', value: 90 },
      { command: 'set-threshold', parameter: 'temperature', operator: 'gt', value: Number.NaN },
      { command: 'remove-threshold', parameter: 'spo2' },
      { command: 'set-scenario', scenario: 'unknown' },
    ];
    for (const input of cases) {
      expect(buildCommand(input).ok).toBe(false);
    }
  });
});
