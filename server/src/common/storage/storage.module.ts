/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 存储全局模块：装配存储驱动（当前提供本地卷实现，s3 驱动未实现时 fail-fast 防静默失效）
 */
import { Global, Module, OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { LocalStorageService } from './local-storage.service'
import { STORAGE_SERVICE } from './storage.interface'

@Global()
@Module({
  providers: [
    LocalStorageService,
    { provide: STORAGE_SERVICE, useExisting: LocalStorageService },
  ],
  exports: [STORAGE_SERVICE, LocalStorageService],
})
export class StorageModule implements OnModuleInit {
  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    const driver = this.configService.get<string>('storage.driver') ?? 'local'
    if (driver !== 'local') {
      throw new Error(`当前仅内置 local 存储驱动，配置 STORAGE_DRIVER=${driver} 尚未接入对应适配器`)
    }
  }
}
