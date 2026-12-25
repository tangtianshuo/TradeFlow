/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 域名与证书探测处理器（cms.domain.verify）：通过 dns.promises 与 tls.connect 探测并回写域名状态（含内网/元数据 SSRF 防护）
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import * as dns from 'node:dns/promises'
import * as tls from 'node:tls'
import type { Repository } from 'typeorm'

import { isForbiddenIpAddress } from '../../../common/utils/ip-safety'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import {
  CMS_DNS_STATUS,
  CMS_OUTBOX_TASKS,
  CMS_TLS_EXPIRING_THRESHOLD_DAYS,
  CMS_TLS_STATUS,
} from '../cms.constants'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'

const PROBE_TIMEOUT_MS = 5000

export interface DnsProbeResult {
  resolved: boolean
  records: string[]
  error?: string
}

export interface TlsProbeResult {
  status: number
  expiresAt: Date | null
  error?: string
}

@Injectable()
export class CmsDomainVerifyHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(CmsDomainVerifyHandler.name)
  readonly taskType = CMS_OUTBOX_TASKS.DOMAIN_VERIFY

  constructor(
    @InjectRepository(CmsSiteDomainEntity)
    private readonly domainRepository: Repository<CmsSiteDomainEntity>,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const domainId = typeof task.payload.domainId === 'string' ? task.payload.domainId : ''
    if (!domainId)
      throw new Error('域名探测任务缺少 domainId')

    const domain = await this.domainRepository.findOne({ where: { id: domainId } })
    if (!domain) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, reason: '域名记录不存在或已解绑' },
      }
    }

    const dnsResult = await this.probeDns(domain.host)
    domain.dnsStatus = dnsResult.resolved ? CMS_DNS_STATUS.VERIFIED : CMS_DNS_STATUS.FAILED

    let tlsResult: TlsProbeResult
    if (dnsResult.resolved) {
      tlsResult = await this.probeTls(domain.host)
    }
    else {
      tlsResult = {
        status: CMS_TLS_STATUS.UNISSUED,
        expiresAt: null,
        error: dnsResult.error ?? 'DNS 解析未就绪，跳过 TLS 握手探测',
      }
    }

    domain.tlsStatus = tlsResult.status
    domain.tlsExpiresAt = tlsResult.expiresAt
    domain.lastCheckedAt = new Date()
    domain.lastCheckError = dnsResult.error ?? tlsResult.error ?? null

    await this.domainRepository.save(domain)

    this.logger.log(
      `域名探测完成 [host=${domain.host}, dnsStatus=${domain.dnsStatus}, tlsStatus=${domain.tlsStatus}]`,
    )

    return {
      outcome: 'succeeded',
      result: {
        domainId: domain.id,
        host: domain.host,
        dnsStatus: domain.dnsStatus,
        tlsStatus: domain.tlsStatus,
        tlsExpiresAt: domain.tlsExpiresAt?.toISOString() ?? null,
        records: dnsResult.records,
      },
    }
  }

  /** 使用 dns.promises 探测域名 A / AAAA / CNAME 解析，并拦截解析至内网/环回/元数据的地址 */
  async probeDns(host: string): Promise<DnsProbeResult> {
    const errors: string[] = []
    const records: string[] = []
    const ipAddresses: string[] = []

    try {
      const cnameRecords = await dns.resolveCname(host)
      records.push(...cnameRecords)
    }
    catch (err) {
      errors.push(err instanceof Error ? err.message : String(err))
    }

    try {
      const aRecords = await dns.resolve4(host)
      records.push(...aRecords)
      ipAddresses.push(...aRecords)
    }
    catch (err) {
      errors.push(err instanceof Error ? err.message : String(err))
    }

    try {
      const aaaaRecords = await dns.resolve6(host)
      records.push(...aaaaRecords)
      ipAddresses.push(...aaaaRecords)
    }
    catch (err) {
      errors.push(err instanceof Error ? err.message : String(err))
    }

    for (const ip of ipAddresses) {
      if (isForbiddenIpAddress(ip)) {
        return {
          resolved: false,
          records: [],
          error: `域名解析命中禁止探测的内网或保留地址：${ip}`,
        }
      }
    }

    if (records.length > 0)
      return { resolved: true, records: [...new Set(records)] }

    return {
      resolved: false,
      records: [],
      error: `DNS 解析失败：${errors[0] ?? '无有效解析记录'}`,
    }
  }

  /** 校验目标域名最终解析 IP 非内网/保留网段后，使用 tls.connect 探测 443 端口证书状态与到期时间 */
  async probeTls(host: string): Promise<TlsProbeResult> {
    let targetIp: string
    try {
      const lookedUp = await dns.lookup(host, { all: true })
      if (!lookedUp || lookedUp.length === 0) {
        return {
          status: CMS_TLS_STATUS.ERROR,
          expiresAt: null,
          error: `域名未能解析出可连接的公网地址：${host}`,
        }
      }
      for (const item of lookedUp) {
        if (isForbiddenIpAddress(item.address)) {
          return {
            status: CMS_TLS_STATUS.ERROR,
            expiresAt: null,
            error: `域名解析命中禁止探测的内网或保留地址：${item.address}`,
          }
        }
      }
      targetIp = lookedUp[0].address
    }
    catch (err) {
      return {
        status: CMS_TLS_STATUS.ERROR,
        expiresAt: null,
        error: `TLS 握手前域名解析失败：${err instanceof Error ? err.message : String(err)}`,
      }
    }

    return new Promise((resolve) => {
      let settled = false
      const socket = tls.connect({
        host: targetIp,
        port: 443,
        servername: host,
        rejectUnauthorized: false,
      })

      const finish = (result: TlsProbeResult) => {
        if (settled)
          return
        settled = true
        socket.destroy()
        resolve(result)
      }

      socket.setTimeout(PROBE_TIMEOUT_MS)

      socket.once('secureConnect', () => {
        const cert = socket.getPeerCertificate()
        if (!cert?.valid_to) {
          finish({
            status: CMS_TLS_STATUS.ERROR,
            expiresAt: null,
            error: '未获取到有效的 TLS 证书信息',
          })
          return
        }

        const expiresAt = new Date(cert.valid_to)
        if (Number.isNaN(expiresAt.getTime())) {
          finish({
            status: CMS_TLS_STATUS.ERROR,
            expiresAt: null,
            error: `无法解析 TLS 证书到期时间：${cert.valid_to}`,
          })
          return
        }

        const nowMs = Date.now()
        const thresholdMs = CMS_TLS_EXPIRING_THRESHOLD_DAYS * 24 * 60 * 60 * 1000
        if (expiresAt.getTime() <= nowMs) {
          finish({
            status: CMS_TLS_STATUS.ERROR,
            expiresAt,
            error: `TLS 证书已过期（${expiresAt.toISOString()}）`,
          })
          return
        }

        if (expiresAt.getTime() - nowMs <= thresholdMs) {
          finish({
            status: CMS_TLS_STATUS.EXPIRING,
            expiresAt,
          })
          return
        }

        finish({
          status: CMS_TLS_STATUS.VALID,
          expiresAt,
        })
      })

      socket.once('timeout', () => {
        finish({
          status: CMS_TLS_STATUS.ERROR,
          expiresAt: null,
          error: `TLS 握手超时（>${PROBE_TIMEOUT_MS}ms）`,
        })
      })

      socket.once('error', (err: Error) => {
        finish({
          status: CMS_TLS_STATUS.ERROR,
          expiresAt: null,
          error: `TLS 连接失败：${err.message}`,
        })
      })
    })
  }
}
