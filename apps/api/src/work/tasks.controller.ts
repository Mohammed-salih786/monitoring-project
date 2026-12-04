import { Body, ConflictException, Controller, Get, ForbiddenException, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApprovalStatus, Prisma, Priority, Role, TaskStatus } from '@prisma/client';
import sanitizeHtml from 'sanitize-html';
import { PrismaService } from '../database/prisma.service';
import { AccessTokenGuard } from '../security/access-token.guard';
import { CurrentUser } from '../security/authenticated-user';
import type { AuthenticatedUser } from '../security/authenticated-user';
import { CreateTaskDto, ChangeTaskStatusDto, CarryForwardDto, CreateWorkLogDto, ReviewWorkLogDto, StartTimerDto } from './dto';

const cleanHtml = (html: string) => sanitizeHtml(html, { allowedTags: ['p','br','b','strong','i','em','ul','ol','li','a','blockquote'], allowedAttributes: { a: ['href','rel','target'] }, allowedSchemes: ['https'], transformTags: { a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer', target: '_blank' }, true) } });
const jsonValue = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

@ApiTags('tasks') @ApiBearerAuth() @UseGuards(AccessTokenGuard)
@Controller('tasks')
export class TasksController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('work-logs')
  listWorkLogs(@CurrentUser() actor: AuthenticatedUser, @Query('status') status?: ApprovalStatus) {
    const where: Prisma.WorkLogWhereInput = {};
    if (actor.role === Role.EMPLOYEE) where.userId = actor.id;
    if (actor.role === Role.MANAGER) where.task = { assignee: { OR: [{ id: actor.id }, { managerId: actor.id }, { memberships: { some: { leftAt: null, team: { managerId: actor.id, archivedAt: null } } } }] } };
    if (status) {
      if (!Object.values(ApprovalStatus).includes(status)) throw new ConflictException('Invalid work log status');
      where.approvalStatus = status;
    }
    return this.prisma.workLog.findMany({ where, orderBy: { loggedAt: 'desc' }, take: 100, include: { task: { select: { id: true, title: true, executionDate: true, assignee: { select: { id: true, name: true } } } } } });
  }

  @Get() @ApiOperation({ summary: 'List tasks in the caller’s permitted scope' })
  list(@CurrentUser() actor: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string, @Query('status') status?: TaskStatus) {
    const where: Prisma.TaskWhereInput = {};
    if (actor.role === Role.EMPLOYEE) where.assigneeId = actor.id;
    if (from || to) where.executionDate = { ...(from ? { gte: this.dateOnly(from) } : {}), ...(to ? { lte: this.dateOnly(to) } : {}) };
    if (status) {
      if (!Object.values(TaskStatus).includes(status)) throw new ConflictException('Invalid task status');
      where.status = status;
    }
    if (actor.role === Role.MANAGER) where.assignee = { OR: [{ id: actor.id }, { managerId: actor.id }, { memberships: { some: { leftAt: null, team: { managerId: actor.id, archivedAt: null } } } }] };
    return this.prisma.task.findMany({ where: { ...where, archivedAt: null }, orderBy: [{ executionDate: 'desc' }, { createdAt: 'desc' }], take: 100, include: { assignee: { select: { id: true, name: true } }, projectTag: { select: { id: true, name: true, type: true } }, proofs: true, logs: { orderBy: { loggedAt: 'desc' }, take: 5 } } });
  }

  @Get(':id') @ApiOperation({ summary: 'Read a task inside the caller’s permitted scope' })
  async get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() actor: AuthenticatedUser) {
    await this.assertTaskAccess(id, actor);
    return this.prisma.task.findUnique({ where: { id }, include: { assignee: { select: { id: true, name: true } }, projectTag: true, proofs: true, logs: { orderBy: { loggedAt: 'desc' } } } });
  }

  @Post() @ApiOperation({ summary: 'Create a task assigned within the caller’s scope' })
  async create(@Body() dto: CreateTaskDto, @CurrentUser() actor: AuthenticatedUser) {
    if (actor.role === Role.EMPLOYEE && dto.assigneeId !== actor.id) throw new ForbiddenException('Employees can only create their own tasks');
    await this.assertEmployeeAccess(dto.assigneeId, actor);
    if (dto.projectTagId && !await this.prisma.projectTag.findFirst({ where: { id: dto.projectTagId, archivedAt: null } })) throw new NotFoundException('Project or client tag not found');
    const created = await this.prisma.$transaction(async (tx) => {
      const task = await tx.task.create({ data: { title: dto.title.trim(), descriptionHtml: dto.descriptionHtml ? cleanHtml(dto.descriptionHtml) : null, priority: dto.priority ?? Priority.MEDIUM, executionDate: this.dateOnly(dto.executionDate), assigneeId: dto.assigneeId, creatorId: actor.id, projectTagId: dto.projectTagId ?? null, ...(dto.proofUrl ? { proofs: { create: { url: dto.proofUrl } } } : {}) } });
      await tx.auditLog.create({ data: { actorId: actor.id, entityType: 'Task', entityId: task.id, action: 'CREATE', oldValue: Prisma.JsonNull, newValue: jsonValue(task) } });
      return task;
    });
    return created;
  }

  @Patch(':id/status') @ApiOperation({ summary: 'Change task status; managers may leave feedback' })
  async changeStatus(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ChangeTaskStatusDto, @CurrentUser() actor: AuthenticatedUser) {
    const current = await this.assertTaskAccess(id, actor);
    if (dto.feedback && actor.role === Role.EMPLOYEE) throw new ForbiddenException('Only a manager or Admin may leave task feedback');
    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.task.updateMany({ where: { id, status: current.status, managerFeedback: current.managerFeedback }, data: { status: dto.status, ...(dto.feedback !== undefined ? { managerFeedback: dto.feedback } : {}) } });
      if (!claimed.count) throw new ConflictException('Task changed. Refresh and try again.');
      const task = await tx.task.findUniqueOrThrow({ where: { id } });
      await tx.auditLog.create({ data: { actorId: actor.id, entityType: 'Task', entityId: id, action: 'STATUS_CHANGE', oldValue: jsonValue({ status: current.status, managerFeedback: current.managerFeedback }), newValue: jsonValue({ status: task.status, managerFeedback: task.managerFeedback }) } });
      return task;
    });
    return updated;
  }

  @Post(':id/carry-forward') @ApiOperation({ summary: 'Carry an incomplete task to a new date without copying its logs or value' })
  async carryForward(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: CarryForwardDto, @CurrentUser() actor: AuthenticatedUser) {
    const prior = await this.assertTaskAccess(id, actor);
    if (prior.status === TaskStatus.COMPLETED) throw new ConflictException('Completed tasks cannot be carried forward');
    const task = await this.prisma.$transaction(async (tx) => {
      const copy = await tx.task.create({ data: { title: prior.title, descriptionHtml: prior.descriptionHtml, priority: prior.priority, status: TaskStatus.TODO, executionDate: this.dateOnly(dto.executionDate), assigneeId: prior.assigneeId, creatorId: actor.id, projectTagId: prior.projectTagId, carriedFromId: prior.id } });
      await tx.auditLog.create({ data: { actorId: actor.id, entityType: 'Task', entityId: copy.id, action: 'CARRY_FORWARD', oldValue: Prisma.JsonNull, newValue: jsonValue(copy) } });
      return copy;
    });
    return task;
  }

  @Post(':id/logs') @ApiOperation({ summary: 'Record manually entered decimal hours and optional explicit work value' })
  async createLog(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: CreateWorkLogDto, @CurrentUser() actor: AuthenticatedUser) {
    await this.assertTaskAccess(id, actor);
    const task = await this.prisma.task.findUniqueOrThrow({ where: { id }, select: { assigneeId: true } });
    if (actor.id !== task.assigneeId) throw new ForbiddenException('Only the assigned employee can log hours on this task');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { workValueEnabled: true, currencyCode: true } });
    if (dto.workValue !== undefined && !user.workValueEnabled && actor.role !== Role.ADMIN) throw new ForbiddenException('Work value entry is disabled for this account');
    const hours = new Prisma.Decimal(dto.hours);
    if (hours.lte(0)) throw new ConflictException('Hours must be greater than zero');
    const workValue = dto.workValue === undefined ? null : new Prisma.Decimal(dto.workValue);
    const log = await this.prisma.$transaction(async (tx) => {
      const created = await tx.workLog.create({ data: { taskId: id, userId: actor.id, hours, workValue, currencyCode: workValue ? (dto.currencyCode ?? user.currencyCode) : null, note: dto.note?.trim() ?? null, approvalStatus: actor.role === Role.ADMIN ? ApprovalStatus.APPROVED : ApprovalStatus.PENDING, ...(actor.role === Role.ADMIN ? { reviewedById: actor.id, reviewedAt: new Date() } : {}) } });
      await tx.auditLog.create({ data: { actorId: actor.id, entityType: 'WorkLog', entityId: created.id, action: 'CREATE', oldValue: Prisma.JsonNull, newValue: jsonValue(created) } });
      return created;
    });
    return log;
  }

  @Post('work-logs/:id/review') @ApiOperation({ summary: 'Approve or reject a work log within the manager’s team' })
  async reviewLog(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ReviewWorkLogDto, @CurrentUser() actor: AuthenticatedUser) {
    if (actor.role === Role.EMPLOYEE) throw new ForbiddenException('Only a manager or Admin may review work logs');
    if (dto.status === ApprovalStatus.PENDING) throw new ConflictException('A review must approve or reject the work log');
    const log = await this.prisma.workLog.findUnique({
      where: { id },
      include: { task: { include: { assignee: { select: { id: true, managerId: true, memberships: { where: { leftAt: null }, select: { teamId: true } } } } } } },
    });
    if (!log) throw new NotFoundException('Work log not found');
    if (actor.role === Role.MANAGER) {
      if (actor.id === log.userId) throw new ForbiddenException('Managers cannot review their own work logs');
      await this.assertEmployeeAccess(log.task.assigneeId, actor);
    }
    if (log.approvalStatus !== ApprovalStatus.PENDING) throw new ConflictException('This work log has already been reviewed');
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.workLog.update({ where: { id }, data: { approvalStatus: dto.status, reviewedById: actor.id, reviewedAt: new Date(), reviewFeedback: dto.feedback?.trim() ?? null } });
      await tx.auditLog.create({ data: { actorId: actor.id, entityType: 'WorkLog', entityId: id, action: 'REVIEW', oldValue: jsonValue({ approvalStatus: log.approvalStatus, reviewFeedback: log.reviewFeedback }), newValue: jsonValue({ approvalStatus: result.approvalStatus, reviewFeedback: result.reviewFeedback, reviewedById: actor.id, reviewedAt: result.reviewedAt }) } });
      return result;
    });
    return updated;
  }

  private dateOnly(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ConflictException('Dates must use YYYY-MM-DD');
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new ConflictException('Invalid calendar date');
    return parsed;
  }

  private async assertTaskAccess(id: string, actor: AuthenticatedUser) {
    const task = await this.prisma.task.findFirst({ where: { id, archivedAt: null }, include: { assignee: { select: { id: true } } } });
    if (!task) throw new NotFoundException('Task not found');
    await this.assertEmployeeAccess(task.assigneeId, actor);
    return task;
  }

  private async assertEmployeeAccess(employeeId: string, actor: AuthenticatedUser) {
    const employee = await this.prisma.user.findFirst({ where: { id: employeeId, active: true }, select: { id: true, managerId: true } });
    if (!employee) throw new NotFoundException('Employee not found');
    if (actor.role === Role.ADMIN || actor.id === employeeId) return;
    if (actor.role === Role.EMPLOYEE) throw new ForbiddenException('Access denied');
    const assigned = employee.managerId === actor.id || !!(await this.prisma.teamMembership.findFirst({ where: { userId: employeeId, leftAt: null, team: { managerId: actor.id, archivedAt: null } }, select: { teamId: true } }));
    if (!assigned) throw new ForbiddenException('This employee is outside your assigned team');
  }
}

