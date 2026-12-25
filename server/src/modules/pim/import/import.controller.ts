/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量表格导入控制器：提供表头解析、预检、批次明细查询与幂等提交接口
 */
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UploadedFile as UploadedFileDecorator,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger'

import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { SkipSignature } from '../../../common/signature/decorators/skip-signature.decorator'
import { RequirePermissions } from '../../system/permissions'
import { PIM_PERMISSION_CODES } from '../permissions'
import { ImportCommitDto, ImportPrecheckDto, ImportRowPageDto } from './dto/import.dto'
import type {
  ImportBatchVo,
  ImportCommitResultVo,
  ImportParseHeadersVo,
  ImportRowVo,
  UploadedFile,
} from './dto/import.dto'
import { PimImportService } from './import.service'

const MAX_IMPORT_UPLOAD_BYTES = 10 * 1024 * 1024

@ApiTags('商品中心-批量导入')
@Controller('pim/imports')
export class PimImportController {
  constructor(private readonly importService: PimImportService) {}

  @ApiOperation({ summary: '上传 CSV/XLSX 解析表头与前 5 行预览' })
  @ApiConsumes('multipart/form-data')
  @OperateLog('商品中心', '解析导入表头')
  @SkipSignature()
  @RequirePermissions(PIM_PERMISSION_CODES.IMPORT_EXECUTE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_UPLOAD_BYTES } }))
  @Post('parse-headers')
  async parseHeaders(@UploadedFileDecorator() file?: UploadedFile): Promise<ImportParseHeadersVo> {
    return this.importService.parseHeaders(file)
  }

  @ApiOperation({ summary: '提交列映射执行预检' })
  @ApiConsumes('multipart/form-data')
  @OperateLog('商品中心', '执行导入预检')
  @SkipSignature()
  @RequirePermissions(PIM_PERMISSION_CODES.IMPORT_EXECUTE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_UPLOAD_BYTES } }))
  @Post('precheck')
  async precheck(
    @UploadedFileDecorator() file: UploadedFile | undefined,
    @Body() dto: ImportPrecheckDto,
  ): Promise<ImportBatchVo> {
    return this.importService.precheck(file, dto)
  }

  @ApiOperation({ summary: '查询导入批次详情' })
  @RequirePermissions(PIM_PERMISSION_CODES.IMPORT_QUERY)
  @Get(':batchId')
  async getBatch(@Param('batchId') batchId: string): Promise<ImportBatchVo> {
    return this.importService.getBatch(batchId)
  }

  @ApiOperation({ summary: '筛选预检错误行与变更明细' })
  @RequirePermissions(PIM_PERMISSION_CODES.IMPORT_QUERY)
  @Get(':batchId/rows')
  async getBatchRows(
    @Param('batchId') batchId: string,
    @Query() dto: ImportRowPageDto,
  ): Promise<PageResult<ImportRowVo>> {
    return this.importService.getBatchRows(batchId, dto)
  }

  @ApiOperation({ summary: '确认执行增量导入（幂等落库 + 入队图片转存）' })
  @OperateLog('商品中心', '确认执行导入')
  @RequirePermissions(PIM_PERMISSION_CODES.IMPORT_EXECUTE)
  @Post(':batchId/commit')
  async commit(
    @Param('batchId') batchId: string,
    @Body() dto: ImportCommitDto,
  ): Promise<ImportCommitResultVo> {
    return this.importService.commit(batchId, dto)
  }
}
