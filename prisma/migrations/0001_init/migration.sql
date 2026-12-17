-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'ANALYST', 'ADMIN');
CREATE TYPE "AnalysisStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');
CREATE TYPE "AgentName" AS ENUM (
  'CLAIM_EXTRACTION',
  'EVIDENCE_RESEARCH',
  'SOURCE_VERIFICATION',
  'CROSS_VERIFICATION',
  'BIAS_AND_CONTEXT',
  'REASONING',
  'FINAL_VERDICT'
);
CREATE TYPE "ExecutionStatus" AS ENUM ('OK', 'RETRIED', 'FAILED');
CREATE TYPE "HistoryAction" AS ENUM ('CREATED', 'VIEWED', 'SAVED', 'UNSAVED', 'DELETED');
CREATE TYPE "PolicyDecision" AS ENUM ('ALLOW', 'DENY');

-- CreateTable users
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateTable user_profiles
CREATE TABLE "user_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "full_name" VARCHAR(180) NOT NULL,
    "plan_tier" VARCHAR(60) NOT NULL DEFAULT 'Free Plan',
    "timezone" VARCHAR(100) NOT NULL DEFAULT 'America/Los_Angeles (PST)',
    "language" VARCHAR(60) NOT NULL DEFAULT 'English (US)',
    "deep_scan_default" BOOLEAN NOT NULL DEFAULT true,
    "notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
    "notification_prefs" JSONB NOT NULL DEFAULT '{}',
    "security_prefs" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "user_profiles_user_id_key" ON "user_profiles"("user_id");

-- CreateTable auth_records
CREATE TABLE "auth_records" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_jti" VARCHAR(128) NOT NULL,
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(512),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "auth_records_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "auth_records_token_jti_key" ON "auth_records"("token_jti");
CREATE INDEX "auth_records_user_id_created_at_idx" ON "auth_records"("user_id", "created_at");

-- CreateTable analysis_requests
CREATE TABLE "analysis_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "input_mode" VARCHAR(24) NOT NULL,
    "source_url" TEXT,
    "submitted_claim" TEXT,
    "file_name" VARCHAR(255),
    "mime_type" VARCHAR(120),
    "tool_focus" VARCHAR(120) NOT NULL DEFAULT 'Media Verification & Deepfake Detection',
    "status" "AnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "analysis_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "analysis_requests_user_id_created_at_idx" ON "analysis_requests"("user_id", "created_at");

-- CreateTable agent_executions
CREATE TABLE "agent_executions" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "agent_name" "AgentName" NOT NULL,
    "execution_order" INTEGER NOT NULL,
    "status" "ExecutionStatus" NOT NULL DEFAULT 'OK',
    "input_payload" JSONB NOT NULL,
    "output_payload" JSONB NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agent_executions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "agent_executions_request_id_execution_order_idx" ON "agent_executions"("request_id", "execution_order");

-- CreateTable evidence_sources
CREATE TABLE "evidence_sources" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "title" VARCHAR(320) NOT NULL,
    "url" TEXT NOT NULL,
    "domain" VARCHAR(180) NOT NULL,
    "reliability_tier" VARCHAR(60) NOT NULL,
    "credibility_score" DOUBLE PRECISION NOT NULL,
    "verified_by_agent" BOOLEAN NOT NULL DEFAULT true,
    "snippet" TEXT,
    "retrieved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "evidence_sources_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "evidence_sources_request_id_idx" ON "evidence_sources"("request_id");

-- CreateTable verification_results
CREATE TABLE "verification_results" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "media_type" VARCHAR(32) NOT NULL,
    "verdict" VARCHAR(48) NOT NULL,
    "confidence_score" INTEGER NOT NULL,
    "uncertainty_score" INTEGER NOT NULL,
    "signals" JSONB NOT NULL DEFAULT '[]',
    "bias_assessment" JSONB NOT NULL DEFAULT '{}',
    "reasoning_chain" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "verification_results_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "verification_results_request_id_key" ON "verification_results"("request_id");

-- CreateTable final_reports
CREATE TABLE "final_reports" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "result_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "subtitle" TEXT NOT NULL,
    "executive_summary" TEXT NOT NULL,
    "findings" JSONB NOT NULL DEFAULT '[]',
    "uncertainty_notes" TEXT NOT NULL,
    "citations" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "final_reports_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "final_reports_request_id_key" ON "final_reports"("request_id");
CREATE UNIQUE INDEX "final_reports_result_id_key" ON "final_reports"("result_id");

-- CreateTable analysis_history
CREATE TABLE "analysis_history" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "action_type" "HistoryAction" NOT NULL DEFAULT 'CREATED',
    "is_saved" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "analysis_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "analysis_history_user_id_created_at_idx" ON "analysis_history"("user_id", "created_at");

-- CreateTable audit_logs
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "actor_service" VARCHAR(64) NOT NULL,
    "action" VARCHAR(120) NOT NULL,
    "resource_type" VARCHAR(64) NOT NULL,
    "resource_id" VARCHAR(120),
    "policy_decision" "PolicyDecision" NOT NULL DEFAULT 'ALLOW',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "audit_logs_user_id_created_at_idx" ON "audit_logs"("user_id", "created_at");
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- AddForeignKeys
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_records" ADD CONSTRAINT "auth_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "analysis_requests" ADD CONSTRAINT "analysis_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_executions" ADD CONSTRAINT "agent_executions_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "analysis_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "evidence_sources" ADD CONSTRAINT "evidence_sources_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "analysis_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "verification_results" ADD CONSTRAINT "verification_results_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "analysis_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "final_reports" ADD CONSTRAINT "final_reports_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "analysis_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "final_reports" ADD CONSTRAINT "final_reports_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "verification_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "analysis_history" ADD CONSTRAINT "analysis_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "analysis_history" ADD CONSTRAINT "analysis_history_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "final_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
