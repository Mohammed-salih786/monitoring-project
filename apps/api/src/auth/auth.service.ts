import { Injectable, UnauthorizedException, ConflictException } from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../security/redis.service';
import { EmailService } from '../notifications/email.service';
import type { User } from '@prisma/client';
import { Role } from '@prisma/client';
import type { LoginDto, AcceptInvitationDto } from './dto';

const hashToken = (v: string) => createHash('sha256').update(v).digest('hex');
const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

@Injectable()
export class AuthService {
  private readonly google = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService, private readonly email: EmailService) {}

  async profile(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, name: true, email: true, role: true, timezone: true, workValueEnabled: true, currencyCode: true } });
    return { user };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.trim().toLowerCase() } });
    if (!user || !user.active || !user.passwordHash || !(await argon2.verify(user.passwordHash, dto.password))) throw new UnauthorizedException('Invalid email or password');
    return this.issue(user);
  }

  async acceptInvitation(dto: AcceptInvitationDto) {
    const tokenHash = hashToken(dto.token);
    const invitation = await this.prisma.invitation.findUnique({ where: { tokenHash } });
    if (!invitation || invitation.acceptedAt || invitation.expiresAt <= new Date()) throw new UnauthorizedException('Invitation is invalid or expired');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const current = await tx.invitation.findUnique({ where: { id: invitation.id } });
        if (!current || current.acceptedAt || current.expiresAt <= new Date()) throw new UnauthorizedException('Invitation is invalid or expired');
        const created = await tx.user.create({ data: { name: dto.name.trim(), email: current.email.toLowerCase(), role: current.role, passwordHash } });
        await tx.invitation.update({ where: { id: current.id }, data: { acceptedAt: new Date() } });
        return created;
      });
      return this.issue(user);
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new ConflictException('This invitation could not be accepted');
    }
  }

  async googleLogin(idToken: string) {
    const audience = process.env.GOOGLE_CLIENT_ID;
    if (!audience) throw new UnauthorizedException('Google sign-in is unavailable');
    let payload: TokenPayload | undefined;
    try { payload = (await this.google.verifyIdToken({ idToken, audience })).getPayload(); }
    catch { throw new UnauthorizedException('Google sign-in could not be verified'); }
    if (!payload?.email || !payload.email_verified || !payload.sub) throw new UnauthorizedException('Google account email is not verified');
    const email = payload.email.trim().toLowerCase();
    let user = await this.prisma.user.findUnique({ where: { email } });
    if (user && !user.active) throw new UnauthorizedException('Account is unavailable');
    if (!user) {
      const invitation = await this.prisma.invitation.findFirst({ where: { email, acceptedAt: null, expiresAt: { gt: new Date() } } });
      if (!invitation) throw new UnauthorizedException('This email has not been invited');
      user = await this.prisma.$transaction(async (tx) => {
        const current = await tx.invitation.findUnique({ where: { id: invitation.id } });
        if (!current || current.acceptedAt || current.expiresAt <= new Date()) throw new UnauthorizedException('Invitation is invalid or expired');
        const created = await tx.user.create({ data: { name: payload.name?.trim() || email, email, role: current.role, googleSubject: payload.sub } });
        await tx.invitation.update({ where: { id: current.id }, data: { acceptedAt: new Date() } });
        return created;
      });
    } else if (user.googleSubject && user.googleSubject !== payload.sub) {
      throw new UnauthorizedException('This Google account is not linked to this user');
    } else if (!user.googleSubject) {
      user = await this.prisma.user.update({ where: { id: user.id }, data: { googleSubject: payload.sub } });
    }
    return this.issue(user);
  }

  async requestPasswordReset(emailValue: string) {
    const message = { success: true, message: 'If an account can be recovered with that email, instructions will be sent.' };
    const user = await this.prisma.user.findUnique({ where: { email: emailValue.trim().toLowerCase() }, select: { id: true, email: true, active: true } });
    if (!user?.active) return message;
    const rawToken = randomBytes(32).toString('base64url');
    await this.prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(rawToken), expiresAt: new Date(Date.now() + 30 * 60_000) } });
    try { await this.email.sendPasswordReset(user.email, rawToken); }
    catch { /* Keep the response neutral so account existence is not disclosed. */ }
    return message;
  }

  async resetPassword(token: string, password: string) {
    const tokenHash = hashToken(token);
    const entry = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!entry || entry.usedAt || entry.expiresAt <= new Date()) throw new UnauthorizedException('Reset token is invalid or expired');
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({ where: { id: entry.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw new UnauthorizedException('Reset token is invalid or expired');
      await tx.user.update({ where: { id: entry.userId }, data: { passwordHash } });
      await tx.refreshSession.updateMany({ where: { userId: entry.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    return { success: true };
  }

  async refresh(token: string) {
    const oldHash = hashToken(token);
    const session = await this.prisma.refreshSession.findUnique({ where: { tokenHash: oldHash }, include: { user: true } });
    if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.active) throw new UnauthorizedException('Refresh token is invalid or expired');
    const replacement = randomBytes(48).toString('base64url');
    if (!await this.redis.client.exists(`idle:${session.id}`)) throw new UnauthorizedException('Session expired due to inactivity');
    const nextSession = await this.prisma.$transaction(async (tx) => {
      const result = await tx.refreshSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
      if (result.count !== 1) throw new UnauthorizedException('Refresh token has already been used');
      return tx.refreshSession.create({ data: { userId: session.userId, tokenHash: hashToken(replacement), expiresAt: new Date(Date.now() + 30 * 86400_000) } });
    });
    await this.redis.client.del(`idle:${session.id}`);
    await this.setIdle(nextSession.id);
    return { ...this.createAccess(session.user, nextSession.id), refreshToken: replacement };
  }

  async logout(tokenId: string, sessionId: string, refreshToken?: string) {
    await this.redis.client.set(`revoked:${tokenId}`, '1', 'EX', 15 * 60);
    await this.redis.client.del(`idle:${sessionId}`);
    if (refreshToken) await this.prisma.refreshSession.updateMany({ where: { tokenHash: hashToken(refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
    return { success: true };
  }

  private async issue(user: User) {
    const refreshToken = randomBytes(48).toString('base64url');
    const session = await this.prisma.refreshSession.create({ data: { userId: user.id, tokenHash: hashToken(refreshToken), expiresAt: new Date(Date.now() + 30 * 86400_000) } });
    await this.setIdle(session.id);
    return { ...this.createAccess(user, session.id), refreshToken };
  }

  private async setIdle(sessionId: string) {
    const idleMinutes = Math.min(480, Math.max(5, Number(process.env.IDLE_TIMEOUT_MINUTES ?? 30) || 30));
    await this.redis.client.set(`idle:${sessionId}`, '1', 'EX', idleMinutes * 60);
  }

  private createAccess(user: User, sessionId: string) {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
    const tokenId = randomUUID();
    const expiresAt = Math.floor(Date.now() / 1000) + 15 * 60;
    const header = encode({ alg: 'HS256', typ: 'JWT' });
    const payload = encode({ sub: user.id, sid: sessionId, jti: tokenId, exp: expiresAt });
    const unsigned = `${header}.${payload}`;
    const signature = createHmac('sha256', secret).update(unsigned).digest('base64url');
    return { accessToken: `${unsigned}.${signature}`, tokenType: 'Bearer', expiresIn: 900, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
  }
}
