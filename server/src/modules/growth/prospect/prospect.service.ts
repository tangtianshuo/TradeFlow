/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 获客权限、可选商品、配额预留、站点查询与人工审核
 */
import { Injectable } from '@nestjs/common'
import { DataSource, In } from 'typeorm'

import { latestEvidence } from './latest-evidence'
import { ProspectSources, reservation } from './prospect-sources'
import type { PoolDto, ReviewDto, RunDto, SitePageDto } from './prospect.dto'
import { Prospect, ProspectEvidence, ProspectRun } from './prospect.entity'
import { businessError } from '../../../common/exceptions/business-error'
import { OutboxService } from '../../../worker/outbox.service'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PIM_PRODUCT_STATUS } from '../../pim/pim.constants'
import { PermissionService } from '../../system/permission.service'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { GROWTH_OUTBOX_TASKS } from '../growth.constants'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'

@Injectable()
export class ProspectService {
  constructor(
    private readonly db: DataSource,
    private readonly scope: SiteScopeService,
    private readonly permissions: PermissionService,
    private readonly outbox: OutboxService,
    private readonly sources: ProspectSources,
  ) {}

  async options(user: string) {
    const ctx = await this.scope.getScopeContext(user)
    const allowed = ctx.hasValidScope ? ctx.allowedSiteIds : []
    const sites = await this.db.getRepository(CmsSiteEntity).find({
      select: { id: true, name: true },
      where: allowed === 'ALL' ? {} : { id: In(allowed) },
      order: { name: 'ASC' },
    })
    const products = await this.products(sites.map(s => s.id))
    return {
      sites,
      products,
      tavily: await this.sources.options('tavily'),
      importyeti: await this.sources.options('importyeti'),
    }
  }

  private async products(sites: string[], id?: string) {
    if (!sites.length) return []
    const qb = this.db
      .getRepository(PimSiteProductEntity)
      .createQueryBuilder('sp')
      .innerJoin(PimProductEntity, 'p', 'p.id = sp.productId AND p.status = :active', {
        active: PIM_PRODUCT_STATUS.ACTIVE,
      })
      .select('sp.siteId', 'siteId')
      .addSelect('p.id', 'id')
      .addSelect('p.spuCode', 'code')
      .addSelect(
        `COALESCE(sp.overrideTitleI18n ->> 'en', p.nameI18n ->> 'en', p.nameI18n ->> 'zh', p.spuCode)`,
        'title',
      )
      .where('sp.siteId IN (:...sites) AND sp.isPublished = true', { sites })
    if (id) qb.andWhere('p.id = :id', { id })
    return qb.orderBy('p.spuCode').getRawMany<{ siteId: string, id: string, code: string, title: string }>()
  }

  async assertAccess(user: string, siteId: string, extra: string[]) {
    await this.scope.assertSiteAccess(user, siteId)
    const codes = await this.permissions.getUserPermissionCodes(user)
    if (
      ![P.PROSPECT_QUERY, ...extra].every(code => codes.includes(code))
      || !(await this.db.getRepository(CmsSiteEntity).existsBy({ id: siteId }))
    )
      throw businessError('站点不存在或无此操作权限', { status: 403 })
  }

  async validateRun(user: string, q: RunDto) {
    const extra: string[] = [P.PROSPECT_RUN]
    if (q.source === 'importyeti') extra.push(P.PROSPECT_IMPORT)
    await this.assertAccess(user, q.siteId, extra)
    if (!(await this.sources.options(q.source)).enabled) throw businessError('未配置数据源或每日额度已关闭')
    if (!q.productId) return ''
    const [product] = await this.products([q.siteId], q.productId)
    if (!product) throw businessError('请选择当前站点已上架的在售商品')
    return product.code + ' · ' + product.title
  }

