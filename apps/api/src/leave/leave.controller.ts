import { Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AccessTokenGuard } from '../security/access-token.guard';
import { CurrentUser } from '../security/authenticated-user';
import type { AuthenticatedUser } from '../security/authenticated-user';
import { CreateLeaveDto, ReviewLeaveDto } from './dto';

@ApiTags('leave') @ApiBearerAuth() @UseGuards(AccessTokenGuard) @Controller('leave')
export class LeaveController {
  constructor(private readonly prisma: PrismaService) {}
  @Get() async list(@CurrentUser() actor: AuthenticatedUser, @Query('status') status?: ApprovalStatus) {
    const where: Prisma.LeaveRequestWhereInput = { ...(status ? { status } : {}) };
    if (actor.role === Role.EMPLOYEE) where.userId = actor.id;
    else if (actor.role === Role.MANAGER) where.user = { OR: [{ managerId: actor.id }, { memberships: { some: { leftAt: null, team: { managerId: actor.id, archivedAt: null } } } }] };
    return this.prisma.leaveRequest.findMany({ where, include: { user: { select: { id: true, name: true } } }, orderBy: [{ status: 'asc' }, { startDate: 'asc' }], take: 500 });
  }
  @Post() async create(@Body() dto: CreateLeaveDto, @CurrentUser() actor: AuthenticatedUser) {
    const startDate = this.date(dto.startDate), endDate = this.date(dto.endDate);
    if (endDate < startDate) throw new ConflictException('End date must not precede start date');
    const overlap = await this.prisma.leaveRequest.findFirst({ where: { userId: actor.id, status: ApprovalStatus.PENDING, startDate: { lte: endDate }, endDate: { gte: startDate } } });
    if (overlap) throw new ConflictException('A pending leave request overlaps these dates');
    return this.prisma.leaveRequest.create({ data: { userId: actor.id, type: dto.type, startDate, endDate, reason: dto.reason.trim() } });
  }
  @Post(':id/review') async review(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ReviewLeaveDto, @CurrentUser() actor: AuthenticatedUser) {
    if (actor.role === Role.EMPLOYEE) throw new ForbiddenException('Only a manager or Admin may review leave');
    const request = await this.prisma.leaveRequest.findUnique({ where: { id } }); if (!request) throw new NotFoundException('Leave request not found');
    if (request.status !== ApprovalStatus.PENDING) throw new ConflictException('This request has already been reviewed');
    if (actor.role === Role.MANAGER) { if (request.userId === actor.id) throw new ForbiddenException('Managers cannot review their own leave'); await this.assertTeam(request.userId, actor.id); }
    return this.prisma.leaveRequest.update({ where: { id }, data: { status: dto.status, reviewerId: actor.id, reviewedAt: new Date(), reviewFeedback: dto.feedback?.trim() ?? null } });
  }
  private async assertTeam(userId: string, managerId: string) { const found = await this.prisma.user.findFirst({ where: { id: userId, OR: [{ managerId }, { memberships: { some: { leftAt: null, team: { managerId, archivedAt: null } } } }] }, select: { id: true } }); if (!found) throw new ForbiddenException('Employee is outside your assigned team'); }
  private date(v: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ConflictException('Dates must use YYYY-MM-DD'); const d=new Date(`${v}T00:00:00.000Z`); if (Number.isNaN(d.getTime()) || d.toISOString().slice(0,10)!==v) throw new ConflictException('Invalid date'); return d; }
}
