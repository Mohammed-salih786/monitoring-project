import { Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AttendanceEventType, AttendanceMode, Prisma, Role } from '@prisma/client';
import { DateTime } from 'luxon';
import { PrismaService } from '../database/prisma.service';
import { AccessTokenGuard } from '../security/access-token.guard';
import { CurrentUser } from '../security/authenticated-user';
import type { AuthenticatedUser } from '../security/authenticated-user';
import { AttendanceOverrideDto, CheckInDto, VerifyAttendanceDto } from './dto';

const jsonValue = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

@ApiTags('attendance') @ApiBearerAuth() @UseGuards(AccessTokenGuard)
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly prisma: PrismaService) {}

  @Get() @ApiOperation({ summary: 'List attendance events in the caller’s permitted scope' })
  async list(@CurrentUser() actor: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string, @Query('employeeId') employeeId?: string) {
    const profile = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { timezone: true } });
    const where: Prisma.AttendanceEventWhereInput = {};
    if (actor.role === Role.EMPLOYEE) where.userId = actor.id;
    else if (employeeId) { await this.assertEmployeeAccess(employeeId, actor); where.userId = employeeId; }
    else if (actor.role === Role.MANAGER) where.user = { OR: [{ id: actor.id }, { managerId: actor.id }, { memberships: { some: { leftAt: null, team: { managerId: actor.id, archivedAt: null } } } }] };
    const range: { gte?: Date; lte?: Date } = {};
    if (from) range.gte = this.localDate(from, profile.timezone, false);
    if (to) range.lte = this.localDate(to, profile.timezone, true);
    if (from || to) where.occurredAt = range;
    return this.prisma.attendanceEvent.findMany({ where, orderBy: { occurredAt: 'desc' }, take: 500, include: { user: { select: { id: true, name: true } } } });
  }

  @Post('check-in') @ApiOperation({ summary: 'Record a server-timestamped check-in' })
  async checkIn(@Body() dto: CheckInDto, @CurrentUser() actor: AuthenticatedUser) {
    if ([AttendanceMode.LEAVE, AttendanceMode.ABSENT].includes(dto.mode)) throw new ConflictException('Leave and Absent are Admin attendance overrides');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { timezone: true } });
    const now = new Date(); const { dateKey } = this.dayBounds(now, user.timezone);
    return this.withUserLock(actor.id, async (tx) => {
      const prior = await tx.attendanceEvent.findFirst({ where: { userId: actor.id, occurredAt: { gte: new Date(now.getTime() - 36 * 60 * 60_000) }, eventType: { in: [AttendanceEventType.CHECK_IN, AttendanceEventType.CHECK_OUT] } }, orderBy: { occurredAt: 'desc' } });
      if (prior?.eventType === AttendanceEventType.CHECK_IN) throw new ConflictException('You are already checked in');
      if (prior?.eventType === AttendanceEventType.CHECK_OUT && this.dayBounds(prior.occurredAt, user.timezone).dateKey === dateKey) throw new ConflictException('A check-in is already recorded for today');
      const late = await this.isLate(actor.id, now, dateKey, user.timezone);
      return this.write(tx, { userId: actor.id, createdById: actor.id, eventType: AttendanceEventType.CHECK_IN, mode: dto.mode, occurredAt: now, source: 'SELF', note: dto.note?.trim() ?? null, late });
    });
  }

  @Post('check-out') @ApiOperation({ summary: 'Record a server-timestamped check-out' })
  async checkOut(@CurrentUser() actor: AuthenticatedUser) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { timezone: true } });
    const now = new Date(); const { dateKey } = this.dayBounds(now, user.timezone);
    return this.withUserLock(actor.id, async (tx) => {
      const latest = await tx.attendanceEvent.findFirst({ where: { userId: actor.id, occurredAt: { gte: new Date(now.getTime() - 36 * 60 * 60_000) }, eventType: { in: [AttendanceEventType.CHECK_IN, AttendanceEventType.CHECK_OUT, AttendanceEventType.MODE_CHANGE] } }, orderBy: { occurredAt: 'desc' } });
      if (!latest || ![AttendanceEventType.CHECK_IN, AttendanceEventType.MODE_CHANGE].includes(latest.eventType)) throw new ConflictException('Check in before checking out');
      const earlyDeparture = await this.isEarly(actor.id, now, dateKey, user.timezone);
      return this.write(tx, { userId: actor.id, createdById: actor.id, eventType: AttendanceEventType.CHECK_OUT, mode: latest.mode, occurredAt: now, source: 'SELF', note: null, earlyDeparture });
    });
  }

  @Post('mode') @ApiOperation({ summary: 'Record a mode change during the current attendance session' })
  async changeMode(@Body() dto: CheckInDto, @CurrentUser() actor: AuthenticatedUser) {
    if ([AttendanceMode.LEAVE, AttendanceMode.ABSENT].includes(dto.mode)) throw new ConflictException('Leave and Absent are Admin attendance overrides');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { timezone: true } });
    const now = new Date();
    return this.withUserLock(actor.id, async (tx) => {
      const latest = await tx.attendanceEvent.findFirst({ where: { userId: actor.id, occurredAt: { gte: new Date(now.getTime() - 36 * 60 * 60_000) }, eventType: { in: [AttendanceEventType.CHECK_IN, AttendanceEventType.CHECK_OUT, AttendanceEventType.MODE_CHANGE] } }, orderBy: { occurredAt: 'desc' } });
      if (!latest || ![AttendanceEventType.CHECK_IN, AttendanceEventType.MODE_CHANGE].includes(latest.eventType)) throw new ConflictException('Check in before changing attendance mode');
      return this.write(tx, { userId: actor.id, createdById: actor.id, eventType: AttendanceEventType.MODE_CHANGE, mode: dto.mode, occurredAt: now, source: 'SELF', note: dto.note?.trim() ?? null });
    });
  }

  @Post('override') @ApiOperation({ summary: 'Add an Admin attendance override while preserving the event history' })
  async override(@Body() dto: AttendanceOverrideDto, @CurrentUser() actor: AuthenticatedUser) {
    if (actor.role !== Role.ADMIN) throw new ForbiddenException('Only an Admin can override attendance');
    const target = await this.prisma.user.findUnique({ where: { id: dto.userId }, select: { id: true, timezone: true } });
    if (!target) throw new NotFoundException('Employee not found');
    const occurredAt = new Date(dto.occurredAt);
    if (Number.isNaN(occurredAt.getTime())) throw new ConflictException('Invalid attendance timestamp');
    const dateKey = DateTime.fromJSDate(occurredAt, { zone: target.timezone }).toISODate()!;
    const { late, earlyDeparture } = await this.shiftFlags(target.id, occurredAt, dateKey, target.timezone);
    return this.record({ userId: target.id, createdById: actor.id, eventType: AttendanceEventType.OVERRIDE, mode: dto.mode, occurredAt, source: 'ADMIN', note: dto.reason.trim(), late, earlyDeparture });
  }

  @Post(':id/verify') @ApiOperation({ summary: 'Record a manager verification of an attendance event' })
  async verify(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: VerifyAttendanceDto, @CurrentUser() actor: AuthenticatedUser) {
    if (actor.role === Role.EMPLOYEE) throw new ForbiddenException('Only a manager or Admin may verify attendance');
    const event = await this.prisma.attendanceEvent.findUnique({ where: { id } });
    if (!event) throw new NotFoundException('Attendance event not found');
    if (actor.role === Role.MANAGER) {
      if (event.userId === actor.id) throw new ForbiddenException('Managers cannot verify their own attendance');
      await this.assertEmployeeAccess(event.userId, actor);
    }
    if (await this.prisma.attendanceEvent.findUnique({ where: { verifiedEventId: event.id }, select: { id: true } })) throw new ConflictException('This event has already been verified');
    return this.record({ userId: event.userId, createdById: actor.id, eventType: AttendanceEventType.VERIFY, mode: event.mode, occurredAt: new Date(), source: actor.role, note: dto.note?.trim() ?? null, verifiedEventId: event.id });
  }

  private async record(data: { userId: string; createdById: string; eventType: AttendanceEventType; mode: AttendanceMode | null; occurredAt: Date; source: string; note: string | null; late?: boolean; earlyDeparture?: boolean; verifiedEventId?: string }) {
    return this.prisma.$transaction((tx) => this.write(tx, data));
  }

  private async withUserLock<T>(userId: string, operation: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
      return operation(tx);
    });
  }

  private async write(tx: Prisma.TransactionClient, data: { userId: string; createdById: string; eventType: AttendanceEventType; mode: AttendanceMode | null; occurredAt: Date; source: string; note: string | null; late?: boolean; earlyDeparture?: boolean; verifiedEventId?: string }) {
    const event = await tx.attendanceEvent.create({ data });
    await tx.auditLog.create({ data: { actorId: data.createdById, entityType: 'AttendanceEvent', entityId: event.id, action: data.eventType, oldValue: Prisma.JsonNull, newValue: jsonValue(event) } });
    return event;
  }

  private dayBounds(now: Date, zone: string) {
    const day = DateTime.fromJSDate(now, { zone });
    return { start: day.startOf('day').toUTC().toJSDate(), end: day.endOf('day').toUTC().toJSDate(), dateKey: day.toISODate()! };
  }

  private localDate(value: string, zone: string, end: boolean) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ConflictException('Dates must use YYYY-MM-DD');
    const date = DateTime.fromISO(value, { zone });
    if (!date.isValid || date.toISODate() !== value) throw new ConflictException('Invalid calendar date');
    return (end ? date.endOf('day') : date.startOf('day')).toUTC().toJSDate();
  }

  private async isLate(userId: string, now: Date, dateKey: string, zone: string) { return (await this.shiftFlags(userId, now, dateKey, zone)).late; }
  private async isEarly(userId: string, now: Date, dateKey: string, zone: string) { return (await this.shiftFlags(userId, now, dateKey, zone)).earlyDeparture; }

  private async shiftFlags(userId: string, now: Date, dateKey: string, zone: string) {
    const date = new Date(`${dateKey}T00:00:00.000Z`);
    const assignment = await this.prisma.userShift.findFirst({ where: { userId, effectiveFrom: { lte: date }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: date } }] }, include: { shift: true }, orderBy: { effectiveFrom: 'desc' } });
    if (!assignment) return { late: false, earlyDeparture: false };
    const shiftZone = assignment.shift.timezone || zone;
    const start = DateTime.fromISO(`${dateKey}T${assignment.shift.startLocalTime}`, { zone: shiftZone });
    let end = DateTime.fromISO(`${dateKey}T${assignment.shift.endLocalTime}`, { zone: shiftZone });
    if (end.toMillis() <= start.toMillis()) end = end.plus({ days: 1 });
    const nowValue = now.getTime();
    return { late: nowValue > start.plus({ minutes: assignment.shift.lateGraceMinutes }).toMillis(), earlyDeparture: nowValue < end.minus({ minutes: assignment.shift.earlyGraceMinutes }).toMillis() };
  }

  private async assertEmployeeAccess(employeeId: string, actor: AuthenticatedUser) {
    if (actor.role === Role.ADMIN) return;
    if (actor.role === Role.EMPLOYEE) { if (actor.id !== employeeId) throw new ForbiddenException('Access denied'); return; }
    const employee = await this.prisma.user.findFirst({ where: { id: employeeId, active: true, OR: [{ managerId: actor.id }, { memberships: { some: { leftAt: null, team: { managerId: actor.id, archivedAt: null } } } }] }, select: { id: true } });
    if (!employee) throw new ForbiddenException('This employee is outside your assigned team');
  }
}
