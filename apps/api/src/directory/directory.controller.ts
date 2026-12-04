import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AccessTokenGuard } from '../security/access-token.guard';
import { CurrentUser } from '../security/authenticated-user';
import type { AuthenticatedUser } from '../security/authenticated-user';
import { Roles } from '../security/roles.decorator';
import { UpdateEmployeeDto } from './dto';

@ApiTags('directory') @ApiBearerAuth() @UseGuards(AccessTokenGuard)
@Controller('employees')
export class DirectoryController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me') @ApiOperation({ summary: 'Read the caller profile' })
  async me(@CurrentUser() actor: AuthenticatedUser) {
    return this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { id: true, name: true, email: true, role: true, timezone: true, workValueEnabled: true, currencyCode: true } });
  }

  @Get() @ApiOperation({ summary: 'List employees within the caller’s authorization scope' })
  async list(@CurrentUser() actor: AuthenticatedUser) {
    const where = actor.role === Role.ADMIN ? { active: true } : actor.role === Role.EMPLOYEE
      ? { id: actor.id }
      : await this.managerScope(actor.id);
    return this.prisma.user.findMany({ where, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true, role: true, active: true, employmentType: true, timezone: true, department: { select: { id: true, name: true } }, memberships: { where: { leftAt: null }, select: { team: { select: { id: true, name: true } } } } } });
  }

  @Get(':id') @ApiOperation({ summary: 'Read an employee inside the caller’s authorization scope' })
  async get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() actor: AuthenticatedUser) {
    const where = actor.role === Role.ADMIN ? { id, active: true } : actor.role === Role.EMPLOYEE
      ? { id: actor.id, active: true }
      : { AND: [{ id, active: true }, await this.managerScope(actor.id)] };
    const employee = await this.prisma.user.findFirst({ where, select: { id: true, name: true, email: true, role: true, active: true, employmentType: true, timezone: true, department: { select: { id: true, name: true } }, memberships: { where: { leftAt: null }, select: { team: { select: { id: true, name: true } } } } } });
    if (!employee) throw new NotFoundException('Employee not found');
    return employee;
  }

  @Patch(':id') @Roles(Role.ADMIN) @ApiOperation({ summary: 'Update an employee profile (Admin only)' })
  async update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateEmployeeDto) {
    const department = dto.departmentName ? await this.prisma.department.findUnique({ where: { name: dto.departmentName.trim() } }) : undefined;
    if (dto.departmentName && !department) throw new NotFoundException('Department not found');
    const result = await this.prisma.user.updateMany({ where: { id, active: true }, data: { ...(dto.name !== undefined ? { name: dto.name.trim() } : {}), ...(department ? { departmentId: department.id } : {}) } });
    if (!result.count) throw new NotFoundException('Employee not found');
    return this.prisma.user.findUnique({ where: { id }, select: { id: true, name: true, email: true, role: true, active: true, employmentType: true, timezone: true, department: { select: { id: true, name: true } } } });
  }

  @Post(':id/archive') @Roles(Role.ADMIN) @ApiOperation({ summary: 'Archive an employee while preserving history (Admin only)' })
  async archive(@Param('id', new ParseUUIDPipe()) id: string) {
    const result = await this.prisma.user.updateMany({ where: { id, active: true }, data: { active: false, archivedAt: new Date() } });
    if (!result.count) throw new NotFoundException('Employee not found');
    return { id, active: false };
  }

  private async managerScope(managerId: string) {
    const teams = await this.prisma.team.findMany({ where: { managerId, archivedAt: null }, select: { id: true } });
    return { active: true, OR: [{ id: managerId }, { managerId }, { memberships: { some: { teamId: { in: teams.map((team) => team.id) }, leftAt: null } } }] };
  }
}
