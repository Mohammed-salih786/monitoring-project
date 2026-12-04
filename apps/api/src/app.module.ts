import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { DatabaseModule } from './database/database.module';
import { SecurityModule } from './security/security.module';
import { AuthModule } from './auth/auth.module';
import { DirectoryModule } from './directory/directory.module';
import { NotificationsModule } from './notifications/notifications.module';
import { WorkModule } from './work/work.module';
import { AttendanceModule } from './attendance/attendance.module';
import { LeaveModule } from './leave/leave.module';

@Module({ imports: [DatabaseModule, SecurityModule, NotificationsModule, AuthModule, DirectoryModule, WorkModule, AttendanceModule, LeaveModule], controllers: [HealthController] })
export class AppModule {}
