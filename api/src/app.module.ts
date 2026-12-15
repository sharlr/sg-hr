import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { config } from './config';
import { ControlDb } from './tenancy/control-db.service';
import { TenantClients } from './tenancy/tenant-clients.service';
import { ProvisioningService } from './tenancy/provisioning.service';
import { BootstrapService } from './tenancy/bootstrap.service';
import { PlatformController } from './tenancy/platform.controller';
import { AuthGuard } from './auth/auth.guard';
import { AuthController } from './auth/auth.controller';
import { AuditService } from './common/audit.service';
import { AllExceptionsFilter } from './common/exception.filter';
import { ResourceService } from './resources/resource.service';
import { ResourceController } from './resources/resource.controller';
import { RESOURCE_MAP } from './resources/registry';
import { EmployeesController, EmployeesService } from './modules/employees';
import { ContractsController, ContractsService } from './modules/contracts';
import { RecruitmentController, RecruitmentService } from './modules/recruitment';
import { PlanningController, PlanningService } from './modules/planning';
import { AttendanceController, AttendanceService } from './modules/attendance';
import { QualificationController, QualificationService } from './modules/qualification';
import { LeaveService, LeaveTrainingController, TrainingService } from './modules/leave-training';
import { PayrollController, PayrollService } from './modules/payroll';
import { ImportsController, ImportsService } from './modules/imports';
import { ReportsController, ReportsService } from './modules/reports';
import { AdminService, DocumentsService, GpsController, incidentHooks, PlatformModuleController } from './modules/platform';
import { JobsService } from './jobs/jobs.service';
import { LoansController, LoansService } from './modules/loans';

RESOURCE_MAP.get('incidents')!.hooks = incidentHooks();

@Module({
  imports: [JwtModule.register({ secret: config.jwtSecret, signOptions: { expiresIn: config.jwtTtl } })],
  controllers: [
    PlatformController, AuthController, ResourceController, EmployeesController, ContractsController, RecruitmentController, PlanningController,
    AttendanceController, QualificationController, LeaveTrainingController, PayrollController, ImportsController, ReportsController, PlatformModuleController, GpsController, LoansController,
  ],
  providers: [
    ControlDb, TenantClients, ProvisioningService, BootstrapService, AuditService, ResourceService, JobsService,
    EmployeesService, ContractsService, RecruitmentService, PlanningService, AttendanceService, QualificationService, LeaveService, TrainingService,
    PayrollService, ImportsService, ReportsService, DocumentsService, AdminService, LoansService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
