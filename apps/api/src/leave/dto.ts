import { IsDateString, IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { LeaveType } from '@prisma/client';
export class CreateLeaveDto { @IsEnum(LeaveType) type!: LeaveType; @IsDateString() startDate!: string; @IsDateString() endDate!: string; @IsString() @MaxLength(2000) reason!: string; }
export class ReviewLeaveDto { @IsIn(['APPROVED','REJECTED']) status!: 'APPROVED'|'REJECTED'; @IsOptional() @IsString() @MaxLength(1000) feedback?: string; }
