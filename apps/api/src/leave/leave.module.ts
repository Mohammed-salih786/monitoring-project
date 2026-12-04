import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../security/access-token.guard';
import { LeaveController } from './leave.controller';
@Module({ controllers: [LeaveController], providers: [AccessTokenGuard] }) export class LeaveModule {}
