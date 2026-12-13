/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 远程图片安全拉取处理器（pim.media.fetch）：防 SSRF、15s 超时、10MB 上限、魔数校验与存储回填
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { createHash } from 'node:crypto'
import * as dns from 'node:dns/promises'
import { isIP, isIPv4, isIPv6 } from 'node:net'
import type { DataSource, Repository } from 'typeorm'

import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { PimMediaTaskEntity } from '../entities/pim-media-task.entity'
import { PimSkuEntity } from '../entities/pim-sku.entity'
import {
  PIM_MEDIA_FETCH_TASK_TYPE,
  PIM_MEDIA_STORAGE_PREFIX,
  PIM_MEDIA_TASK_STATUS,
} from '../pim.constants'
import { detectImageMimeByMagicBytes } from '../pim.utils'

/** 单张图片下载超时（15 秒） */
export const MEDIA_FETCH_TIMEOUT_MS = 15_000
/** 单张图片最大体积（10 MB） */
export const MEDIA_FETCH_MAX_BYTES = 10 * 1024 * 1024
/** 最大允许重定向次数 */
const MAX_REDIRECTS = 3

class NonRetryableMediaError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NonRetryableMediaError'
  }
}

/** 校验 IPv4 是否为内网、环回、链路本地或保留网段 */
function isForbiddenIpv4(ip: string): boolean {
  const parts = ip.split('.').map(part => Number(part))
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255))
    return true

  const [a, b] = parts
  if (a === 0)
    return true
  if (a === 10)
    return true
  if (a === 100 && b >= 64 && b <= 127)
    return true
  if (a === 127)
    return true
  if (a === 169 && b === 254)
    return true
  if (a === 172 && b >= 16 && b <= 31)
    return true
  if (a === 192 && b === 168)
    return true
  if (a >= 224)
    return true

  return false
}

/** 将 IPv6 字符串展开为 8 个 16 位整数；非法格式返回 null */
function parseIpv6Groups(rawIp: string): number[] | null {
  const zoneIndex = rawIp.indexOf('%')
  const ip = zoneIndex >= 0 ? rawIp.slice(0, zoneIndex) : rawIp
  if (!isIPv6(ip))
    return null

  const halves = ip.split('::')
  if (halves.length > 2)
    return null

  const parseSegmentList = (segmentStr: string): number[] | null => {
    if (!segmentStr)
      return []
    const tokens = segmentStr.split(':')
    const result: number[] = []
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (token.includes('.')) {
        if (i !== tokens.length - 1 || !isIPv4(token))
          return null
        const octets = token.split('.').map(Number)
        result.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3])
      }
      else {
        const num = Number.parseInt(token, 16)
        if (!Number.isInteger(num) || num < 0 || num > 0xffff)
          return null
        result.push(num)
      }
    }
    return result
  }

  const head = parseSegmentList(halves[0])
  if (!head)
    return null

  if (halves.length === 1)
    return head.length === 8 ? head : null

  const tail = parseSegmentList(halves[1])
  if (!tail)
    return null

  const missing = 8 - head.length - tail.length
  if (missing < 1)
    return null

  return [...head, ...new Array<number>(missing).fill(0), ...tail]
}

/** 校验 IP 地址（IPv4/IPv6/IPv4-mapped IPv6）是否属于禁止访问范围 */
export function isForbiddenIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '')
  if (isIPv4(ip))
    return isForbiddenIpv4(ip)

  const groups = parseIpv6Groups(ip)
  if (!groups)
    return true

  // 未指定地址 :: 与环回地址 ::1
  const allZeroPrefix = groups.slice(0, 7).every(g => g === 0)
  if (allZeroPrefix && (groups[7] === 0 || groups[7] === 1))
    return true

  // IPv4-mapped IPv6 (::ffff:a.b.c.d)
  const isIpv4Mapped
    = groups[0] === 0
      && groups[1] === 0
      && groups[2] === 0
      && groups[3] === 0
      && groups[4] === 0
      && groups[5] === 0xffff
  if (isIpv4Mapped) {
    const ipv4 = [
      (groups[6] >> 8) & 0xff,
      groups[6] & 0xff,
      (groups[7] >> 8) & 0xff,
      groups[7] & 0xff,
    ].join('.')
    return isForbiddenIpv4(ipv4)
  }

  // 链路本地 fe80::/10
  if ((groups[0] & 0xffc0) === 0xfe80)
    return true

  // 唯一本地私有地址 fc00::/7
  if ((groups[0] & 0xfe00) === 0xfc00)
    return true

  // 组播 ff00::/8
  if ((groups[0] & 0xff00) === 0xff00)
    return true

  return false
}

