import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsISO8601, IsOptional, Matches, Max, Min } from 'class-validator';

export class MeasurementsQueryDto {
  @ApiPropertyOptional({ description: 'Start of the period (ISO 8601)', example: '2026-12-18T11:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: 'End of the period (ISO 8601)', example: '2026-12-18T12:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ description: 'Maximum number of measurements per page', minimum: 1, maximum: 1000, default: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque cursor: id of the last measurement of the previous page', example: '19404' })
  @IsOptional()
  @Matches(/^\d+$/)
  cursor?: string;
}

export class SeriesQueryDto {
  @ApiPropertyOptional({ description: 'Start of the period (ISO 8601). Defaults to 15 minutes before "to"' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: 'End of the period (ISO 8601). Defaults to now' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ description: 'Target number of chart points (server-side bucketing)', minimum: 50, maximum: 2000, default: 600 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(50)
  @Max(2000)
  points?: number;
}

export class EventsQueryDto {
  @ApiPropertyOptional({ description: 'Start of the period (ISO 8601)' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: 'End of the period (ISO 8601)' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ description: 'Maximum number of events', minimum: 1, maximum: 500, default: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}
