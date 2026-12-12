import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import * as dns from 'node:dns/promises'
import type { DataSource, EntityManager, Repository } from 'typeorm'

jest.mock('node:dns/promises', () => ({
  lookup: jest.fn(),
}))

import type { StorageService } from '../../../common/storage/storage.interface'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import { PimMediaTaskEntity } from '../entities/pim-media-task.entity'
import { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_MEDIA_FETCH_TASK_TYPE, PIM_MEDIA_TASK_STATUS } from '../pim.constants'
import { PimMediaFetchHandler } from './media-fetch.handler'
import { PimMediaService } from './media.service'

interface MockRepo<T extends object> {
  repo: Repository<T>
  create: jest.Mock<(data: Partial<T>) => T>
  save: jest.Mock<(entity: T) => Promise<T>>
  find: jest.Mock<(...args: unknown[]) => Promise<T[]>>
  findOne: jest.Mock<(...args: unknown[]) => Promise<T | null>>
}

function createRepoMock<T extends object>(): MockRepo<T> {
  const create = jest.fn((data: Partial<T>) => ({ ...data }) as T)
  const save = jest.fn((entity: T) => Promise.resolve(entity))
  const find = jest.fn(() => Promise.resolve([] as T[]))
  const findOne = jest.fn(() => Promise.resolve(null as T | null))
  return {
    repo: {
      create,
      save,
      find,
      findOne,
      findAndCount: jest.fn(() => Promise.resolve([[], 0])),
    } as unknown as Repository<T>,
    create,
    save,
    find,
    findOne,
  }
}

