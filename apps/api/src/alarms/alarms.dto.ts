import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class ListAlarmsQueryDto {
  @ApiPropertyOptional({ description: 'Filter by alarm state', enum: ['active', 'cleared', 'all'], default: 'all' })
  @IsOptional()
  @IsIn(['active', 'cleared', 'all'])
  state?: 'active' | 'cleared' | 'all';

  @ApiPropertyOptional({ description: 'Filter by monitor id', example: 'MON-002' })
  @IsOptional()
  @IsString()
  deviceId?: string;

  @ApiPropertyOptional({ description: 'Maximum number of alarms', minimum: 1, maximum: 500, default: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class AckAlarmDto {
  @ApiProperty({ description: 'Caregiver who acknowledges the alarm', example: 'A. Moussa' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  acknowledgedBy!: string;

  @ApiProperty({ description: 'Mandatory reason for the acknowledgement', example: 'Patient vérifié' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
