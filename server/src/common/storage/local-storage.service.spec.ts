import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { LocalStorageService } from './local-storage.service'
import { normalizeStorageKey } from './storage.interface'

describe('LocalStorageService', () => {
  let rootDir: string
  let service: LocalStorageService

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'tradeflow-storage-'))
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'storage.localRoot')
          return rootDir
        if (key === 'storage.publicBaseUrl')
          return 'https://cdn.example.com/'
        return undefined
      }),
    } as unknown as ConfigService
    service = new LocalStorageService(configService)
  })

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true })
  })

  it('应支持公开与私有对象的写入、存在性校验、读取与删除', async () => {
    const buf = Buffer.from('hello-tradeflow', 'utf8')
    const meta = await service.putObject('public/site-1/logo.png', buf)

    expect(meta).toEqual({ key: 'public/site-1/logo.png', size: buf.byteLength, isPublic: true })
    expect(await service.exists('public/site-1/logo.png')).toBe(true)
    expect((await service.getObject('public/site-1/logo.png')).toString('utf8')).toBe('hello-tradeflow')
    expect(service.getPublicUrl('public/site-1/logo.png')).toBe('https://cdn.example.com/public/site-1/logo.png')

    await service.deleteObject('public/site-1/logo.png')
    expect(await service.exists('public/site-1/logo.png')).toBe(false)
  })

  it('私有路径不得生成公开访问 URL', async () => {
    const meta = await service.putObject('private/quotes/q-1.pdf', Buffer.from('pdf'))
    expect(meta.isPublic).toBe(false)
    expect(() => service.getPublicUrl('private/quotes/q-1.pdf')).toThrow('私有文件禁止生成公开访问 URL')
  })

  it('路径穿越或缺少作用域前缀的键应被拒绝', async () => {
    expect(() => normalizeStorageKey('public/../secret')).toThrow('非法路径片段')
    expect(() => normalizeStorageKey('uploads/a.png')).toThrow('必须以 public/ 或 private/ 开头')
    expect(() => normalizeStorageKey('public\\a.png')).toThrow('非法存储键')
    expect(() => normalizeStorageKey('public')).toThrow('必须包含作用域前缀与文件路径')
    await expect(service.putObject('private//bad', Buffer.from('x'))).rejects.toThrow('非法路径片段')
  })
})
