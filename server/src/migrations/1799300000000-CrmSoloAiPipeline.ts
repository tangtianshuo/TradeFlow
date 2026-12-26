/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 独立站单人与 AI 协同 CRM 数据库迁移：新增 crm_site_intake_policy 表并扩展 crm_account 与 crm_inquiry
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CrmSoloAiPipeline1799300000000 implements MigrationInterface {
  name = 'CrmSoloAiPipeline1799300000000'

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "crm_site_intake_policy" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "creator" uuid,
        "create_time" timestamptz NOT NULL DEFAULT now(),
        "updater" uuid,
        "update_time" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "site_id" uuid NOT NULL,
        "direct_assign_enabled" boolean NOT NULL DEFAULT false,
        "direct_owner_id" uuid,
        "ai_triage_enabled" boolean NOT NULL DEFAULT false,
        "ai_worker_id" uuid,
        "auto_quote_draft_enabled" boolean NOT NULL DEFAULT true,
        "auto_receipt_enabled" boolean NOT NULL DEFAULT false,
        "auto_receipt_sender_identity_id" uuid,
        "auto_receipt_template_i18n" jsonb NOT NULL DEFAULT '{}'::jsonb,
        CONSTRAINT "PK_crm_site_intake_policy" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uk_crm_site_intake_policy_site"
        ON "crm_site_intake_policy" ("site_id")
        WHERE deleted_at IS NULL
    `)

    await queryRunner.query(`
      ALTER TABLE "crm_account"
        ADD COLUMN IF NOT EXISTS "customer_tier" smallint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "tags" jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS "industry" varchar(120),
        ADD COLUMN IF NOT EXISTS "ai_profile_summary" text
    `)

    await queryRunner.query(`
      ALTER TABLE "crm_inquiry"
        ADD COLUMN IF NOT EXISTS "customization_meta" jsonb,
        ADD COLUMN IF NOT EXISTS "ai_triage_status" smallint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "ai_triage_task_id" uuid,
        ADD COLUMN IF NOT EXISTS "ai_triage_snapshot" jsonb
    `)
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "crm_inquiry"
        DROP COLUMN IF EXISTS "ai_triage_snapshot",
        DROP COLUMN IF EXISTS "ai_triage_task_id",
        DROP COLUMN IF EXISTS "ai_triage_status",
        DROP COLUMN IF EXISTS "customization_meta"
    `)
    await queryRunner.query(`
      ALTER TABLE "crm_account"
        DROP COLUMN IF EXISTS "ai_profile_summary",
        DROP COLUMN IF EXISTS "industry",
        DROP COLUMN IF EXISTS "tags",
        DROP COLUMN IF EXISTS "customer_tier"
    `)
    await queryRunner.query('DROP INDEX IF EXISTS "uk_crm_site_intake_policy_site"')
    await queryRunner.query('DROP TABLE IF EXISTS "crm_site_intake_policy"')
  }
}
