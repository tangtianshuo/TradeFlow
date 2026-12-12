import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'
import { Readable } from 'node:stream'

import { S3StorageService } from './s3-storage.service'
import { assertS3Config } from './storage.module'

const sendMock = jest.fn<(...args: unknown[]) => Promise<unknown>>()
const getSignedUrlMock = jest.fn<(...args: unknown[]) => Promise<string>>()

jest.mock('@aws-sdk/client-s3', () => {
  class S3Client {
    send = sendMock
  }
  class PutObjectCommand {
    constructor(readonly input: unknown) {}
  }
  class GetObjectCommand {
    constructor(readonly input: unknown) {}
  }
  class DeleteObjectCommand {
    constructor(readonly input: unknown) {}
  }
  class HeadObjectCommand {
    constructor(readonly input: unknown) {}
  }
  return { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand }
})

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: (...args: unknown[]) => getSignedUrlMock(...args),
}))

function createConfig(overrides: Record<string, string | boolean> = {}): ConfigService {
  const defaults: Record<string, string | boolean> = {
    'storage.s3.endpoint': 'http://127.0.0.1:9000',
    'storage.s3.region': 'us-east-1',
    'storage.s3.bucket': 'tradeflow',
    'storage.s3.accessKeyId': 'ak',
    'storage.s3.secretAccessKey': 'sk',
    'storage.s3.forcePathStyle': true,
    'storage.publicBaseUrl': 'https://cdn.example.com/',
    ...overrides,
  }
  return {
    get: jest.fn((key: string) => defaults[key]),
  } as unknown as ConfigService
}

describe('S3StorageService', () => {
  beforeEach(() => {
    sendMock.mockReset()
    getSignedUrlMock.mockReset()
  })

  it('缺少必填 S3 凭据、Endpoint 或 Bucket 时应 fail-fast 抛错', () => {
    expect(() => new S3StorageService(createConfig({ 'storage.s3.endpoint': '' }))).toThrow('S3_ENDPOINT')
    expect(() => new S3StorageService(createConfig({ 'storage.s3.bucket': '' }))).toThrow('S3_BUCKET')
    expect(() => assertS3Config(createConfig({ 'storage.s3.endpoint': '' }))).toThrow('S3_ENDPOINT')
    expect(() => assertS3Config(createConfig({ 'storage.s3.accessKeyId': '' }))).toThrow('S3_ACCESS_KEY_ID')
    expect(() => assertS3Config(createConfig({ 'storage.s3.secretAccessKey': '' }))).toThrow('S3_SECRET_ACCESS_KEY')
  })

  it('应支持上传、读取流拼接、存在性判断、删除与签名下载链接', async () => {
    const service = new S3StorageService(createConfig())
    sendMock.mockResolvedValueOnce({})
    const meta = await service.putObject('public/site-1/hero.jpg', Buffer.from('img'), { contentType: 'image/jpeg' })
    expect(meta).toEqual({ key: 'public/site-1/hero.jpg', size: 3, isPublic: true })

    sendMock.mockResolvedValueOnce({ Body: Readable.from([Buffer.from('part1-'), Buffer.from('part2')]) })
    const content = await service.getObject('private/docs/pi.pdf')
    expect(content.toString('utf8')).toBe('part1-part2')

    sendMock.mockResolvedValueOnce({})
    expect(await service.exists('private/docs/pi.pdf')).toBe(true)

    sendMock.mockRejectedValueOnce(new Error('NotFound'))
    expect(await service.exists('private/docs/missing.pdf')).toBe(false)

    sendMock.mockResolvedValueOnce({})
    await service.deleteObject('private/docs/pi.pdf')

    expect(service.getPublicUrl('public/site-1/hero.jpg')).toBe('https://cdn.example.com/public/site-1/hero.jpg')
    expect(() => service.getPublicUrl('private/docs/pi.pdf')).toThrow('私有文件禁止生成公开访问 URL')

    getSignedUrlMock.mockResolvedValueOnce('https://s3.signed/url')
    expect(await service.getSignedDownloadUrl('private/docs/pi.pdf', 120)).toBe('https://s3.signed/url')
  })
})
