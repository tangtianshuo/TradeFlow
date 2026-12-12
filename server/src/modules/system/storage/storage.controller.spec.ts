import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { StreamableFile } from '@nestjs/common'
import type { Response } from 'express'

import { businessError } from '../../../common/exceptions/business-error'
import type { StorageService } from '../../../common/storage/storage.interface'
import { SystemErrorCode } from '../error-codes'
import { StorageAccessPolicyRegistry } from './storage-access-policy.registry'
import { StorageController } from './storage.controller'

function makeResponseStub() {
  const headers: Record<string, string> = {}
  return {
    headers,
    setHeader: jest.fn((name: string, value: string) => {
      headers[name] = value
    }),
  } as unknown as Response & { headers: Record<string, string> }
}

describe('StorageAccessPolicyRegistry', () => {
  it('应校验前缀规范并拒绝重复注册（fail-fast）', () => {
    const registry = new StorageAccessPolicyRegistry()
    expect(() => registry.register({ prefix: 'public/cms/assets', verify: () => true })).toThrow('private/<module>/<domain>')
    expect(() => registry.register({ prefix: 'private/only-two', verify: () => true })).toThrow('private/<module>/<domain>')
    expect(() => registry.register({ prefix: 'private/crm/../bad', verify: () => true })).toThrow('非法片段')

    registry.register({ prefix: 'private/crm/inquiries', verify: () => true })
    expect(() => registry.register({ prefix: 'private/crm/inquiries/', verify: () => true })).toThrow('重复注册')
  })

  it('未匹配注册策略或非 private/ 路径应 403 fail-closed', async () => {
    const registry = new StorageAccessPolicyRegistry()
    registry.register({ prefix: 'private/crm/inquiries/', verify: () => true })

    await expect(registry.authorize('u1', 'private/order/quotes/s1/q1/a.pdf')).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.STORAGE_ACCESS_DENIED.code,
    })
    await expect(registry.authorize('u1', 'public/site-1/logo.png')).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.STORAGE_ACCESS_DENIED.code,
    })
  })

  it('应执行最长前缀匹配并透传隔离态业务异常', async () => {
    const registry = new StorageAccessPolicyRegistry()
    registry.register({ prefix: 'private/order/documents', verify: () => true })
    registry.register({
      prefix: 'private/order/documents/quarantine',
      verify: () => {
        throw businessError('附件处于安全隔离状态，禁止下载', { status: 400 })
      },
    })

    await expect(registry.authorize('u1', 'private/order/documents/s1/o1/bl.pdf')).resolves.toBeUndefined()
    await expect(registry.authorize('u1', 'private/order/documents/quarantine/virus.exe')).rejects.toMatchObject({
      status: 400,
      message: '附件处于安全隔离状态，禁止下载',
    })
  })
})

describe('StorageController 受控下载', () => {
  let registry: StorageAccessPolicyRegistry
  let storageService: {
    exists: jest.Mock<(key: string) => Promise<boolean>>
    getObject: jest.Mock<(key: string) => Promise<Buffer>>
    getSignedDownloadUrl: jest.Mock<(key: string, exp?: number, fn?: string, disp?: string) => Promise<string | null>>
  }
  let controller: StorageController

  beforeEach(() => {
    registry = new StorageAccessPolicyRegistry()
    registry.register({
      prefix: 'private/crm/inquiries',
      verify: ({ userId }) => userId === 'u-allowed',
    })
    storageService = {
      exists: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
      getObject: jest.fn<() => Promise<Buffer>>().mockResolvedValue(Buffer.from('pdf-content')),
      getSignedDownloadUrl: jest.fn<() => Promise<string | null>>().mockResolvedValue('https://s3.signed/obj'),
    }
    controller = new StorageController(storageService as unknown as StorageService, registry)
  })

  it('非法路径（含 .. 或非作用域前缀）应抛 STORAGE_KEY_INVALID', async () => {
    const res = makeResponseStub()
    await expect(
      controller.download({ id: 'u-allowed', username: 'alice' }, { key: 'private/../etc/passwd' }, res),
    ).rejects.toMatchObject({ code: SystemErrorCode.STORAGE_KEY_INVALID.code })
  })

  it('未匹配注册策略或校验返回 false 应抛 403 STORAGE_ACCESS_DENIED', async () => {
    const res = makeResponseStub()
    await expect(
      controller.download({ id: 'u-allowed', username: 'alice' }, { key: 'private/mail/attachments/1/a.pdf' }, res),
    ).rejects.toMatchObject({ status: 403, code: SystemErrorCode.STORAGE_ACCESS_DENIED.code })

    await expect(
      controller.download({ id: 'u-denied', username: 'bob' }, { key: 'private/crm/inquiries/s1/i1/a.pdf' }, res),
    ).rejects.toMatchObject({ status: 403, code: SystemErrorCode.STORAGE_ACCESS_DENIED.code })
  })

  it('对象不存在应抛 404 STORAGE_OBJECT_NOT_FOUND', async () => {
    storageService.exists.mockResolvedValueOnce(false)
    const res = makeResponseStub()
    await expect(
      controller.download({ id: 'u-allowed', username: 'alice' }, { key: 'private/crm/inquiries/s1/i1/missing.pdf' }, res),
    ).rejects.toMatchObject({ status: 404, code: SystemErrorCode.STORAGE_OBJECT_NOT_FOUND.code })
  })

  it('流式下载应返回 StreamableFile、注入安全响应头并过滤 Content-Disposition 换行字符', async () => {
    const res = makeResponseStub()
    const result = await controller.download(
      { id: 'u-allowed', username: 'alice' },
      { key: 'private/crm/inquiries/s1/i1/quote.pdf', filename: 'evil\r\nSet-Cookie: x=1;name".pdf' },
      res,
    )

    expect(result).toBeInstanceOf(StreamableFile)
    expect(res.headers['X-Content-Type-Options']).toBe('nosniff')
    expect(res.headers['Cache-Control']).toBe('private, no-store')
    expect(res.headers['Content-Disposition']).not.toMatch(/[\r\n]/)
    expect(res.headers['Content-Disposition']).toContain('attachment; filename="evilSet-Cookie: x=1name.pdf"')
  })

  it('mode=presigned 且驱动支持签名时应返回短时签名 URL（上限 60s）', async () => {
    const res = makeResponseStub()
    const result = await controller.download(
      { id: 'u-allowed', username: 'alice' },
      { key: 'private/crm/inquiries/s1/i1/quote.pdf', mode: 'presigned', disposition: 'inline' },
      res,
    )

    expect(result).toEqual({ url: 'https://s3.signed/obj', expiresIn: 60 })
    expect(storageService.getSignedDownloadUrl).toHaveBeenCalledWith(
      'private/crm/inquiries/s1/i1/quote.pdf',
      60,
      'quote.pdf',
      'inline',
    )
  })
})
