/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 本地卷存储适配器：落盘到配置根目录，支持公开路径 URL 拼接与私有路径隔离
 */
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { promises as fs } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'

import { normalizeStorageKey } from './storage.interface'
import type { StorageService, StoredObjectMeta } from './storage.interface'

@Injectable()
export class LocalStorageService implements StorageService {
  private readonly rootDir: string
  private readonly publicBaseUrl: string

  constructor(private readonly configService: ConfigService) {
    const configuredRoot = this.configService.get<string>('storage.localRoot') ?? './storage'
    this.rootDir = resolve(configuredRoot)
    const rawBaseUrl = this.configService.get<string>('storage.publicBaseUrl') ?? ''
    this.publicBaseUrl = rawBaseUrl.replace(/\/+$/, '')
  }

  async putObject(key: string, data: Buffer): Promise<StoredObjectMeta> {
    const normalized = normalizeStorageKey(key)
    const targetPath = this.resolvePath(normalized)
    await fs.mkdir(dirname(targetPath), { recursive: true })
    await fs.writeFile(targetPath, data)

    return {
      key: normalized,
      size: data.byteLength,
      isPublic: normalized.startsWith('public/'),
    }
  }

  async getObject(key: string): Promise<Buffer> {
    const normalized = normalizeStorageKey(key)
    const targetPath = this.resolvePath(normalized)
    return fs.readFile(targetPath)
  }

  async deleteObject(key: string): Promise<void> {
    const normalized = normalizeStorageKey(key)
    const targetPath = this.resolvePath(normalized)
    await fs.rm(targetPath, { force: true })
  }

  async exists(key: string): Promise<boolean> {
    const normalized = normalizeStorageKey(key)
    const targetPath = this.resolvePath(normalized)
    try {
      await fs.access(targetPath)
      return true
    }
    catch {
      return false
    }
  }

  getPublicUrl(key: string): string {
    const normalized = normalizeStorageKey(key)
    if (!normalized.startsWith('public/'))
      throw new Error(`私有文件禁止生成公开访问 URL：${normalized}`)

    return this.publicBaseUrl ? `${this.publicBaseUrl}/${normalized}` : `/${normalized}`
  }

  private resolvePath(normalizedKey: string): string {
    const targetPath = resolve(this.rootDir, normalizedKey)
    if (targetPath !== this.rootDir && !targetPath.startsWith(`${this.rootDir}${sep}`))
      throw new Error(`存储路径越界：${normalizedKey}`)
    return targetPath
  }
}
