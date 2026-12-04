import { Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AccessTokenGuard } from '../security/access-token.guard';
import { CurrentUser } from '../security/authenticated-user';
import type { AuthenticatedUser } from '../security/authenticated-user';
import { AssignShiftDto, CreateShiftDto } from './shifts.dto';

@ApiTags('shifts') @ApiBearerAuth() @UseGuards(AccessTokenGuard)
@Controller('shifts')
export class ShiftsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get() @ApiOperation({ summary: 'Read shift schedules' })
  async list(@CurrentUser() actor: AuthenticatedUser) {
    if (actor.role === Role.ADMIN) return this.prisma.shiftSchedule.findMany({ where: { archivedAt: null }, orderBy: { name: 'asc' } });
    if (actor.role === Role.EMPLOYEE) return this.prisma.userShift.findMany({ where: { userId: actor.id, effectiveTo: null }, include: { shift: true } });
    const teams = await this.prisma.team.findMany({ where: { managerId: actor.id, archivedAt: null }, select: { id: true } });
    return this.prisma.userShift.findMany({ where: { OR: [{ userId: actor.id }, { user: { memberships: { some: { teamId: { in: teams.map(t=>t.id) }, leftAt: null } } }] }, include: { shift: true, user: { select: { id: true, name: true } } }, orderBy: { effectiveFrom: 'desc' } });
  }

  @Post() @ApiOperation({ summary: 'Create a configurable shift schedule (Admin only)' })
  async create(@Body() dto: CreateShiftDto, @CurrentUser() actor: AuthenticatedUser) {
    this.requireAdmin(actor);
    return this.prisma.shiftSchedule.create({ data: { name: dto.name.trim(), timezone: dto.timezone, startLocalTime: dto.startLocalTime, endLocalTime: dto.endLocalTime, lateGraceMinutes: dto.lateGraceMinutes, earlyGraceMinutes: dto.earlyGraceMinutes } });
  }

  @Patch(':id') @ApiOperation({ summary: 'Update a shift schedule (Admin only)' })
  async update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: CreateShiftDto, @CurrentUser() actor: AuthenticatedUser) {
    this.requireAdmin(actor);
    const result = await this.prisma.shiftSchedule.updateMany({ where: { id, archivedAt: null }, data: { name: dto.name.trim(), timezone: dto.timezone, startLocalTime: dto.startLocalTime, endLocalTime: dto.endLocalTime, lateGraceMinutes: dto.lateGraceMinutes, earlyGraceMinutes: dto.earlyGraceMinutes } });
    if (!result.count) throw new NotFoundException('Shift not found');
    return this.prisma.shiftSchedule.findUnique({ where: { id } });
  }

  @Post('assign') @ApiOperation({ summary: 'Assign a shift to an employee from an effective date (Admin only)' })
  async assign(@Body() dto: AssignShiftDto, @CurrentUser() actor: AuthenticatedUser) {
    this.requireAdmin(actor);
    const from = this.dateOnly(dto.effectiveFrom); const to = dto.effectiveTo ? this.dateOnly(dto.effectiveTo) : null;
    if (to && to < from) throw new ConflictException('Effective end date must not precede its start date');
    const [employee, shift] = await Promise.all([this.prisma.user.findFirst({ where: { id: dto.userId, active: true }, select: { id: true } }), this.prisma.shiftSchedule.findFirst({ where: { id: dto.shiftId, archivedAt: null }, select: { id: true } })]);
    if (!employee) throw new NotFoundException('Employee not found');
    if (!shift) throw new NotFoundException('Shift not found');
    return this.prisma.userShift.create({ data: { userId: dto.userId, shiftId: dto.shiftId, effectiveFrom: from, effectiveTo: to } });
  }

  private requireAdmin(actor: AuthenticatedUser) { if (actor.role !== Role.ADMIN) throw new ForbiddenException('Only an Admin may change shift settings'); }
  private dateOnly(value: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ConflictException('Dates must use YYYY-MM-DD'); const date=new Date(`${value}T00:00:00.000Z`); if(Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==value) throw new ConflictException('Invalid calendar date'); return date; }
}
