-- Tenant-isolated enterprise payroll workflows. External providers remain
-- protected by vendor release gates and encrypted write-only credentials.

CREATE TYPE "IntegrationProvider" AS ENUM (
  'BANK_API',
  'ZOHO_BOOKS',
  'ZOHO_EXPENSE',
  'ZOHO_PEOPLE',
  'ZOHO_ANALYTICS',
  'WHATSAPP'
);
CREATE TYPE "IntegrationStatus" AS ENUM ('CONFIGURING', 'ACTIVE', 'PAUSED', 'ERROR');
CREATE TYPE "IntegrationDirection" AS ENUM ('IMPORT', 'EXPORT');
CREATE TYPE "IntegrationRunStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED');
CREATE TYPE "DocumentDeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'DELIVERED', 'FAILED', 'CANCELLED');
CREATE TYPE "ComplianceArtifactStatus" AS ENUM ('GENERATED', 'VALIDATED', 'APPROVED', 'FILED', 'REJECTED');

ALTER TABLE "SystemSetting"
  ADD COLUMN "itDeclarationsEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "flexibleBenefitsEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "contractorPayrollEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "advancedApprovalsEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "integrationHubEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "whatsappDeliveryEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "TaxDeclaration" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE CASCADE,
  "financialYear" TEXT NOT NULL,
  "taxRegime" TEXT NOT NULL,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
  "totalDeclared" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "totalAccepted" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "submittedByUserId" TEXT,
  "submittedAt" TIMESTAMP(3),
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewerNote" TEXT,
  "lockedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TaxDeclaration_employeeId_financialYear_key" UNIQUE ("employeeId", "financialYear")
);
CREATE INDEX "TaxDeclaration_financialYear_status_idx" ON "TaxDeclaration"("financialYear", "status");
CREATE INDEX "TaxDeclaration_submittedByUserId_idx" ON "TaxDeclaration"("submittedByUserId");
CREATE INDEX "TaxDeclaration_reviewedByUserId_idx" ON "TaxDeclaration"("reviewedByUserId");

CREATE TABLE "TaxDeclarationItem" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "declarationId" TEXT NOT NULL REFERENCES "TaxDeclaration"("id") ON DELETE CASCADE,
  "category" TEXT NOT NULL,
  "sectionCode" TEXT,
  "description" TEXT NOT NULL,
  "declaredAmount" DECIMAL(14,2) NOT NULL,
  "acceptedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "employerProvided" BOOLEAN NOT NULL DEFAULT false,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "TaxDeclarationItem_declarationId_category_idx" ON "TaxDeclarationItem"("declarationId", "category");
CREATE INDEX "TaxDeclarationItem_sectionCode_idx" ON "TaxDeclarationItem"("sectionCode");

CREATE TABLE "InvestmentProof" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "declarationItemId" TEXT NOT NULL REFERENCES "TaxDeclarationItem"("id") ON DELETE CASCADE,
  "documentUrl" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "checksum" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "reviewerNote" TEXT,
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "InvestmentProof_declarationItemId_status_idx" ON "InvestmentProof"("declarationItemId", "status");
CREATE INDEX "InvestmentProof_checksum_idx" ON "InvestmentProof"("checksum");

CREATE TABLE "BenefitPlan" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "effectiveTo" TIMESTAMP(3),
  "annualLimit" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "BenefitPlan_isActive_effectiveFrom_effectiveTo_idx" ON "BenefitPlan"("isActive", "effectiveFrom", "effectiveTo");

CREATE TABLE "BenefitPlanComponent" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "planId" TEXT NOT NULL REFERENCES "BenefitPlan"("id") ON DELETE CASCADE,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "annualLimit" DECIMAL(14,2) NOT NULL,
  "taxable" BOOLEAN NOT NULL DEFAULT false,
  "proofRequired" BOOLEAN NOT NULL DEFAULT false,
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BenefitPlanComponent_planId_code_key" UNIQUE ("planId", "code")
);
CREATE INDEX "BenefitPlanComponent_planId_displayOrder_idx" ON "BenefitPlanComponent"("planId", "displayOrder");

