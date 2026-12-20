/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: Hunter 预算、任务领取和加密候选快照管理
 */
import { Injectable } from '@nestjs/common'
import { DataSource, type EntityManager, In, IsNull, MoreThan } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import { OutboxService } from '../../../worker/outbox.service'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { CrmContactSuppressionEntity } from '../../crm/entities/crm-contact-suppression.entity'
import { MailSuppressionListEntity } from '../../mail/entities/mail-suppression-list.entity'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'
import { HunterClient, HunterFailure, corporateDomain, eligible, type Person } from './hunter.client'
import type { HunterDto } from './prospect.dto'
import { HunterJob, Prospect } from './prospect.entity'
import { ProspectService } from './prospect.service'

export function prospectQuery(m: EntityManager, id: string) {
  return m
    .getRepository(Prospect)
    .createQueryBuilder('p')
    .addSelect(['p.hunterDomain', 'p.hunterSnapshot', 'p.searchedAt', 'p.crmAccountId'])
    .where('p.id=:id', { id })
}
export async function blocked(m: EntityManager, emails: string[]) {
  if (!emails.length) return new Set<string>()
  const mail = await m
    .getRepository(MailSuppressionListEntity)
    .find({ select: { email: true }, where: { email: In(emails) } })
  const crm = await m.getRepository(CrmContactSuppressionEntity).find({
    select: { email: true },
    where: [
      { email: In(emails), expiresAt: IsNull() },
      { email: In(emails), expiresAt: MoreThan(new Date()) },
    ],
  })
  return new Set([...mail, ...crm].map(r => r.email))
}

function interrupted(job: HunterJob) {
  return job.state === 'running' && Date.now() - job.updateTime.getTime() > 180000
}

@Injectable()
export class HunterService implements OutboxTaskHandler {
  readonly taskType = 'growth.prospect.hunter'
  constructor(
    private readonly db: DataSource,
    private readonly prospects: ProspectService,
    private readonly client: HunterClient,
    private readonly crypto: CredentialsCryptoService,
    private readonly outbox: OutboxService,
  ) {}

  private people(p: Prospect): Person[] {
    if (!p.hunterSnapshot) return []
    return JSON.parse(this.crypto.decrypt(p.hunterSnapshot)) as Person[]
  }

  private async access(user: string, id: string) {
    const p = await prospectQuery(this.db.manager, id).getOne()
    if (!p) throw businessError('潜客不存在')
    await this.prospects.assertAccess(user, p.siteId, [P.PROSPECT_HUNTER])
    return p
  }

  async view(user: string, id: string) {
    const p = await this.access(user, id)
    const latest = await this.db
      .getRepository(HunterJob)
      .findOne({ where: { prospectId: id }, order: { createTime: 'DESC' } })
    const people = this.people(p)
    const suppressed = await blocked(
      this.db.manager,
      people.map(c => c.email),
    )
    return {
      enabled: await this.client.enabled(),
      daily: this.client.daily,
      domain: p.hunterDomain,
      searchedAt: p.searchedAt,
      latest: latest
        ? {
            id: latest.id,
            state: interrupted(latest) ? 'failed' : latest.state,
            message: interrupted(latest) ? '任务已超时，请先核账再手动提交' : latest.message,
            spent: latest.spent,
            reserved: latest.reserved,
            updated: latest.updateTime,
          }
        : null,
      people: people.map(c => ({
        ...c,
        blocked: suppressed.has(c.email),
        eligible: eligible(c) && !suppressed.has(c.email),
      })),
    }
  }

