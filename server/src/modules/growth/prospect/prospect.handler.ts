/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 执行获客任务，锁定扣费请求并在事务内合并企业和采购证据
 */
import { Injectable } from '@nestjs/common'
import { DataSource, In } from 'typeorm'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { GROWTH_OUTBOX_TASKS } from '../growth.constants'
import { identity, ProspectSources, SourceError, type Discovery } from './prospect-sources'
import { Prospect, ProspectEvidence, ProspectRun } from './prospect.entity'
import { ProspectService } from './prospect.service'

@Injectable()
export class ProspectHandler implements OutboxTaskHandler {
  readonly taskType = GROWTH_OUTBOX_TASKS.PROSPECT_RUN
  constructor(
    private readonly db: DataSource,
    private readonly service: ProspectService,
    private readonly sources: ProspectSources,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const id = task.payload.runId
    if (typeof id !== 'string') throw new Error('获客任务缺少标识')
    const repo = this.db.getRepository(ProspectRun)
    // 租约恢复时禁止第二次调用供应商。
    const claim = await repo.update({ id, state: 'queued' }, { state: 'running' })
    if (!claim.affected) {
      const old = await repo.findOneBy({ id })
      return old?.state === 'done'
        ? { outcome: 'succeeded' }
        : { outcome: 'unknown', reason: '任务已领取或中断，请人工核对来源扣点' }
    }
    const run = await repo.findOneByOrFail({ id })
    let attempted = false
    let spent: number | null = 0
    try {
      await this.service.validateRun(run.operatorId, run.input)
      const day = (d: Date) => Math.floor((d.getTime() + 8 * 3600000) / 86400000)
      if (run.reserved && day(run.createTime) !== day(new Date()))
        throw new SourceError('已跨过预算日，请重新提交')
      attempted = true
      spent = run.reserved ? null : 0
      const result = await this.sources.search(run.input)
      spent = result.spent
      await this.persist(run, result)
      return { outcome: 'succeeded', result: { runId: id, rows: result.rows } }
    }
    catch (e) {
      const error
        = e instanceof SourceError
          ? e.message
          : attempted
            ? '采集或入库失败，请核对来源与点数'
            : '站点、商品、权限或来源配置已失效'
      await repo.update({ id, state: 'running' }, { state: 'failed', error, spent })
      if (spent === null) return { outcome: 'unknown', reason: error }
      throw new Error(error)
    }
  }

  private async persist(run: ProspectRun, result: Discovery) {
    const companies = new Map(result.candidates.map(c => [identity(c), c]))
    await this.db.transaction(async (m) => {
      const siteId = run.siteId
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['prospect-site:' + siteId])
      const repo = m.getRepository(Prospect)
      const existing = await repo.findBy({ siteId, identity: In([...companies.keys()]) })
      const byKey = new Map(existing.map(row => [row.identity, row]))
      const lastSeen = new Date()
      const rows = Array.from(companies, ([key, c]) => {
        const row = byKey.get(key) ?? repo.create({ siteId, identity: key, name: c.name, market: c.market })
        row.lastSeen = lastSeen
        return row
      })
      // 只更新发现时间，避免并行复核时覆盖状态或备注。
      const fresh = rows.filter(row => !row.id)
      if (existing.length) await repo.update({ id: In(existing.map(c => c.id)) }, { lastSeen })
      await repo.save(fresh, { chunk: 200 })
      const index = new Map(rows.map(row => [row.identity, row.id]))
      const evidence = m.getRepository(ProspectEvidence)
      await evidence.save(
        result.candidates.map(c =>
          evidence.create({
            runId: run.id,
            source: run.source,
            prospectId: index.get(identity(c))!,
            signal: c.signal,
          }),
        ),
        { chunk: 200 },
      )
      await m
        .getRepository(ProspectRun)
        .update(run.id, {
          state: 'done',
          rows: result.rows,
          found: rows.length,
          added: fresh.length,
          available: result.available,
          spent: result.spent,
        })
    })
  }
}