@ApiTags('timer') @ApiBearerAuth() @UseGuards(AccessTokenGuard)
@Controller('timer')
export class TimerController {
  constructor(private readonly prisma: PrismaService) {}

  @Get() async current(@CurrentUser() actor: AuthenticatedUser) {
    const timer = await this.prisma.timerSession.findFirst({ where: { userId: actor.id, stoppedAt: null }, include: { task: { select: { id: true, title: true } } } });
    return this.serialize(timer);
  }

  @Post('start') @ApiOperation({ summary: 'Start or resume the caller’s server-timestamped timer' })
  async start(@Body() dto: StartTimerDto, @CurrentUser() actor: AuthenticatedUser) {
    if (!await this.prisma.task.findFirst({ where: { id: dto.taskId, assigneeId: actor.id, archivedAt: null } })) throw new NotFoundException('Your task was not found');
    const now = new Date();
    try {
      const timer = await this.prisma.$transaction(async (tx) => {
        const active = await tx.timerSession.findFirst({ where: { userId: actor.id, stoppedAt: null } });
        if (active) {
          if (!active.pausedAt) throw new ConflictException('A timer is already running');
          if (active.taskId !== dto.taskId) throw new ConflictException('Stop the paused timer before starting a different task');
          const resumed = await tx.timerSession.updateMany({ where: { id: active.id, stoppedAt: null, pausedAt: active.pausedAt, startedAt: active.startedAt, accumulatedMs: active.accumulatedMs }, data: { startedAt: now, pausedAt: null } });
          if (!resumed.count) throw new ConflictException('Timer state changed. Refresh and try again.');
          return tx.timerSession.findUniqueOrThrow({ where: { id: active.id } });
        }
        return tx.timerSession.create({ data: { userId: actor.id, taskId: dto.taskId, startedAt: now } });
      });
      return this.serialize(timer);
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('A timer is already active for this account');
      throw error;
    }
  }