  async enqueue(user: string, id: string, q: HunterDto) {
    const p = await this.access(user, id)
    if (!await this.client.enabled()) throw businessError('请先配置 Hunter 密钥及额度')
    if (!q.confirmSpend) throw businessError('请先确认 Hunter 点数消耗')
    const domain = corporateDomain(q.domain)
    const reserved = q.candidateId ? 5 : 10
    return this.db.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(hashtext(\'growth:hunter\'))')
      const jobs = m.getRepository(HunterJob)
      const prior = await jobs.findOneBy({ id: q.requestId })
      if (prior) {
        if (
          prior.operatorId !== user
          || prior.prospectId !== id
          || prior.domain !== domain
          || prior.candidateId !== (q.candidateId ?? null)
        )
          throw businessError('请求标识冲突，请重新提交')
        return prior.id
      }
      const current = await prospectQuery(m, id).setLock('pessimistic_write').getOneOrFail()
      if (current.status === 'ignored') throw businessError('请先恢复已忽略的潜客')
      const active = await jobs.findOneBy({ prospectId: id, state: In(['queued', 'running']) })
      if (active) {
        if (!interrupted(active)) throw businessError('已有 Hunter 任务，请等待完成或核对队列')
        await jobs.update(active.id, { state: 'failed', message: '任务已中断，待核账' })
      }
      if (q.candidateId) {
        const person = this.people(current).find(c => c.id === q.candidateId)
        if (!person || domain !== current.hunterDomain) throw businessError('候选已变化，请刷新')
        if (eligible(person)) throw businessError('验证仍有效，无需重复扣点')
        if ((await blocked(m, [person.email])).size) throw businessError('邮箱已受抑制')
      }
      else if (
        current.hunterDomain === domain
        && current.searchedAt
        && Date.now() - current.searchedAt.getTime() < 86400000
      ) {
        throw businessError('24 小时内已查询该域名，请使用现有结果')
      }
      const [usage] = await m.query<
        { used: string }[]
      >(`SELECT COALESCE(SUM(COALESCE(spent,reserved)),0) AS used FROM growth_prospect_hunter_job
 WHERE create_time >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai'`)
      if (Number(usage.used) + reserved > this.client.daily * 10)
        throw businessError('Hunter 今日点数不足，含排队与待核对用量')
      await jobs.insert({
        id: q.requestId,
        operatorId: user,
        siteId: p.siteId,
        prospectId: id,
        domain,
        candidateId: q.candidateId ?? null,
        state: 'queued',
        reserved,
        spent: null,
      })
      await this.outbox.enqueue(
        {
          taskType: this.taskType,
          payload: { jobId: q.requestId },
          idempotencyKey: 'hunter:' + q.requestId,
          connectionKey: 'growth:hunter',
          maxAttempts: 1,
          isOutbound: true,
        },
        m,
      )
      return q.requestId
    })
  }

  async personForImport(m: EntityManager, p: Prospect, candidateId: string, domain: string) {
    const person = this.people(p).find(c => c.id === candidateId)
    if (!person || domain !== p.hunterDomain || !eligible(person))
      throw businessError('请选择当前域名下验证有效的采购联系人')
    if ((await blocked(m, [person.email])).size) throw businessError('该邮箱已被抑制，无法入库')
    return person
  }

  markJoined(p: Prospect, id: string) {
    return this.crypto.encrypt(
      JSON.stringify(this.people(p).map(c => (c.id === id ? { ...c, joined: true } : c))),
    )
  }

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const id = task.payload.jobId
    if (typeof id !== 'string') throw new Error('缺少 Hunter 任务编号')
    const repo = this.db.getRepository(HunterJob)
    const claim = await repo.update({ id, state: 'queued' }, { state: 'running' })
    if (!claim.affected) {
      const old = await repo.findOneBy({ id })
      return old?.state === 'done'
        ? { outcome: 'succeeded' }
        : { outcome: 'unknown', reason: 'Hunter 已领取，请人工核账，禁止重放' }
    }
    const job = await repo.findOneByOrFail({ id })
    let spent: number | null = 0
    try {
      const p = await this.access(job.operatorId, job.prospectId)
      const day = (d: Date) => Math.floor((d.getTime() + 8 * 3600000) / 86400000)
      if (
        day(job.createTime) !== day(new Date())
        || p.siteId !== job.siteId
        || p.status === 'ignored'
        || !await this.client.enabled()
      )
        throw new HunterFailure('任务跨日、潜客不可用或 Hunter 已停用')
      const people = this.people(p)
      let result: Person[]
      let message: string
      if (job.candidateId) {
        const person = people.find(c => c.id === job.candidateId)
        if (!person || p.hunterDomain !== job.domain || (await blocked(this.db.manager, [person.email])).size)
          throw new HunterFailure('候选失效或邮箱受抑制')
        spent = null
        const verified = await this.client.verify(person)
        result = people.map(c => (c.id === person.id ? verified : c))
        spent = 5
        message = '验证完成'
      }
      else {
        spent = null
        const search = await this.client.search(job.domain)
        spent = search.spent
        result = search.people.map((c) => {
          const old = people.find(prev => prev.email === c.email)
          return old
            ? { ...c, id: old.id, status: old.status, verifiedOn: old.verifiedOn, joined: old.joined }
            : c
        })
        message = result.length
          ? `找到 ${result.length} 位采购相关候选`
          : '未找到符合岗位与域名要求的个人工作邮箱'
      }
      await this.db.transaction(async (m) => {
        const locked = await prospectQuery(m, p.id).setLock('pessimistic_write').getOneOrFail()
        if (locked.status === 'ignored' || locked.hunterSnapshot !== p.hunterSnapshot)
          throw new HunterFailure('潜客已变化，结果未覆盖')
        await m.update(Prospect, p.id, {
          hunterSnapshot: this.crypto.encrypt(JSON.stringify(result)),
          hunterDomain: job.domain,
          searchedAt: job.candidateId ? p.searchedAt : new Date(),
        })
        const saved = await m.update(HunterJob, { id, state: 'running' }, { state: 'done', message, spent })
        if (!saved.affected) throw new HunterFailure('该任务已过期，请核对账单')
      })
      return { outcome: 'succeeded', result: { jobId: id } }
    }
    catch (error) {
      const message
        = error instanceof HunterFailure
          ? error.message
          : spent === 0
            ? '未执行，请检查岗位授权与配置'
            : 'Hunter 请求或保存失败，请核对账单'
      await repo.update(id, { state: 'failed', message, spent })
      if (spent === null) return { outcome: 'unknown', reason: message }
      throw new Error(message)
    }
  }
}