@Injectable()
export class PimMediaFetchHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(PimMediaFetchHandler.name)
  readonly taskType = PIM_MEDIA_FETCH_TASK_TYPE

  constructor(
    @InjectRepository(PimMediaTaskEntity)
    private readonly mediaTaskRepository: Repository<PimMediaTaskEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @Inject(STORAGE_SERVICE)
    private readonly storageService: StorageService,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const mediaTaskId = typeof task.payload.mediaTaskId === 'string' ? task.payload.mediaTaskId : ''
    const skuId = typeof task.payload.skuId === 'string' ? task.payload.skuId : ''
    const sourceUrl = typeof task.payload.sourceUrl === 'string' ? task.payload.sourceUrl : ''

    if (!mediaTaskId || !skuId || !sourceUrl)
      throw new NonRetryableMediaError('图片任务载荷缺少必要字段')

    const mediaTask = await this.mediaTaskRepository.findOne({ where: { id: mediaTaskId } })
    if (mediaTask?.status === PIM_MEDIA_TASK_STATUS.SUCCEEDED && mediaTask.targetStorageKey) {
      return {
        outcome: 'succeeded',
        result: { storageKey: mediaTask.targetStorageKey, deduplicated: true },
      }
    }

    if (mediaTask) {
      mediaTask.status = PIM_MEDIA_TASK_STATUS.PROCESSING
      await this.mediaTaskRepository.save(mediaTask)
    }

    try {
      const buffer = await this.downloadAndValidate(sourceUrl)
      const detected = detectImageMimeByMagicBytes(buffer)
      if (!detected)
        throw new NonRetryableMediaError('图片文件魔数校验失败：仅支持 JPEG、PNG、WebP、GIF')

      const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 32)
      const storageKey = `${PIM_MEDIA_STORAGE_PREFIX}/${skuId}/${hash}.${detected.ext}`

      await this.storageService.putObject(storageKey, buffer, {
        contentType: detected.mime,
      })

      await this.dataSource.transaction(async (manager) => {
        const mediaRepo = manager.getRepository(PimMediaTaskEntity)
        const skuRepo = manager.getRepository(PimSkuEntity)

        if (mediaTask) {
          mediaTask.status = PIM_MEDIA_TASK_STATUS.SUCCEEDED
          mediaTask.targetStorageKey = storageKey
          mediaTask.lastError = null
          await mediaRepo.save(mediaTask)
        }

        const sku = await skuRepo.findOne({ where: { id: skuId }, lock: { mode: 'pessimistic_write' } })
        if (sku) {
          // 行锁串行化同 SKU 的并行回填：读到的一定是上一个事务提交后的最新图片数组，
          // 避免并行任务旧数组互相覆盖丢图
          const images = Array.isArray(sku.images) ? [...sku.images] : []
          const replaced = images.map(item => (item === sourceUrl ? storageKey : item))
          if (!replaced.includes(storageKey))
            replaced.push(storageKey)
          sku.images = [...new Set(replaced)]
          await skuRepo.save(sku)
        }
      })

      return {
        outcome: 'succeeded',
        result: {
          storageKey,
          mime: detected.mime,
          size: buffer.length,
        },
      }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      const isTerminal = err instanceof NonRetryableMediaError || task.attempts + 1 >= task.maxAttempts

      if (mediaTask) {
        mediaTask.lastError = message
        mediaTask.status = isTerminal
          ? PIM_MEDIA_TASK_STATUS.FAILED
          : PIM_MEDIA_TASK_STATUS.PENDING
        await this.mediaTaskRepository.save(mediaTask)
      }

      this.logger.warn(`图片转存失败 [mediaTaskId=${mediaTaskId}]：${message}`)
      throw err
    }
  }

  /** 校验 URL 协议与 DNS 解析防 SSRF */
  async assertSafeRemoteUrl(rawUrl: string): Promise<URL> {
    let parsed: URL
    try {
      parsed = new URL(rawUrl.trim())
    }
    catch {
      throw new NonRetryableMediaError(`无效的远程图片 URL：${rawUrl}`)
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
      throw new NonRetryableMediaError(`不允许的 URL 协议：${parsed.protocol}`)

    if (parsed.username || parsed.password)
      throw new NonRetryableMediaError('不允许携带认证信息的图片 URL')

    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    if (!hostname)
      throw new NonRetryableMediaError('图片 URL 缺少主机名')

    if (hostname === 'localhost' || hostname.endsWith('.localhost'))
      throw new NonRetryableMediaError(`禁止访问本地主机地址：${hostname}`)

    if (isIP(hostname) !== 0) {
      if (isForbiddenIpAddress(hostname))
        throw new NonRetryableMediaError(`禁止访问内网或保留 IP：${hostname}`)
      return parsed
    }

    const records = await dns.lookup(hostname, { all: true })
    if (!records || records.length === 0)
      throw new Error(`域名解析无结果：${hostname}`)

    for (const record of records) {
      if (isForbiddenIpAddress(record.address))
        throw new NonRetryableMediaError(`域名解析命中内网或保留 IP：${record.address}`)
    }

    return parsed
  }

  private async downloadAndValidate(initialUrl: string): Promise<Buffer> {
    let currentUrl = initialUrl

    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
      await this.assertSafeRemoteUrl(currentUrl)

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), MEDIA_FETCH_TIMEOUT_MS)

      try {
        const response = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'TradeFlow-PIM-MediaFetcher/1.0',
          },
        })

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location')
          if (!location)
            throw new NonRetryableMediaError(`重定向响应缺少 Location 头（HTTP ${response.status}）`)
          if (redirectCount >= MAX_REDIRECTS)
            throw new NonRetryableMediaError('图片下载重定向次数超过上限')
          currentUrl = new URL(location, currentUrl).toString()
          continue
        }

        if (!response.ok)
          throw new Error(`图片下载失败：HTTP ${response.status}`)

        const contentLengthHeader = response.headers.get('content-length')
        if (contentLengthHeader) {
          const declaredSize = Number(contentLengthHeader)
          if (Number.isFinite(declaredSize) && declaredSize > MEDIA_FETCH_MAX_BYTES)
            throw new NonRetryableMediaError(`图片体积超过 ${MEDIA_FETCH_MAX_BYTES} 字节限制`)
        }

        const buffer = await this.readResponseWithLimit(response)
        if (buffer.length === 0)
          throw new NonRetryableMediaError('下载的图片内容为空')

        return buffer
      }
      finally {
        clearTimeout(timer)
      }
    }

    throw new NonRetryableMediaError('图片下载重定向次数超过上限')
  }

  private async readResponseWithLimit(response: Response): Promise<Buffer> {
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>
      const chunks: Buffer[] = []
      let totalBytes = 0

      try {
        while (true) {
          const chunk = await reader.read()
          if (chunk.done)
            break
          if (chunk.value) {
            totalBytes += chunk.value.byteLength
            if (totalBytes > MEDIA_FETCH_MAX_BYTES)
              throw new NonRetryableMediaError(`图片体积超过 ${MEDIA_FETCH_MAX_BYTES} 字节限制`)
            chunks.push(Buffer.from(chunk.value))
          }
        }
      }
      finally {
        await reader.cancel().catch(() => undefined)
      }

      return Buffer.concat(chunks, totalBytes)
    }

    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > MEDIA_FETCH_MAX_BYTES)
      throw new NonRetryableMediaError(`图片体积超过 ${MEDIA_FETCH_MAX_BYTES} 字节限制`)
    return buffer
  }
}
