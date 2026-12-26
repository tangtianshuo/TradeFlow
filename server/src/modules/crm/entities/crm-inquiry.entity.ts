/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 询盘主表实体（crm_inquiry）：分离分配/有效性双状态、表单幂等键、双触点快照与 SLA 截止时刻
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import {
  CRM_AI_TRIAGE_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_VALIDITY_STATUS,
} from '../crm.constants'
import type { CrmAiTriageSnapshot, CrmInquiryCustomizationMeta } from '../crm.constants'

@Entity('crm_inquiry')
@Index('uk_crm_inquiry_no', ['inquiryNo'], { unique: true, where: 'deleted_at IS NULL' })
@Index('uk_crm_inquiry_site_subkey', ['siteId', 'submissionKey'], {
  unique: true,
  where: 'submission_key IS NOT NULL AND deleted_at IS NULL',
})
@Index('idx_crm_inquiry_owner_status', ['ownerId', 'assignmentStatus', 'validityStatus'])
export class CrmInquiryEntity extends BaseEntity {
  /** 对外唯一受理编号（如 INQ-20261211-XXXXXX） */
  @Column({ type: 'varchar', length: 36 })
  inquiryNo: string

  /** 来源站点 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 来源类型：1=独立站表单，2=站点邮箱，3=销售手工登记 */
  @Column({ type: 'smallint' })
  sourceType: number

  /** 表单幂等提交键 */
  @Column({ type: 'varchar', length: 120, nullable: true })
  submissionKey: string | null

  /** 提交载荷 SHA-256 摘要（检测同键改载荷冲突） */
  @Column({ type: 'varchar', length: 64, nullable: true })
  payloadHash: string | null

  /** 关联客户公司 */
  @Column({ type: 'uuid', nullable: true })
  accountId: string | null

  /** 关联联系人 */
  @Column({ type: 'uuid', nullable: true })
  contactId: string | null

  /** 关联采购项目商机 */
  @Column({ type: 'uuid', nullable: true })
  opportunityId: string | null

  /** 当前负责人 */
  @Column({ type: 'uuid', nullable: true })
  ownerId: string | null

  /** 分配状态：0=待分配，1=待接单，2=已接单，3=待裁决 */
  @Column({ type: 'smallint', default: CRM_ASSIGNMENT_STATUS.UNASSIGNED })
  assignmentStatus: number

  /** 有效性状态：0=待判定，1=有效，2=无效，3=重复 */
  @Column({ type: 'smallint', default: CRM_VALIDITY_STATUS.PENDING })
  validityStatus: number

  /** 无效或重复原因 */
  @Column({ type: 'varchar', length: 200, nullable: true })
  invalidReason: string | null

  /** 买家语种 */
  @Column({ type: 'varchar', length: 16, default: 'en' })
  locale: string

  /** 买家国家/地区 ISO 码 */
  @Column({ type: 'varchar', length: 8, nullable: true })
  countryCode: string | null

  /** 询盘正文内容 */
  @Column({ type: 'text', nullable: true })
  messageBody: string | null

  /** 冻结首末触点 UTM/gclid/fbclid/落地页/邮件路由依据 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  sourceSnapshot: Record<string, unknown>

  /** 若来自站点邮箱，关联 mail_message.id */
  @Column({ type: 'uuid', nullable: true })
  sourceMailMessageId: string | null

  /** 接单 SLA 截止时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  acceptDeadlineAt: Date | null

  /** 首复 SLA 截止时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  firstReplyDeadlineAt: Date | null

  /** 接单时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  acceptedAt: Date | null

  /** 原始受理/收信时刻 */
  @Column({ type: 'timestamptz' })
  receivedAt: Date

  /** 结构化 OEM/ODM 定制诉求元数据 */
  @Column({ type: 'jsonb', nullable: true })
  customizationMeta: CrmInquiryCustomizationMeta | null

  /** AI 预审分诊状态：0=未触发，1=分析中，2=已就绪，3=分析失败 */
  @Column({ type: 'smallint', default: CRM_AI_TRIAGE_STATUS.IDLE })
  aiTriageStatus: number

  /** 最近一次关联的 AI 任务 ID（逻辑外键 ai_tasks.id） */
  @Column({ type: 'uuid', nullable: true })
  aiTriageTaskId: string | null

  /** AI 分诊产出快照（背调摘要、垃圾风险、回信草稿与草稿报价索引） */
  @Column({ type: 'jsonb', nullable: true })
  aiTriageSnapshot: CrmAiTriageSnapshot | null
}
