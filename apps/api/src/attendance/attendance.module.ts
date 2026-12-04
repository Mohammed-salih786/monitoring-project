import { Module } from '@nestjs/common';
import { AttendanceController } from './attendance.controller';
import { ShiftsController } from './shifts.controller';
import { AccessTokenGuard } from '../security/access-token.guard';

@Module({ controllers: [AttendanceController, ShiftsController], providers: [AccessTokenGuard] })
export class AttendanceModule {}
