CREATE TYPE "Role" AS ENUM ('ADMIN', 'MANAGER', 'EMPLOYEE');
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACTOR');
CREATE TYPE "TaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'UNDER_REVIEW', 'COMPLETED', 'BLOCKED');
CREATE TYPE "Priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "AttendanceMode" AS ENUM ('OFFICE', 'WFH', 'CLIENT_VISIT', 'HALF_DAY', 'LEAVE', 'ABSENT');
CREATE TYPE "AttendanceEventType" AS ENUM ('CHECK_IN', 'CHECK_OUT', 'MODE_CHANGE', 'OVERRIDE', 'VERIFY');
CREATE TYPE "LeaveType" AS ENUM ('SICK', 'CASUAL', 'PAID', 'UNPAID');
CREATE TYPE "TagType" AS ENUM ('PROJECT', 'CLIENT');

CREATE TABLE "Department" (
  "id" UUID NOT NULL, "name" TEXT NOT NULL, "archivedAt" TIMESTAMPTZ(6),
  CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Department_name_key" ON "Department"("name");

CREATE TABLE "User" (
  "id" UUID NOT NULL, "email" TEXT NOT NULL, "name" TEXT NOT NULL, "passwordHash" TEXT,
  "googleSubject" TEXT, "role" "Role" NOT NULL DEFAULT 'EMPLOYEE', "departmentId" UUID,
  "managerId" UUID, "employmentType" "EmploymentType", "active" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMPTZ(6), "workValueEnabled" BOOLEAN NOT NULL DEFAULT false,
  "referenceHourlyRate" DECIMAL(19,4), "referenceMonthlyRate" DECIMAL(19,4),
  "currencyCode" CHAR(3) NOT NULL DEFAULT 'INR', "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "User_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "User_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_googleSubject_key" ON "User"("googleSubject");
CREATE INDEX "User_departmentId_active_idx" ON "User"("departmentId", "active");
CREATE INDEX "User_managerId_active_idx" ON "User"("managerId", "active");

CREATE TABLE "Team" (
  "id" UUID NOT NULL, "name" TEXT NOT NULL, "managerId" UUID, "archivedAt" TIMESTAMPTZ(6),
  CONSTRAINT "Team_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Team_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Team_name_key" ON "Team"("name");
CREATE TABLE "TeamMembership" (
  "userId" UUID NOT NULL, "teamId" UUID NOT NULL, "joinedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "leftAt" TIMESTAMPTZ(6),
  CONSTRAINT "TeamMembership_pkey" PRIMARY KEY ("userId", "teamId", "joinedAt"),
  CONSTRAINT "TeamMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TeamMembership_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "TeamMembership_teamId_leftAt_idx" ON "TeamMembership"("teamId", "leftAt");

CREATE TABLE "Invitation" (
  "id" UUID NOT NULL, "email" TEXT NOT NULL, "role" "Role" NOT NULL, "tokenHash" TEXT NOT NULL,
  "invitedById" UUID NOT NULL, "expiresAt" TIMESTAMPTZ(6) NOT NULL, "acceptedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Invitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");
CREATE INDEX "Invitation_email_acceptedAt_idx" ON "Invitation"("email", "acceptedAt");

CREATE TABLE "ShiftSchedule" (
  "id" UUID NOT NULL, "name" TEXT NOT NULL, "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  "startLocalTime" TEXT NOT NULL, "endLocalTime" TEXT NOT NULL, "lateGraceMinutes" INTEGER NOT NULL DEFAULT 0,
  "earlyGraceMinutes" INTEGER NOT NULL DEFAULT 0, "archivedAt" TIMESTAMPTZ(6),
  CONSTRAINT "ShiftSchedule_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "UserShift" (
  "userId" UUID NOT NULL, "shiftId" UUID NOT NULL, "effectiveFrom" DATE NOT NULL, "effectiveTo" DATE,
  CONSTRAINT "UserShift_pkey" PRIMARY KEY ("userId", "shiftId", "effectiveFrom"),
  CONSTRAINT "UserShift_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UserShift_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "ShiftSchedule"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "ProjectTag" (
  "id" UUID NOT NULL, "name" TEXT NOT NULL, "type" "TagType" NOT NULL, "archivedAt" TIMESTAMPTZ(6),
  CONSTRAINT "ProjectTag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProjectTag_name_type_key" ON "ProjectTag"("name", "type");
CREATE TABLE "Task" (
  "id" UUID NOT NULL, "title" TEXT NOT NULL, "descriptionHtml" TEXT, "managerFeedback" TEXT, "status" "TaskStatus" NOT NULL DEFAULT 'TODO',
  "priority" "Priority" NOT NULL DEFAULT 'MEDIUM', "executionDate" DATE NOT NULL, "assigneeId" UUID NOT NULL,
  "creatorId" UUID NOT NULL, "projectTagId" UUID, "carriedFromId" UUID, "archivedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "Task_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Task_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Task_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Task_projectTagId_fkey" FOREIGN KEY ("projectTagId") REFERENCES "ProjectTag"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Task_carriedFromId_fkey" FOREIGN KEY ("carriedFromId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "Task_assigneeId_executionDate_status_idx" ON "Task"("assigneeId", "executionDate", "status");
CREATE INDEX "Task_projectTagId_executionDate_idx" ON "Task"("projectTagId", "executionDate");
CREATE TABLE "TaskProof" (
  "id" UUID NOT NULL, "taskId" UUID NOT NULL, "url" TEXT NOT NULL, "label" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TaskProof_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TaskProof_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "WorkLog" (
  "id" UUID NOT NULL, "taskId" UUID NOT NULL, "userId" UUID NOT NULL,
  "loggedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "hours" DECIMAL(12,4) NOT NULL,
  "workValue" DECIMAL(19,4), "currencyCode" CHAR(3), "note" TEXT,
  "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'PENDING', "reviewedById" UUID,
  "reviewedAt" TIMESTAMPTZ(6), "reviewFeedback" TEXT,
  CONSTRAINT "WorkLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkLog_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "WorkLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "WorkLog_hours_positive" CHECK ("hours" > 0),
  CONSTRAINT "WorkLog_value_currency_pair" CHECK (("workValue" IS NULL) = ("currencyCode" IS NULL))
);
CREATE INDEX "WorkLog_userId_loggedAt_idx" ON "WorkLog"("userId", "loggedAt");
CREATE INDEX "WorkLog_taskId_approvalStatus_idx" ON "WorkLog"("taskId", "approvalStatus");

CREATE TABLE "TimerSession" (
  "id" UUID NOT NULL, "userId" UUID NOT NULL, "taskId" UUID, "startedAt" TIMESTAMPTZ(6) NOT NULL,
  "stoppedAt" TIMESTAMPTZ(6), "accumulatedMs" BIGINT NOT NULL DEFAULT 0, "pausedAt" TIMESTAMPTZ(6),
  CONSTRAINT "TimerSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TimerSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TimerSession_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TimerSession_one_active_per_user" ON "TimerSession"("userId") WHERE "stoppedAt" IS NULL;
CREATE INDEX "TimerSession_userId_stoppedAt_idx" ON "TimerSession"("userId", "stoppedAt");

CREATE TABLE "AttendanceEvent" (
  "id" UUID NOT NULL, "userId" UUID NOT NULL, "eventType" "AttendanceEventType" NOT NULL,
  "mode" "AttendanceMode", "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "source" TEXT NOT NULL, "note" TEXT, "createdById" UUID,
  "late" BOOLEAN NOT NULL DEFAULT false, "earlyDeparture" BOOLEAN NOT NULL DEFAULT false,
  "verifiedEventId" UUID,
  CONSTRAINT "AttendanceEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AttendanceEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AttendanceEvent_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AttendanceEvent_verifiedEventId_fkey" FOREIGN KEY ("verifiedEventId") REFERENCES "AttendanceEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AttendanceEvent_userId_occurredAt_idx" ON "AttendanceEvent"("userId", "occurredAt");
CREATE UNIQUE INDEX "AttendanceEvent_verifiedEventId_key" ON "AttendanceEvent"("verifiedEventId");

CREATE TABLE "LeaveRequest" (
  "id" UUID NOT NULL, "userId" UUID NOT NULL, "type" "LeaveType" NOT NULL,
  "startDate" DATE NOT NULL, "endDate" DATE NOT NULL, "reason" TEXT NOT NULL,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING', "reviewerId" UUID,
  "reviewedAt" TIMESTAMPTZ(6), "reviewFeedback" TEXT,
  CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeaveRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeaveRequest_date_order" CHECK ("endDate" >= "startDate")
);
CREATE INDEX "LeaveRequest_userId_startDate_endDate_idx" ON "LeaveRequest"("userId", "startDate", "endDate");
CREATE INDEX "LeaveRequest_status_startDate_idx" ON "LeaveRequest"("status", "startDate");
CREATE TABLE "LeaveQuota" (
  "id" UUID NOT NULL, "userId" UUID NOT NULL, "type" "LeaveType" NOT NULL, "year" INTEGER NOT NULL,
  "days" DECIMAL(8,2) NOT NULL,
  CONSTRAINT "LeaveQuota_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeaveQuota_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeaveQuota_days_nonnegative" CHECK ("days" >= 0)
);
CREATE UNIQUE INDEX "LeaveQuota_userId_type_year_key" ON "LeaveQuota"("userId", "type", "year");

CREATE TABLE "AuditLog" (
  "id" UUID NOT NULL, "actorId" UUID, "entityType" TEXT NOT NULL, "entityId" UUID NOT NULL,
  "action" TEXT NOT NULL, "oldValue" JSONB, "newValue" JSONB,
  "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "AuditLog_entityType_entityId_occurredAt_idx" ON "AuditLog"("entityType", "entityId", "occurredAt");
CREATE INDEX "AuditLog_actorId_occurredAt_idx" ON "AuditLog"("actorId", "occurredAt");
CREATE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only';
END;
$$;
CREATE TRIGGER "AuditLog_append_only" BEFORE UPDATE OR DELETE ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

CREATE TABLE "Notification" (
  "id" UUID NOT NULL, "userId" UUID NOT NULL, "channel" TEXT NOT NULL,
  "title" TEXT NOT NULL, "body" TEXT NOT NULL, "readAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");
CREATE TABLE "PasswordResetToken" (
  "id" UUID NOT NULL, "userId" UUID NOT NULL, "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL, "usedAt" TIMESTAMPTZ(6),
  CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");
CREATE TABLE "RefreshSession" (
  "id" UUID NOT NULL, "userId" UUID NOT NULL, "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL, "revokedAt" TIMESTAMPTZ(6),
  CONSTRAINT "RefreshSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RefreshSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RefreshSession_tokenHash_key" ON "RefreshSession"("tokenHash");

CREATE TABLE "CurrencyExchangeRate" (
  "id" UUID NOT NULL, "fromCurrency" CHAR(3) NOT NULL, "toCurrency" CHAR(3) NOT NULL,
  "rate" DECIMAL(19,8) NOT NULL, "effectiveDate" DATE NOT NULL, "enteredById" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CurrencyExchangeRate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CurrencyExchangeRate_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CurrencyExchangeRate_rate_positive" CHECK ("rate" > 0)
);
CREATE UNIQUE INDEX "CurrencyExchangeRate_pair_date_key" ON "CurrencyExchangeRate"("fromCurrency", "toCurrency", "effectiveDate");
