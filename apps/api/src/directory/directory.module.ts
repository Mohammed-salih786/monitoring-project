import { Module } from '@nestjs/common';
import { DirectoryController } from './directory.controller';
import { InvitationsController } from './invitations.controller';
import { AccessTokenGuard } from '../security/access-token.guard';

@Module({ controllers: [DirectoryController, InvitationsController], providers: [AccessTokenGuard] })
export class DirectoryModule {}
