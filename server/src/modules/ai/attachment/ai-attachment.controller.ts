/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: AI 多模态附件上传与实时结构化解析控制器
 */
import {
  Controller,
  Post,
  UploadedFile as UploadedFileDecorator,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { SkipSignature } from '../../../common/signature/decorators/skip-signature.decorator'
import { RequirePermissions } from '../../system/permissions'
import { AI_PERMISSION_CODES } from '../permissions'
import { AiAttachmentService } from './ai-attachment.service'
import type { AiParsedAttachmentVo, AiUploadedFile } from './ai-attachment.service'

const MAX_ATTACHMENT_UPLOAD_BYTES = 10 * 1024 * 1024

@ApiTags('AI员工-多模态附件')
@Controller('ai/attachments')
export class AiAttachmentController {
  constructor(private readonly attachmentService: AiAttachmentService) {}

  @ApiOperation({ summary: '上传并解析多模态附件（表格/PDF/文档/图片，30 分钟缓存）' })
  @ApiConsumes('multipart/form-data')
  @SkipSignature()
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_SEND)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_UPLOAD_BYTES } }))
  @Post('parse')
  async parse(
    @UploadedFileDecorator() file: AiUploadedFile | undefined,
    @CurrentUser() user: AuthUser,
  ): Promise<AiParsedAttachmentVo> {
    return this.attachmentService.parse(file, user.id)
  }
}
