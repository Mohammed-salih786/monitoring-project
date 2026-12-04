import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { randomBytes, createHash } from 'node:crypto';
import { Role } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AccessTokenGuard } from '../security/access-token.guard';
import { CurrentUser } from '../security/authenticated-user';
import type { AuthenticatedUser } from '../security/authenticated-user';
import { Roles } from '../security/roles.decorator';
import { CreateInvitationDto } from './dto';
import { EmailService } from '../notifications/email.service';

@ApiTags('directory') @ApiBearerAuth() @UseGuards(AccessTokenGuard) @Roles(Role.ADMIN)
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService) {}

  @Get() @ApiOperation({ summary: 'List invitations (Admin only)' })
  list() { return this.prisma.invitation.findMany({ where: { acceptedAt: null, expiresAt: { gt: new Date() } }, select: { id: true, email: true, role: true, expiresAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } }); }

  @Post() @ApiOperation({ summary: 'Invite a manager or employee by email' })
  async create(@Body() dto: CreateInvitationDto, @CurrentUser() actor: AuthenticatedUser) {
    if (dto.role === Role.ADMIN) throw new ConflictException('Additional Admins must be invited by an existing Admin through the controlled provisioning process.');
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ConflictException('An account already exists for this email');
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 7 * 86400_000);
    const invitation = await this.prisma.invitation.create({ data: { email, role: dto.role, invitedById: actor.id, tokenHash, expiresAt } });
    try { await this.email.sendInvitation(email, rawToken); }
    catch (error) {
      await this.prisma.invitation.update({ where: { id: invitation.id }, data: { expiresAt: new Date() } });
      throw error;
    }
    return { email, role: dto.role, expiresAt };
  }

  @Post(':id/revoke') @ApiOperation({ summary: 'Revoke an unused invitation (Admin only)' })
  async revoke(@Param('id', new ParseUUIDPipe()) id: string) {
    const result = await this.prisma.invitation.updateMany({ where: { id, acceptedAt: null, expiresAt: { gt: new Date() } }, data: { expiresAt: new Date() } });
    if (!result.count) throw new NotFoundException('Invitation not found');
    return { id, revoked: true };
  }
}
