import { describe, expect, it, jest } from '@jest/globals'
import type { QueryRunner } from 'typeorm'

import { CrmSoloAiPipeline1799300000000 } from './1799300000000-CrmSoloAiPipeline'
import {
  CRM_AI_TRIAGE_STATUS,
  CRM_ATTACHMENT_SINGLE_MAX_BYTES,
  CRM_ATTACHMENT_TOTAL_MAX_BYTES,
  CRM_CUSTOMER_TIER,
  CRM_FOLLOW_UP_CHANNEL,
} from '../modules/crm/crm.constants'
import { CrmErrorCode } from '../modules/crm/error-codes'

function createMockQueryRunner() {
  const queries: string[] = []
  const query = jest.fn((sql: string) => {
    queries.push(sql)
    return Promise.resolve()
  })
  return {
    queries,
    queryRunner: { query } as unknown as QueryRunner,
  }
}

describe('CrmSoloAiPipeline1799300000000 迁移与常量契约', () => {
  it('up 应创建 crm_site_intake_policy 表、部分唯一索引并扩展 crm_account 与 crm_inquiry 字段', async () => {
    const { queries, queryRunner } = createMockQueryRunner()
    const migration = new CrmSoloAiPipeline1799300000000()

    expect(migration.name).toBe('CrmSoloAiPipeline1799300000000')
    await migration.up(queryRunner)

    const joined = queries.join('\n')
    expect(joined).toContain('CREATE TABLE IF NOT EXISTS "crm_site_intake_policy"')
    expect(joined).toContain('"site_id" uuid NOT NULL')
    expect(joined).toContain('"direct_assign_enabled" boolean NOT NULL DEFAULT false')
    expect(joined).toContain('"direct_owner_id" uuid')
    expect(joined).toContain('"ai_triage_enabled" boolean NOT NULL DEFAULT false')
    expect(joined).toContain('"ai_worker_id" uuid')
    expect(joined).toContain('"auto_quote_draft_enabled" boolean NOT NULL DEFAULT true')
    expect(joined).toContain('"auto_receipt_enabled" boolean NOT NULL DEFAULT false')
    expect(joined).toContain('"auto_receipt_sender_identity_id" uuid')
    expect(joined).toContain('"auto_receipt_template_i18n" jsonb NOT NULL DEFAULT \'{}\'::jsonb')
    expect(joined).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "uk_crm_site_intake_policy_site"')
    expect(joined).toContain('ON "crm_site_intake_policy" ("site_id")')
    expect(joined).toContain('WHERE deleted_at IS NULL')

    expect(joined).toContain('ALTER TABLE "crm_account"')
    expect(joined).toContain('"customer_tier" smallint NOT NULL DEFAULT 0')
    expect(joined).toContain('"tags" jsonb NOT NULL DEFAULT \'[]\'::jsonb')
    expect(joined).toContain('"industry" varchar(120)')
    expect(joined).toContain('"ai_profile_summary" text')

    expect(joined).toContain('ALTER TABLE "crm_inquiry"')
    expect(joined).toContain('"customization_meta" jsonb')
    expect(joined).toContain('"ai_triage_status" smallint NOT NULL DEFAULT 0')
    expect(joined).toContain('"ai_triage_task_id" uuid')
    expect(joined).toContain('"ai_triage_snapshot" jsonb')
  })

  it('down 应按逆序回滚 crm_inquiry、crm_account 新增列及策略表与索引', async () => {
    const { queries, queryRunner } = createMockQueryRunner()
    const migration = new CrmSoloAiPipeline1799300000000()

    await migration.down(queryRunner)

    const inquiryDropIdx = queries.findIndex(sql =>
      sql.includes('ALTER TABLE "crm_inquiry"') && sql.includes('DROP COLUMN IF EXISTS "ai_triage_snapshot"'),
    )
    const accountDropIdx = queries.findIndex(sql =>
      sql.includes('ALTER TABLE "crm_account"') && sql.includes('DROP COLUMN IF EXISTS "ai_profile_summary"'),
    )
    const indexDropIdx = queries.findIndex(sql =>
      sql.includes('DROP INDEX IF EXISTS "uk_crm_site_intake_policy_site"'),
    )
    const tableDropIdx = queries.findIndex(sql =>
      sql.includes('DROP TABLE IF EXISTS "crm_site_intake_policy"'),
    )

    expect(inquiryDropIdx).toBeGreaterThanOrEqual(0)
    expect(accountDropIdx).toBeGreaterThan(inquiryDropIdx)
    expect(indexDropIdx).toBeGreaterThan(accountDropIdx)
    expect(tableDropIdx).toBeGreaterThan(indexDropIdx)

    const joined = queries.join('\n')
    expect(joined).toContain('DROP COLUMN IF EXISTS "customization_meta"')
    expect(joined).toContain('DROP COLUMN IF EXISTS "ai_triage_status"')
    expect(joined).toContain('DROP COLUMN IF EXISTS "ai_triage_task_id"')
    expect(joined).toContain('DROP COLUMN IF EXISTS "ai_triage_snapshot"')
    expect(joined).toContain('DROP COLUMN IF EXISTS "customer_tier"')
    expect(joined).toContain('DROP COLUMN IF EXISTS "tags"')
    expect(joined).toContain('DROP COLUMN IF EXISTS "industry"')
    expect(joined).toContain('DROP COLUMN IF EXISTS "ai_profile_summary"')
  })

  it('CrmErrorCode 新增的 6 个错误码应为 600x00yyy 段位内唯一的 9 位整数', () => {
    expect(CrmErrorCode.CONTACT_IDENTITY_CONFLICT.code).toBe(600100004)
    expect(CrmErrorCode.CONTACT_PRIMARY_DELETE_FORBIDDEN.code).toBe(600100005)
    expect(CrmErrorCode.INQUIRY_MAIL_PORT_UNAVAILABLE.code).toBe(600200007)
    expect(CrmErrorCode.INQUIRY_RECIPIENT_EMAIL_MISSING.code).toBe(600200008)
    expect(CrmErrorCode.INTAKE_POLICY_OWNER_INVALID.code).toBe(600500002)
    expect(CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID.code).toBe(600500003)

    const allCodes = Object.values(CrmErrorCode).map(entry => entry.code)
    expect(new Set(allCodes).size).toBe(allCodes.length)
    for (const code of allCodes) {
      expect(Number.isInteger(code)).toBe(true)
      expect(String(code)).toMatch(/^600[1-9]00\d{3}$/)
    }
  })

  it('crm.constants 应定义客户分层、AI 分诊状态、跟进渠道与附件大小上限常量', () => {
    expect(CRM_CUSTOMER_TIER).toEqual({
      UNRATED: 0,
      A: 1,
      B: 2,
      C: 3,
      D: 4,
    })
    expect(CRM_AI_TRIAGE_STATUS).toEqual({
      IDLE: 0,
      RUNNING: 1,
      READY: 2,
      FAILED: 3,
    })
    expect(CRM_FOLLOW_UP_CHANNEL).toEqual({
      WHATSAPP: 'WHATSAPP',
      PHONE: 'PHONE',
      EXTERNAL_MAIL: 'EXTERNAL_MAIL',
      MEETING: 'MEETING',
      NOTE: 'NOTE',
    })
    expect(CRM_ATTACHMENT_SINGLE_MAX_BYTES).toBe(5 * 1024 * 1024)
    expect(CRM_ATTACHMENT_TOTAL_MAX_BYTES).toBe(6_815_744)
  })
})
