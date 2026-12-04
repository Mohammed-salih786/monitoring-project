import { IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { AttendanceMode } from '@prisma/client';

export class CheckInDto {
  @IsEnum(AttendanceMode) mode!: AttendanceMode;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class AttendanceOverrideDto {
  @IsUUID() userId!: string;
  @IsEnum(AttendanceMode) mode!: AttendanceMode;
  @IsDateString() occurredAt!: string;
  @IsString() @MaxLength(1000) reason!: string;
}

export class VerifyAttendanceDto {
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
