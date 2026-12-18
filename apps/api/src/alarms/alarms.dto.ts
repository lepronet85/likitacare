import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class ListAlarmsQueryDto {
  @IsOptional()
  @IsIn(['active', 'cleared', 'all'])
  state?: 'active' | 'cleared' | 'all';

  @IsOptional()
  @IsString()
  deviceId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class AckAlarmDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  acknowledgedBy!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
