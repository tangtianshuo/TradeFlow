import { MigrationInterface, QueryRunner } from 'typeorm'

export class CreateAiTables1797400000000 implements MigrationInterface {
  name = 'CreateAiTables1797400000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // AI 员工卡
    await queryRunner.query(`CREATE TABLE "ai_workers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(60) NOT NULL, "role_desc" character varying(300) NOT NULL DEFAULT '', "avatar" character varying(300), "owner_user_id" uuid NOT NULL, "user_id" uuid NOT NULL, "role_id" uuid NOT NULL, "model_provider_id" uuid, "monthly_budget" numeric(12,2), "status" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_ai_workers_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_ai_workers_user" ON "ai_workers" ("user_id") WHERE deleted_at IS NULL`)
    await queryRunner.query(`CREATE INDEX "idx_ai_workers_owner" ON "ai_workers" ("owner_user_id") `)
    // AI 任务单
    await queryRunner.query(`CREATE TABLE "ai_tasks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "worker_id" uuid NOT NULL, "title" character varying(200) NOT NULL, "goal" text NOT NULL, "status" smallint NOT NULL DEFAULT '0', "trigger_type" smallint NOT NULL DEFAULT '0', "biz_ref" character varying(160), "require_approval" boolean NOT NULL DEFAULT false, "result_summary" text, "token_input" integer NOT NULL DEFAULT '0', "token_output" integer NOT NULL DEFAULT '0', "step_count" integer NOT NULL DEFAULT '0', "cost_estimate" numeric(12,4), "finished_at" TIMESTAMP WITH TIME ZONE, "last_error" text, CONSTRAINT "PK_ai_tasks_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_ai_tasks_worker_status" ON "ai_tasks" ("worker_id", "status") `)
    await queryRunner.query(`CREATE INDEX "idx_ai_tasks_create_time" ON "ai_tasks" ("create_time") `)
    // AI 任务会话事件流
    await queryRunner.query(`CREATE TABLE "ai_task_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "task_id" uuid NOT NULL, "seq" integer NOT NULL, "event_type" smallint NOT NULL, "payload" jsonb NOT NULL DEFAULT '{}'::jsonb, CONSTRAINT "PK_ai_task_events_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_ai_task_events_task_seq" ON "ai_task_events" ("task_id", "seq")`)
    // AI 审批单
    await queryRunner.query(`CREATE TABLE "ai_approvals" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "task_id" uuid NOT NULL, "worker_id" uuid NOT NULL, "action_snapshot" jsonb NOT NULL DEFAULT '{}'::jsonb, "screenshot_ref" character varying(300), "status" smallint NOT NULL DEFAULT '0', "approver_id" uuid, "decided_at" TIMESTAMP WITH TIME ZONE, "comment" character varying(300), CONSTRAINT "PK_ai_approvals_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_ai_approvals_status" ON "ai_approvals" ("status") `)
    await queryRunner.query(`CREATE INDEX "idx_ai_approvals_task" ON "ai_approvals" ("task_id") `)
    // AI 凭据保管库
    await queryRunner.query(`CREATE TABLE "ai_credentials" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "worker_id" uuid NOT NULL, "platform" character varying(40) NOT NULL, "encrypted_payload" text NOT NULL, "key_version" integer NOT NULL DEFAULT '1', CONSTRAINT "PK_ai_credentials_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_ai_credentials_worker_platform" ON "ai_credentials" ("worker_id", "platform") WHERE deleted_at IS NULL`)
    // AI 服务账号标记（身份同化，登录接口拒绝 is_ai 账号）
    await queryRunner.query(`ALTER TABLE "system_users" ADD "is_ai" boolean NOT NULL DEFAULT false`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "system_users" DROP COLUMN "is_ai"`)
    await queryRunner.query(`DROP INDEX "public"."uk_ai_credentials_worker_platform"`)
    await queryRunner.query(`DROP TABLE "ai_credentials"`)
    await queryRunner.query(`DROP INDEX "public"."idx_ai_approvals_task"`)
    await queryRunner.query(`DROP INDEX "public"."idx_ai_approvals_status"`)
    await queryRunner.query(`DROP TABLE "ai_approvals"`)
    await queryRunner.query(`DROP INDEX "public"."uk_ai_task_events_task_seq"`)
    await queryRunner.query(`DROP TABLE "ai_task_events"`)
    await queryRunner.query(`DROP INDEX "public"."idx_ai_tasks_create_time"`)
    await queryRunner.query(`DROP INDEX "public"."idx_ai_tasks_worker_status"`)
    await queryRunner.query(`DROP TABLE "ai_tasks"`)
    await queryRunner.query(`DROP INDEX "public"."idx_ai_workers_owner"`)
    await queryRunner.query(`DROP INDEX "public"."uk_ai_workers_user"`)
    await queryRunner.query(`DROP TABLE "ai_workers"`)
  }
}
