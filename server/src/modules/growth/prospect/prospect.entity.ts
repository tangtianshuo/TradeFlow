/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 按站点隔离的企业池、采集任务与证据明细
 */
import { Column, Entity, Index } from 'typeorm'

import type { RunDto, Source, Review } from './prospect.dto'
import { BaseEntity } from '../../../common/orm/base.entity'

export interface Signal {
  role: 'buyer' | 'winner' | 'website' | 'importer'
  link: string
  summary: string
  reference: string
  published?: string
  procedure?: string
  main?: boolean
  deadline?: string
  matched?: number
  shipments?: number
  share?: number
  suppliers?: string[]
  supplierCount?: number
}

@Entity('growth_prospect_run')
@Index('ix_prospect_run_site', ['siteId', 'createTime'])
@Index('ix_prospect_budget', ['source', 'createTime'])
export class ProspectRun extends BaseEntity {
  @Column('uuid') siteId: string
  @Column('uuid') operatorId: string
  @Column('text') source: Source
  @Column('jsonb') input: RunDto
  @Column('text') product: string
  @Column('text') state: 'queued' | 'running' | 'done' | 'failed'
  @Column('text', { default: '' }) error: string
  @Column('integer') reserved: number
  @Column('integer', { nullable: true }) spent: number | null
  @Column('integer', { default: 0 }) rows: number
  @Column('integer', { default: 0 }) found: number
  @Column('integer', { default: 0 }) added: number
  @Column('integer', { nullable: true }) available: number | null
}

@Entity('growth_prospect')
@Index('uk_prospect_identity', ['siteId', 'identity'], { unique: true })
@Index('ix_prospect_site', ['siteId', 'status'])
export class Prospect extends BaseEntity {
  @Column('uuid') siteId: string
  @Column('text') identity: string
  @Column('text') name: string
  @Column('text') market: string
  @Column('text', { default: 'pending' }) status: Review
  @Column('text', { default: '' }) note: string
  @Column('timestamptz') lastSeen: Date
  @Column('text', { nullable: true, select: false }) hunterDomain: string | null
  @Column('text', { nullable: true, select: false }) hunterSnapshot: string | null
  @Column('timestamptz', { nullable: true, select: false }) searchedAt: Date | null
  @Column('uuid', { nullable: true, select: false }) crmAccountId: string | null
  @Column('timestamptz', { nullable: true }) crmJoinedAt: Date | null
}

@Entity('growth_prospect_evidence')
@Index('ix_prospect_evidence_run', ['runId', 'prospectId'])
@Index('ix_prospect_evidence_company', ['prospectId', 'createTime'])
export class ProspectEvidence extends BaseEntity {
  @Column('uuid') runId: string
  @Column('uuid') prospectId: string
  @Column('text') source: Source
  @Column('jsonb') signal: Signal
}

@Entity('growth_prospect_hunter_job')
@Index('ix_hunter_prospect', ['prospectId', 'createTime'])
@Index('ix_hunter_budget', ['createTime'])
export class HunterJob extends BaseEntity {
  @Column('uuid') operatorId: string
  @Column('uuid') siteId: string
  @Column('uuid') prospectId: string
  @Column('text') domain: string
  @Column('uuid', { nullable: true }) candidateId: string | null
  @Column('text') state: 'queued' | 'running' | 'done' | 'failed'
  @Column('integer') reserved: number
  @Column('integer', { nullable: true }) spent: number | null
  @Column('text', { default: '' }) message: string
}
