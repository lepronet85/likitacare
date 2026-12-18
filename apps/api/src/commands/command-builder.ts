import type { Command, Operator, Parameter, ScenarioName } from '@starter/contracts';
import { PARAMETERS, SCENARIOS } from '@starter/contracts';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString } from 'class-validator';

export const COMMAND_NAMES = [
  'start',
  'stop',
  'set-parameters',
  'set-threshold',
  'remove-threshold',
  'set-scenario',
] as const;

export type CommandName = (typeof COMMAND_NAMES)[number];

export class CommandDto {
  @IsIn(COMMAND_NAMES)
  command!: CommandName;

  @IsOptional()
  @IsBoolean()
  spo2?: boolean;

  @IsOptional()
  @IsBoolean()
  temperature?: boolean;

  @IsOptional()
  @IsString()
  parameter?: string;

  @IsOptional()
  @IsString()
  operator?: string;

  @IsOptional()
  @IsNumber()
  value?: number;

  @IsOptional()
  @IsString()
  scenario?: string;
}

export type BuildCommandResult = { ok: true; command: Command } | { ok: false; reason: string };

const isParameter = (value: unknown): value is Parameter =>
  typeof value === 'string' && (PARAMETERS as readonly string[]).includes(value);

const isOperator = (value: unknown): value is Operator => value === 'lt' || value === 'gt';

const isScenario = (value: unknown): value is ScenarioName =>
  typeof value === 'string' && (SCENARIOS as readonly string[]).includes(value);

/**
 * Validates the raw command payload and maps it to the simulator command
 * contract. Pure function, unit tested.
 */
export function buildCommand(input: CommandDto): BuildCommandResult {
  switch (input.command) {
    case 'start':
      return { ok: true, command: { command: 'start' } };
    case 'stop':
      return { ok: true, command: { command: 'stop' } };
    case 'set-parameters': {
      if (input.spo2 === undefined && input.temperature === undefined) {
        return { ok: false, reason: 'set-parameters requires spo2 and/or temperature booleans' };
      }
      return {
        ok: true,
        command: {
          command: 'set-parameters',
          ...(input.spo2 !== undefined ? { spo2: input.spo2 } : {}),
          ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
        },
      };
    }
    case 'set-threshold': {
      if (!isParameter(input.parameter)) {
        return { ok: false, reason: 'parameter must be spo2 or temperature' };
      }
      if (!isOperator(input.operator)) {
        return { ok: false, reason: 'operator must be lt or gt' };
      }
      if (typeof input.value !== 'number' || !Number.isFinite(input.value)) {
        return { ok: false, reason: 'value must be a finite number' };
      }
      return {
        ok: true,
        command: {
          command: 'set-threshold',
          parameter: input.parameter,
          operator: input.operator,
          value: input.value,
        },
      };
    }
    case 'remove-threshold': {
      if (!isParameter(input.parameter)) {
        return { ok: false, reason: 'parameter must be spo2 or temperature' };
      }
      if (!isOperator(input.operator)) {
        return { ok: false, reason: 'operator must be lt or gt' };
      }
      return {
        ok: true,
        command: { command: 'remove-threshold', parameter: input.parameter, operator: input.operator },
      };
    }
    case 'set-scenario': {
      if (!isScenario(input.scenario)) {
        return { ok: false, reason: `scenario must be one of ${SCENARIOS.join(', ')}` };
      }
      return { ok: true, command: { command: 'set-scenario', scenario: input.scenario } };
    }
    default:
      return { ok: false, reason: `command must be one of ${COMMAND_NAMES.join(', ')}` };
  }
}
