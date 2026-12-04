import { Module } from '@nestjs/common';
import { TasksController, TimerController } from './tasks.controller';
import { AccessTokenGuard } from '../security/access-token.guard';

@Module({ controllers: [TasksController, TimerController], providers: [AccessTokenGuard] })
export class WorkModule {}
