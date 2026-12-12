/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 存储全局模块：按 STORAGE_DRIVER 动态装配 local 或 s3 驱动，非法驱动配置 fail-fast
 */
import { Global, Module, OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { LocalStorageService } from './local-storage.service'
import { S3StorageService } from './s3-storage.service'
import { STORAGE_SERVICE } from './storage.interface'

/** 校验 STORAGE_DRIVER=s3 时的必填环境变量 */
export function assertS3Config(configService: ConfigService): void {
  const endpoint = configService.get<string>('storage.s3.endpoint')?.trim() ?? ''
  const bucket = configService.get<string>('storage.s3.bucket')?.trim() ?? ''
  const accessKeyId = configService.get<string>('storage.s3.accessKeyId')?.trim() ?? ''
  const secretAccessKey = configService.get<string>('storage.s3.secretAccessKey')?.trim() ?? ''

  const missing: string[] = []
  if (!endpoint)
    missing.push('S3_ENDPOINT')
  if (!bucket)
    missing.push('S3_BUCKET')
  if (!accessKeyId)
    missing.push('S3_ACCESS_KEY_ID')
  if (!secretAccessKey)
    missing.push('S3_SECRET_ACCESS_KEY')

  if (missing.length > 0)
    throw new Error(`STORAGE_DRIVER=s3 时缺失必填配置：${missing.join('、')}`)
}

@Global()
@Module({
  providers: [
    {
      provide: STORAGE_SERVICE,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const driver = configService.get<string>('storage.driver') ?? 'local'
        if (driver === 'local')
          return new LocalStorageService(configService)
        if (driver === 's3') {
          assertS3Config(configService)
          return new S3StorageService(configService)
        }
        throw new Error(`不支持的存储驱动 STORAGE_DRIVER=${driver}，仅支持 local 或 s3`)
      },
    },
  ],
  exports: [STORAGE_SERVICE],
})
export class StorageModule implements OnModuleInit {
  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    const driver = this.configService.get<string>('storage.driver') ?? 'local'
    if (driver === 's3')
      assertS3Config(this.configService)
  }
}
