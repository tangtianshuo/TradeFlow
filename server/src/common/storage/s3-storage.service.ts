/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: S3 兼容对象存储适配器（支持 AWS S3 / 阿里云 OSS S3 协议 / RustFS / MinIO）
 */

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Readable } from 'node:stream'

import { normalizeStorageKey } from './storage.interface'
import type { PutObjectOptions, StorageService, StoredObjectMeta } from './storage.interface'

@Injectable()
export class S3StorageService implements StorageService {
  private readonly client: S3Client
  private readonly bucket: string
  private readonly publicBaseUrl: string

  constructor(private readonly configService: ConfigService) {
    const endpoint = this.configService.get<string>('storage.s3.endpoint')?.trim() ?? ''
    const rawRegion = this.configService.get<string>('storage.s3.region')?.trim()
    const region = rawRegion && rawRegion.length > 0 ? rawRegion : 'auto'
    const bucket = this.configService.get<string>('storage.s3.bucket')?.trim() ?? ''
    const accessKeyId = this.configService.get<string>('storage.s3.accessKeyId')?.trim() ?? ''
    const secretAccessKey = this.configService.get<string>('storage.s3.secretAccessKey')?.trim() ?? ''
    const forcePathStyle = this.configService.get<boolean>('storage.s3.forcePathStyle') ?? true

    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'STORAGE_DRIVER=s3 时必须配置 S3_ENDPOINT、S3_BUCKET、S3_ACCESS_KEY_ID 与 S3_SECRET_ACCESS_KEY',
      )
    }

    this.bucket = bucket
    this.publicBaseUrl = (this.configService.get<string>('storage.publicBaseUrl') ?? '').replace(/\/+$/, '')
    this.client = new S3Client({
      region,
      endpoint,
      forcePathStyle,
      credentials: { accessKeyId, secretAccessKey },
    })
  }

  async putObject(key: string, data: Buffer, options?: PutObjectOptions): Promise<StoredObjectMeta> {
    const normalized = normalizeStorageKey(key)
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: normalized,
        Body: data,
        ContentType: options?.contentType,
      }),
    )

    return {
      key: normalized,
      size: data.byteLength,
      isPublic: normalized.startsWith('public/'),
    }
  }

  async getObject(key: string): Promise<Buffer> {
    const normalized = normalizeStorageKey(key)
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: normalized,
      }),
    )

    const body = response.Body
    if (!body)
      throw new Error(`存储对象内容为空：${normalized}`)

    const stream = body instanceof Readable ? body : Readable.from(body as AsyncIterable<Uint8Array>)
    const chunks: Buffer[] = []
    for await (const chunk of stream)
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array))
    return Buffer.concat(chunks)
  }

  async deleteObject(key: string): Promise<void> {
    const normalized = normalizeStorageKey(key)
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: normalized,
      }),
    )
  }

  async exists(key: string): Promise<boolean> {
    const normalized = normalizeStorageKey(key)
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: normalized,
        }),
      )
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

  /** 为已鉴权的请求签发短时私有下载 URL（上限 60 秒） */
  async getSignedDownloadUrl(
    key: string,
    expiresInSeconds = 60,
    filename?: string,
    disposition: 'inline' | 'attachment' = 'attachment',
  ): Promise<string> {
    const normalized = normalizeStorageKey(key)
    const ttl = Math.min(Math.max(1, Math.floor(expiresInSeconds)), 60)
    const responseContentDisposition = filename
      ? `${disposition}; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
      : undefined

    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: normalized,
        ...(responseContentDisposition ? { ResponseContentDisposition: responseContentDisposition } : {}),
      }),
      { expiresIn: ttl },
    )
  }
}