  async create(user: string, q: RunDto) {
    const product = await this.validateRun(user, q)
    let reserved: number
    try {
      reserved = reservation(q)
    }
    catch (e) {
      throw businessError((e as Error).message)
    }
    return this.db.transaction(async (m) => {
      // 同一供应商的额度检查与写入串行，网络请求留在事务外。
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['prospect:' + q.source])
      const runs = m.getRepository(ProspectRun)
      const existing = await runs.findOneBy({ id: q.requestId })
      if (existing) {
        if (existing.siteId !== q.siteId || existing.operatorId !== user || existing.source !== q.source)
          throw businessError('请求标识冲突，请重新提交')
        return existing.id
      }
      if (reserved) {
        const [usage] = await m.query<{ used: string }[]>(
          `SELECT COALESCE(sum(COALESCE(spent,reserved)),0) AS used
 FROM growth_prospect_run WHERE source=$1 AND create_time >= date_trunc('day',now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai'`,
          [q.source],
        )
        if (Number(usage.used) + reserved > this.sources.daily(q.source) * 10)
          throw businessError('超过该来源今日点数上限，含排队与未对账任务')
      }
      await runs.insert({
        id: q.requestId,
        operatorId: user,
        siteId: q.siteId,
        input: q,
        product,
        source: q.source,
        state: 'queued',
        reserved,
        spent: reserved ? null : 0,
      })
      await this.outbox.enqueue(
        {
          taskType: GROWTH_OUTBOX_TASKS.PROSPECT_RUN,
          idempotencyKey: 'prospect:' + q.requestId,
          connectionKey: 'prospect:' + q.source,
          isOutbound: true,
          maxAttempts: 1,
          payload: { runId: q.requestId },
        },
        m,
      )
      return q.requestId
    })
  }

  async runs(user: string, q: SitePageDto) {
    await this.scope.assertSiteAccess(user, q.siteId)
    const [list, total] = await this.db
      .getRepository(ProspectRun)
      .findAndCount({
        where: { siteId: q.siteId },
        order: { createTime: 'DESC' },
        take: q.pageSize,
        skip: (q.pageNo - 1) * q.pageSize,
      })
    return { list, total }
  }

  async pool(user: string, q: PoolDto) {
    await this.scope.assertSiteAccess(user, q.siteId)
    const qb = this.db
      .getRepository(Prospect)
      .createQueryBuilder('p')
      .where('p.siteId=:site', { site: q.siteId })
    if (q.keyword?.trim()) qb.andWhere('p.name ILIKE :term', { term: '%' + q.keyword.trim() + '%' })
    const evidence = this.db.getRepository(ProspectEvidence)
    const eq = evidence.createQueryBuilder('e').select('e.prospectId')
    if (q.runId) eq.andWhere('e.runId=:runId', { runId: q.runId })
    if (q.source) eq.andWhere('e.source=:source', { source: q.source })
    if (q.role) eq.andWhere('e.signal ->> \'role\' = :role', { role: q.role })
    if (q.runId || q.source || q.role) qb.andWhere('p.id IN (' + eq.getQuery() + ')').setParameters(eq.getParameters())
    const counts = await qb
      .clone()
      .select('p.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      .groupBy('p.status')
      .getRawMany<{ status: string, count: number }>()
    if (q.status) qb.andWhere('p.status=:status', { status: q.status })
    const [rows, total] = await qb
      .orderBy('p.lastSeen', 'DESC')
      .addOrderBy('p.name', 'ASC')
      .addOrderBy('p.id', 'ASC')
      .take(q.pageSize)
      .skip((q.pageNo - 1) * q.pageSize)
      .getManyAndCount()
    const latest = rows.length
      ? await eq
          .select('e')
          .andWhere('e.prospectId IN (:...ids)', { ids: rows.map(r => r.id) })
          .distinctOn(['e.prospectId'])
          .orderBy('e.prospectId')
          .addOrderBy('e.createTime', 'DESC')
          .addOrderBy('e.signal ->> \'published\'', 'DESC')
          .getMany()
      : []
    return {
      list: rows.map(row => ({ ...row, latest: latest.find(e => e.prospectId === row.id) })),
      total,
      counts: Object.fromEntries(counts.map(c => [c.status, c.count])),
    }
  }

  private async company(user: string, id: string) {
    const company = await this.db.getRepository(Prospect).findOneBy({ id })
    if (!company) throw businessError('企业不存在')
    await this.scope.assertSiteAccess(user, company.siteId)
    return company
  }

  async detail(user: string, id: string) {
    const company = await this.company(user, id)
    const repo = this.db.getRepository(ProspectEvidence)
    const query = repo.createQueryBuilder('e')
      .innerJoin(ProspectRun, 'r', 'r.id=e.runId AND r.siteId=:site', { site: company.siteId })
      .select('e.signal', 'signal')
      .addSelect('e.source', 'source')
      .addSelect('r.product', 'product')
      .addSelect('r.input ->> \'term\'', 'term')
      .addSelect('e.id', 'id')
      .where('e.prospectId=:id', { id })
    const evidence = await latestEvidence(repo, query, 100)
    return { company, evidence }
  }

  async review(user: string, id: string, q: ReviewDto) {
    const company = await this.company(user, id)
    await this.assertAccess(user, company.siteId, [P.PROSPECT_REVIEW])
    await this.db
      .getRepository(Prospect)
      .update({ id, siteId: company.siteId }, { status: q.status, note: q.note.trim() })
  }
}