describe('PimMediaFetchHandler & PimMediaService', () => {
  let handler: PimMediaFetchHandler
  let mediaService: PimMediaService
  let mediaTaskRepo: MockRepo<PimMediaTaskEntity>
  let txMediaRepo: MockRepo<PimMediaTaskEntity>
  let txSkuRepo: MockRepo<PimSkuEntity>
  let putObjectMock: jest.Mock<(key: string, data: Buffer, options?: unknown) => Promise<unknown>>
  let enqueueMock: jest.Mock<(input: unknown, manager?: EntityManager) => Promise<unknown>>
  let dataSource: DataSource

  beforeEach(() => {
    mediaTaskRepo = createRepoMock<PimMediaTaskEntity>()
    txMediaRepo = createRepoMock<PimMediaTaskEntity>()
    txSkuRepo = createRepoMock<PimSkuEntity>()

    const txManager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === PimMediaTaskEntity)
          return txMediaRepo.repo
        if (entity === PimSkuEntity)
          return txSkuRepo.repo
        return createRepoMock().repo
      }),
    } as unknown as EntityManager

    dataSource = {
      transaction: jest.fn((cb: (manager: EntityManager) => Promise<unknown>) => cb(txManager)),
    } as unknown as DataSource

    putObjectMock = jest.fn((key: string, data: Buffer) =>
      Promise.resolve({ key, size: data.length, isPublic: true }),
    )
    const storageService = {
      putObject: putObjectMock,
      getObject: jest.fn(),
      deleteObject: jest.fn(),
      exists: jest.fn(),
      getPublicUrl: jest.fn(),
    } as unknown as StorageService

    enqueueMock = jest.fn(() =>
      Promise.resolve({
        task: { id: 'outbox-retry-1' } as OutboxTaskEntity,
        deduplicated: false,
      }),
    )
    const outboxService = {
      enqueue: enqueueMock,
    } as unknown as OutboxService

    handler = new PimMediaFetchHandler(mediaTaskRepo.repo, dataSource, storageService)
    mediaService = new PimMediaService(mediaTaskRepo.repo, dataSource, outboxService)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('应拦截内网 IP、环回 IP、链路本地 IP 及非 http/https 协议以防 SSRF', async () => {
    await expect(handler.assertSafeRemoteUrl('file:///etc/passwd')).rejects.toThrow('不允许的 URL 协议')
    await expect(handler.assertSafeRemoteUrl('http://127.0.0.1/a.png')).rejects.toThrow('禁止访问内网或保留 IP')
    await expect(handler.assertSafeRemoteUrl('http://10.0.0.5/a.png')).rejects.toThrow('禁止访问内网或保留 IP')
    await expect(handler.assertSafeRemoteUrl('http://192.168.1.10/a.png')).rejects.toThrow('禁止访问内网或保留 IP')
    await expect(handler.assertSafeRemoteUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow('禁止访问内网或保留 IP')
    await expect(handler.assertSafeRemoteUrl('http://[::1]/a.png')).rejects.toThrow('禁止访问内网或保留 IP')
    await expect(handler.assertSafeRemoteUrl('http://[fe80::1]/a.png')).rejects.toThrow('禁止访问内网或保留 IP')

    const lookupMock = dns.lookup as jest.MockedFunction<typeof dns.lookup>
    lookupMock.mockResolvedValueOnce([
      { address: '127.0.0.1', family: 4 },
    ] as never)
    await expect(handler.assertSafeRemoteUrl('https://evil.example.com/a.jpg')).rejects.toThrow(
      '域名解析命中内网或保留 IP',
    )
  })

  it('伪装成图片扩展名的非法 Magic Bytes 内容应被拦截并标记任务为 FAILED', async () => {
    const mediaTask = {
      id: 'mt-1',
      skuId: 'sku-1',
      sourceUrl: 'https://cdn.example.com/fake.jpg',
      status: PIM_MEDIA_TASK_STATUS.PENDING,
      retryCount: 0,
    } as unknown as PimMediaTaskEntity

    mediaTaskRepo.findOne.mockResolvedValueOnce(mediaTask)
    const lookupMock = dns.lookup as jest.MockedFunction<typeof dns.lookup>
    lookupMock.mockResolvedValueOnce([
      { address: '93.184.216.34', family: 4 },
    ] as never)

    const htmlPayload = Buffer.from('<html><body>not an image</body></html>', 'utf8')
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'image/jpeg' }),
      arrayBuffer: () =>
        Promise.resolve(
          htmlPayload.buffer.slice(
            htmlPayload.byteOffset,
            htmlPayload.byteOffset + htmlPayload.byteLength,
          ),
        ),
    } as unknown as Response)

    const outboxTask = {
      id: 'ob-1',
      attempts: 0,
      maxAttempts: 5,
      payload: {
        mediaTaskId: 'mt-1',
        skuId: 'sku-1',
        sourceUrl: 'https://cdn.example.com/fake.jpg',
      },
    } as unknown as OutboxTaskEntity

    await expect(handler.handle(outboxTask)).rejects.toThrow('魔数校验失败')
    expect(putObjectMock).not.toHaveBeenCalled()
    expect(mediaTask.status).toBe(PIM_MEDIA_TASK_STATUS.FAILED)
    expect(mediaTask.lastError).toContain('魔数校验失败')
  })

  it('合法图片下载校验通过后应写入 public/shared/pim 并回填 SKU 图集', async () => {
    const mediaTask = {
      id: 'mt-2',
      skuId: 'sku-2',
      sourceUrl: 'https://cdn.example.com/real.png',
      status: PIM_MEDIA_TASK_STATUS.PENDING,
      retryCount: 0,
    } as unknown as PimMediaTaskEntity

    const sku = {
      id: 'sku-2',
      images: ['https://cdn.example.com/real.png'],
    } as unknown as PimSkuEntity

    mediaTaskRepo.findOne.mockResolvedValueOnce(mediaTask)
    txSkuRepo.findOne.mockResolvedValueOnce(sku)
    const lookupMock = dns.lookup as jest.MockedFunction<typeof dns.lookup>
    lookupMock.mockResolvedValueOnce([
      { address: '93.184.216.34', family: 4 },
    ] as never)

    // 合法 PNG 魔数头 + 填充字节
    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ])
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'image/png' }),
      arrayBuffer: () =>
        Promise.resolve(
          pngBuffer.buffer.slice(
            pngBuffer.byteOffset,
            pngBuffer.byteOffset + pngBuffer.byteLength,
          ),
        ),
    } as unknown as Response)

    const outboxTask = {
      id: 'ob-2',
      attempts: 0,
      maxAttempts: 5,
      payload: {
        mediaTaskId: 'mt-2',
        skuId: 'sku-2',
        sourceUrl: 'https://cdn.example.com/real.png',
      },
    } as unknown as OutboxTaskEntity

    const outcome = await handler.handle(outboxTask)
    expect(outcome.outcome).toBe('succeeded')
    expect(putObjectMock).toHaveBeenCalledWith(
      expect.stringMatching(/^public\/shared\/pim\/sku-2\/[a-f0-9]+\.png$/),
      expect.any(Buffer),
      { contentType: 'image/png' },
    )
    expect(mediaTask.status).toBe(PIM_MEDIA_TASK_STATUS.SUCCEEDED)
    expect(mediaTask.targetStorageKey).toMatch(/^public\/shared\/pim\/sku-2\/[a-f0-9]+\.png$/)
    expect(sku.images).toEqual([mediaTask.targetStorageKey])
  })

  it('仅失败状态的图片任务允许手动重试并重新入队 Outbox', async () => {
    mediaTaskRepo.findOne.mockResolvedValueOnce({
      id: 'mt-pending',
      status: PIM_MEDIA_TASK_STATUS.PENDING,
    } as unknown as PimMediaTaskEntity)

    await expect(mediaService.retryOne('mt-pending')).rejects.toMatchObject({
      code: PimErrorCode.MEDIA_TASK_RETRY_INVALID.code,
    })

    const failedTask = {
      id: 'mt-failed',
      skuId: 'sku-1',
      sourceUrl: 'https://cdn.example.com/pic.jpg',
      status: PIM_MEDIA_TASK_STATUS.FAILED,
      retryCount: 1,
      lastError: 'timeout',
      outboxTaskId: 'old-ob',
    } as unknown as PimMediaTaskEntity
    mediaTaskRepo.findOne.mockResolvedValueOnce(failedTask)

    await mediaService.retryOne('mt-failed')

    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: PIM_MEDIA_FETCH_TASK_TYPE,
        idempotencyKey: 'pim:media:mt-failed:v2',
        isOutbound: false,
      }),
      expect.anything(),
    )
    expect(failedTask.status).toBe(PIM_MEDIA_TASK_STATUS.PENDING)
    expect(failedTask.retryCount).toBe(2)
    expect(failedTask.lastError).toBeNull()
    expect(failedTask.outboxTaskId).toBe('outbox-retry-1')
  })
})