CREATE TABLE "EmployeeBenefitElection" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE CASCADE,
  "planId" TEXT NOT NULL REFERENCES "BenefitPlan"("id") ON DELETE RESTRICT,
  "componentId" TEXT NOT NULL REFERENCES "BenefitPlanComponent"("id") ON DELETE RESTRICT,
  "financialYear" TEXT NOT NULL,
  "electedAmount" DECIMAL(14,2) NOT NULL,
  "approvedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
  "submittedByUserId" TEXT,
  "submittedAt" TIMESTAMP(3),
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewerNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmployeeBenefitElection_employee_component_year_key" UNIQUE ("employeeId", "componentId", "financialYear")
);
CREATE INDEX "EmployeeBenefitElection_employee_year_status_idx" ON "EmployeeBenefitElection"("employeeId", "financialYear", "status");
CREATE INDEX "EmployeeBenefitElection_plan_year_idx" ON "EmployeeBenefitElection"("planId", "financialYear");

CREATE TABLE "Contractor" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "contractorCode" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "businessName" TEXT,
  "email" TEXT,
  "phone" TEXT NOT NULL,
  "pan" TEXT,
  "gstin" TEXT,
  "address" TEXT,
  "serviceCategory" TEXT,
  "bankAccountName" TEXT,
  "bankAccountEncrypted" TEXT,
  "ifsc" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Contractor_name_idx" ON "Contractor"("name");
CREATE INDEX "Contractor_isActive_idx" ON "Contractor"("isActive");
CREATE INDEX "Contractor_pan_idx" ON "Contractor"("pan");

CREATE TABLE "ContractorPayment" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "contractorId" TEXT NOT NULL REFERENCES "Contractor"("id") ON DELETE RESTRICT,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "invoiceNumber" TEXT,
  "grossAmount" DECIMAL(14,2) NOT NULL,
  "tdsAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "otherDeduction" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "netAmount" DECIMAL(14,2) NOT NULL,
  "description" TEXT NOT NULL,
  "evidenceUrl" TEXT,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "submittedByUserId" TEXT,
  "submittedAt" TIMESTAMP(3),
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewerNote" TEXT,
  "paidAt" TIMESTAMP(3),
  "paymentReference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ContractorPayment_contractor_period_idx" ON "ContractorPayment"("contractorId", "periodStart", "periodEnd");
CREATE INDEX "ContractorPayment_status_periodEnd_idx" ON "ContractorPayment"("status", "periodEnd");
CREATE INDEX "ContractorPayment_invoiceNumber_idx" ON "ContractorPayment"("invoiceNumber");

CREATE TABLE "ApprovalWorkflow" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "priority" INTEGER NOT NULL DEFAULT 100,
  "conditions" JSONB NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ApprovalWorkflow_entityType_active_priority_idx" ON "ApprovalWorkflow"("entityType", "isActive", "priority");

CREATE TABLE "ApprovalWorkflowLevel" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "workflowId" TEXT NOT NULL REFERENCES "ApprovalWorkflow"("id") ON DELETE CASCADE,
  "levelNumber" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "requiredPermission" TEXT NOT NULL,
  "minimumApprovals" INTEGER NOT NULL DEFAULT 1,
  "allowSelfApproval" BOOLEAN NOT NULL DEFAULT false,
  "slaHours" INTEGER,
  "escalationPermission" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApprovalWorkflowLevel_workflowId_levelNumber_key" UNIQUE ("workflowId", "levelNumber")
);
CREATE INDEX "ApprovalWorkflowLevel_requiredPermission_idx" ON "ApprovalWorkflowLevel"("requiredPermission");

CREATE TABLE "EnterpriseApprovalRequest" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "workflowId" TEXT NOT NULL REFERENCES "ApprovalWorkflow"("id") ON DELETE RESTRICT,
  "currentLevelId" TEXT REFERENCES "ApprovalWorkflowLevel"("id") ON DELETE SET NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "employeeId" TEXT,
  "requesterUserId" TEXT NOT NULL,
  "amount" DECIMAL(14,2),
  "context" JSONB NOT NULL,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "currentLevel" INTEGER NOT NULL DEFAULT 1,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueAt" TIMESTAMP(3),
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "EnterpriseApprovalRequest_entity_idx" ON "EnterpriseApprovalRequest"("entityType", "entityId", "status");
CREATE INDEX "EnterpriseApprovalRequest_status_level_due_idx" ON "EnterpriseApprovalRequest"("status", "currentLevel", "dueAt");
CREATE INDEX "EnterpriseApprovalRequest_requester_submitted_idx" ON "EnterpriseApprovalRequest"("requesterUserId", "submittedAt");
CREATE INDEX "EnterpriseApprovalRequest_employee_submitted_idx" ON "EnterpriseApprovalRequest"("employeeId", "submittedAt");

