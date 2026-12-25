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
import { isIP } from 'node:net'
import type { DataSource, Repository } from 'typeorm'

import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import { isForbiddenIpAddress } from '../../../common/utils/ip-safety'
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

export { isForbiddenIpAddress }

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
