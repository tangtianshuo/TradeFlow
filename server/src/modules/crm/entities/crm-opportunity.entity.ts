/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商机主表实体（crm_opportunity）：支持一客多项目商机、可核实首复时间与复购溯源关联
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_OPPORTUNITY_STAGE } from '../crm.constants'

@Entity('crm_opportunity')
@Index('uk_crm_opp_no', ['oppNo'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_crm_opp_owner_stage', ['ownerId', 'stage'])
@Index('idx_crm_opp_site_stage', ['originSiteId', 'stage'])
export class CrmOpportunityEntity extends BaseEntity {
  /** 商机编号（如 OPP-20261211-XXXXXX） */
  @Column({ type: 'varchar', length: 36 })
  oppNo: string

  /** 采购项目名称 */
  @Column({ type: 'varchar', length: 180 })
  title: string

  /** 所属客户公司 ID */
  @Column({ type: 'uuid', nullable: true })
  accountId: string | null

  /** 主联系人 ID */
  @Column({ type: 'uuid', nullable: true })
  primaryContactId: string | null

  /** 主来源站点 ID */
  @Column({ type: 'uuid' })
  originSiteId: string

  /** 当前负责人 */
  @Column({ type: 'uuid', nullable: true })
  ownerId: string | null

  /** 商机阶段：0=待确认，1=需求确认，2=已报价，3=谈判，4=成交，5=丢单 */
  @Column({ type: 'smallint', default: CRM_OPPORTUNITY_STAGE.NEW })
  stage: number

  /** 预估商机金额（PG numeric 读出为 string） */
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true })
  estimatedAmount: string | null

  /** 币种 */
  @Column({ type: 'varchar', length: 8, default: 'USD' })
  currency: string

  /** 下一步跟进计划 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  nextStep: string | null

  /** 下一步截止时间 */
  @Column({ type: 'timestamptz', nullable: true })
  nextFollowAt: Date | null

  /** 可核实首次人工对客回复时刻（仅由 Mail 真实发信回调写入） */
  @Column({ type: 'timestamptz', nullable: true })
  firstResponseAt: Date | null

  /** 工作日历口径首复耗时（秒） */
  @Column({ type: 'integer', nullable: true })
  firstResponseDurationSec: number | null

  /** 丢单原因 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  lostReason: string | null

  /** 若为复购商机，关联原首单 ID */
  @Column({ type: 'uuid', nullable: true })
  originOrderId: string | null

  /** 若来自定向推荐，关联推荐任务 ID */
  @Column({ type: 'uuid', nullable: true })
  originRecommendationId: string | null
}