CREATE TABLE "EnterpriseApprovalDecision" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "requestId" TEXT NOT NULL REFERENCES "EnterpriseApprovalRequest"("id") ON DELETE CASCADE,
  "levelId" TEXT NOT NULL REFERENCES "ApprovalWorkflowLevel"("id") ON DELETE RESTRICT,
  "actorUserId" TEXT NOT NULL,
  "decision" "ApprovalStatus" NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EnterpriseApprovalDecision_request_level_actor_key" UNIQUE ("requestId", "levelId", "actorUserId")
);
CREATE INDEX "EnterpriseApprovalDecision_actor_created_idx" ON "EnterpriseApprovalDecision"("actorUserId", "createdAt");

CREATE TABLE "TenantIntegration" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "provider" "IntegrationProvider" NOT NULL,
  "displayName" TEXT NOT NULL,
  "status" "IntegrationStatus" NOT NULL DEFAULT 'CONFIGURING',
  "config" JSONB NOT NULL,
  "secretEncrypted" TEXT,
  "lastValidatedAt" TIMESTAMP(3),
  "lastSyncAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TenantIntegration_provider_displayName_key" UNIQUE ("provider", "displayName")
);
CREATE INDEX "TenantIntegration_provider_status_idx" ON "TenantIntegration"("provider", "status");

CREATE TABLE "IntegrationSyncRun" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "integrationId" TEXT NOT NULL REFERENCES "TenantIntegration"("id") ON DELETE CASCADE,
  "direction" "IntegrationDirection" NOT NULL,
  "resourceType" TEXT NOT NULL,
  "status" "IntegrationRunStatus" NOT NULL DEFAULT 'PENDING',
  "cursor" TEXT,
  "recordsRead" INTEGER NOT NULL DEFAULT 0,
  "recordsWritten" INTEGER NOT NULL DEFAULT 0,
  "recordsFailed" INTEGER NOT NULL DEFAULT 0,
  "requestPayload" JSONB,
  "responsePayload" JSONB,
  "errorMessage" TEXT,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "IntegrationSyncRun_integration_created_idx" ON "IntegrationSyncRun"("integrationId", "createdAt");
CREATE INDEX "IntegrationSyncRun_status_created_idx" ON "IntegrationSyncRun"("status", "createdAt");

CREATE TABLE "DocumentDelivery" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "integrationId" TEXT REFERENCES "TenantIntegration"("id") ON DELETE SET NULL,
  "employeeId" TEXT REFERENCES "Employee"("id") ON DELETE SET NULL,
  "documentType" TEXT NOT NULL,
  "referenceId" TEXT NOT NULL,
  "destinationMasked" TEXT NOT NULL,
  "destinationEncrypted" TEXT,
  "status" "DocumentDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "providerMessageId" TEXT,
  "metadata" JSONB,
  "errorMessage" TEXT,
  "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "DocumentDelivery_employee_queued_idx" ON "DocumentDelivery"("employeeId", "queuedAt");
CREATE INDEX "DocumentDelivery_status_queued_idx" ON "DocumentDelivery"("status", "queuedAt");
CREATE INDEX "DocumentDelivery_document_reference_idx" ON "DocumentDelivery"("documentType", "referenceId");

CREATE TABLE "ComplianceArtifact" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "kind" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "schemaVersion" TEXT NOT NULL,
  "status" "ComplianceArtifactStatus" NOT NULL DEFAULT 'GENERATED',
  "payload" JSONB NOT NULL,
  "validationSummary" JSONB NOT NULL,
  "checksum" TEXT NOT NULL,
  "generatedByUserId" TEXT,
  "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "filingReference" TEXT,
  "filedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ComplianceArtifact_kind_period_idx" ON "ComplianceArtifact"("kind", "periodStart", "periodEnd");
CREATE INDEX "ComplianceArtifact_status_generated_idx" ON "ComplianceArtifact"("status", "generatedAt");
CREATE INDEX "ComplianceArtifact_checksum_idx" ON "ComplianceArtifact"("checksum");
