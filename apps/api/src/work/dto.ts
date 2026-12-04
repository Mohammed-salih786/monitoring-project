import { IsDateString, IsEnum, IsOptional, IsString, IsUrl, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { ApprovalStatus, Priority, TaskStatus } from '@prisma/client';

export class CreateTaskDto {
  @IsString() @MinLength(1) @MaxLength(180) title!: string;
  @IsOptional() @IsString() @MaxLength(20_000) descriptionHtml?: string;
  @IsEnum(Priority) priority!: Priority;
  @IsDateString() executionDate!: string;
  @IsUUID() assigneeId!: string;
  @IsOptional() @IsUUID() projectTagId?: string;
  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) proofUrl?: string;
}

export class ChangeTaskStatusDto {
  @IsEnum(TaskStatus) status!: TaskStatus;
  @IsOptional() @IsString() @MaxLength(2000) feedback?: string;
}

export class CarryForwardDto {
  @IsDateString() executionDate!: string;
}

export class CreateWorkLogDto {
  @Matches(/^(0|[1-9]\d{0,7})(\.\d{1,4})?$/) hours!: string;
  @IsOptional() @Matches(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/) workValue?: string;
  @IsOptional() @Matches(/^[A-Z]{3}$/) currencyCode?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class ReviewWorkLogDto {
  @IsEnum(ApprovalStatus) status!: ApprovalStatus;
  @IsOptional() @IsString() @MaxLength(2000) feedback?: string;
}

export class StartTimerDto {
  @IsUUID() taskId!: string;
}
