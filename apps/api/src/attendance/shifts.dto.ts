import { IsDateString, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateShiftDto {
  @IsString() @MaxLength(100) name!: string;
  @IsString() @MaxLength(80) timezone!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) startLocalTime!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) endLocalTime!: string;
  @IsInt() @Min(0) @Max(240) lateGraceMinutes!: number;
  @IsInt() @Min(0) @Max(240) earlyGraceMinutes!: number;
}

export class AssignShiftDto {
  @IsUUID() userId!: string;
  @IsUUID() shiftId!: string;
  @IsDateString() effectiveFrom!: string;
  @IsOptional() @IsDateString() effectiveTo?: string;
}