  @Post('pause') async pause(@CurrentUser() actor: AuthenticatedUser) {
    const timer = await this.active(actor.id);
    if (timer.pausedAt) throw new ConflictException('Timer is already paused');
    const now = new Date();
    const elapsed = BigInt(Math.max(0, now.getTime() - timer.startedAt.getTime()));
    const changed = await this.prisma.timerSession.updateMany({ where: { id: timer.id, stoppedAt: null, pausedAt: null, startedAt: timer.startedAt, accumulatedMs: timer.accumulatedMs }, data: { pausedAt: now, accumulatedMs: timer.accumulatedMs + elapsed } });
    if (!changed.count) throw new ConflictException('Timer state changed. Refresh and try again.');
    const paused = await this.prisma.timerSession.findUniqueOrThrow({ where: { id: timer.id } });
    return this.serialize(paused);
  }

  @Post('stop') @ApiOperation({ summary: 'Stop the timer and record decimal hours, with no inferred work value' })
  async stop(@CurrentUser() actor: AuthenticatedUser) {
    const timer = await this.active(actor.id);
    const now = new Date();
    const elapsed = timer.pausedAt ? 0n : BigInt(Math.max(0, now.getTime() - timer.startedAt.getTime()));
    const totalMs = timer.accumulatedMs + elapsed;
    const units = (totalMs * 10_000n + 1_800_000n) / 3_600_000n;
    const hours = `${units / 10_000n}.${(units % 10_000n).toString().padStart(4, '0')}`;
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.timerSession.updateMany({ where: { id: timer.id, stoppedAt: null, pausedAt: timer.pausedAt, startedAt: timer.startedAt, accumulatedMs: timer.accumulatedMs }, data: { stoppedAt: now, pausedAt: null, accumulatedMs: totalMs } });
      if (!claimed.count) throw new ConflictException('Timer state changed. Refresh and try again.');
      const stopped = await tx.timerSession.findUniqueOrThrow({ where: { id: timer.id } });
      if (units === 0n || !timer.taskId) return { timer: this.serialize(stopped), workLog: null };
      const log = await tx.workLog.create({ data: { taskId: timer.taskId, userId: actor.id, hours: new Prisma.Decimal(hours), workValue: null, currencyCode: null } });
      await tx.auditLog.create({ data: { actorId: actor.id, entityType: 'WorkLog', entityId: log.id, action: 'TIMER_STOP', oldValue: Prisma.JsonNull, newValue: jsonValue(log) } });
      return { timer: this.serialize(stopped), workLog: log };
    });
  }

  private async active(userId: string) {
    const timer = await this.prisma.timerSession.findFirst({ where: { userId, stoppedAt: null } });
    if (!timer) throw new NotFoundException('No active timer');
    return timer;
  }

  private serialize<T extends { accumulatedMs: bigint } | null>(timer: T) {
    return timer ? { ...timer, accumulatedMs: timer.accumulatedMs.toString() } : null;
  }
}
