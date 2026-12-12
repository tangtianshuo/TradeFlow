/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 私有文件受控下载控制器：路径规范化 + fail-closed 策略注册表校验 + StreamableFile 安全直通
 */
import { Controller, Get, Inject, Query, Res, StreamableFile } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import type { Response } from 'express'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { businessError } from '../../../common/exceptions/business-error'
import { STORAGE_SERVICE, normalizeStorageKey } from '../../../common/storage/storage.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import { SystemErrorCode } from '../error-codes'
import { StorageDownloadQueryDto } from './dto/storage-download.dto'
import { StorageAccessPolicyRegistry } from './storage-access-policy.registry'

export interface PresignedDownloadVo {
  url: string
  expiresIn: number
}

function sanitizeFilename(raw: string): string {
  const cleaned = [...raw]
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      return code >= 0x20 && code !== 0x7f && ch !== '"' && ch !== '/' && ch !== '\\' && ch !== ';'
    })
    .join('')
    .trim()
  return cleaned || 'download'
}

function isObjectNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object')
    return false
  const record = err as { code?: unknown, name?: unknown, $metadata?: { httpStatusCode?: unknown } }
  return (
    record.code === 'ENOENT'
    || record.name === 'NoSuchKey'
    || record.name === 'NotFound'
    || record.$metadata?.httpStatusCode === 404
  )
}

@ApiTags('文件存储')
@Controller('system/storage')
export class StorageController {
  constructor(
    @Inject(STORAGE_SERVICE)
    private readonly storageService: StorageService,
    private readonly policyRegistry: StorageAccessPolicyRegistry,
  ) {}

  @ApiOperation({ summary: '私有文件受控下载' })
  @OperateLog('文件存储', '私有文件下载')
  @Get('download')
  async download(
    @CurrentUser() user: AuthUser,
    @Query() query: StorageDownloadQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile | PresignedDownloadVo> {
    let normalizedKey: string
    try {
      normalizedKey = normalizeStorageKey(query.key)
    }
    catch {
      throw businessError(SystemErrorCode.STORAGE_KEY_INVALID.message, {
        code: SystemErrorCode.STORAGE_KEY_INVALID,
      })
    }

    await this.policyRegistry.authorize(user.id, normalizedKey)

    const disposition = query.disposition ?? 'attachment'
    const trimmedFilename = query.filename?.trim()
    const rawName = trimmedFilename && trimmedFilename.length > 0
      ? trimmedFilename
      : (normalizedKey.split('/').pop() ?? 'download')
    const safeFilename = sanitizeFilename(rawName)

    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
    )

    const exists = await this.storageService.exists(normalizedKey)
    if (!exists) {
      throw businessError(SystemErrorCode.STORAGE_OBJECT_NOT_FOUND.message, {
        status: 404,
        code: SystemErrorCode.STORAGE_OBJECT_NOT_FOUND,
      })
    }

    if (query.mode === 'presigned' && this.storageService.getSignedDownloadUrl) {
      const url = await this.storageService.getSignedDownloadUrl(normalizedKey, 60, safeFilename, disposition)
      if (url)
        return { url, expiresIn: 60 }
    }

    try {
      const buffer = await this.storageService.getObject(normalizedKey)
      return new StreamableFile(buffer)
    }
    catch (err) {
      if (isObjectNotFoundError(err)) {
        throw businessError(SystemErrorCode.STORAGE_OBJECT_NOT_FOUND.message, {
          status: 404,
          code: SystemErrorCode.STORAGE_OBJECT_NOT_FOUND,
        })
      }
      throw err
    }
  }
}
