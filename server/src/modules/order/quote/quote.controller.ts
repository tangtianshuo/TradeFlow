/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 报价控制器：多版本报价查询/保存、PDF 生成、异常审批、发送、买家确认与复核接口
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { ORDER_PERMISSION_CODES } from '../permissions'
import {
  BuyerConfirmationCreateDto,
  ConfirmationReviewDto,
  QuoteApproveDto,
  QuoteGeneratePdfDto,
  QuotePageDto,
  QuoteSaveDto,
  QuoteSendDto,
  QuoteSubmitApprovalDto,
} from './dto/quote.dto'
import type {
  OrderBuyerConfirmationVo,
  OrderQuoteGeneratePdfResultVo,
  OrderQuoteVo,
} from './dto/quote.dto'
import { OrderQuoteService } from './quote.service'

@ApiTags('交易履约-报价管理')
@ApiBearerAuth()
@Controller('order/quotes')
export class OrderQuoteController {
  constructor(private readonly quoteService: OrderQuoteService) {}

  @ApiOperation({ summary: '分页查询多版本报价' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_QUERY)
  @Get()
  async getPage(
    @Query() dto: QuotePageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<OrderQuoteVo>> {
    return this.quoteService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '获取报价版本详情（含明细行、审批、买家确认与同组版本）' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_QUERY)
  @Get(':id')
  async getDetail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderQuoteVo> {
    return this.quoteService.getDetail(id, user.id)
  }

  @ApiOperation({ summary: '新建报价草稿（标准 SKU 行与 OEM 非标行混排）' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_CREATE)
  @OperateLog('报价管理', '新建报价草稿')
  @Post()
  async create(
    @Body() dto: QuoteSaveDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderQuoteVo> {
    return this.quoteService.create(dto, user.id)
  }

  @ApiOperation({ summary: '编辑草稿或基于已发出报价派生新版本' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_UPDATE)
  @OperateLog('报价管理', '编辑报价/派生新版本')
  @Put(':id')
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: QuoteSaveDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderQuoteVo> {
    return this.quoteService.update(id, dto, user.id)
  }

  @ApiOperation({ summary: '生成中英文双语正式报价 / 形式发票 PDF 存入私有存储' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_UPDATE)
  @OperateLog('报价管理', '生成报价 PDF')
  @Post(':id/generate-pdf')
  async generatePdf(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: QuoteGeneratePdfDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderQuoteGeneratePdfResultVo> {
    return this.quoteService.generatePdf(id, dto, user.id)
  }

  @ApiOperation({ summary: '提交异常报价审批' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_UPDATE)
  @OperateLog('报价管理', '提交异常报价审批')
  @Post(':id/submit-approval')
  async submitApproval(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: QuoteSubmitApprovalDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.quoteService.submitApproval(id, dto, user.id)
  }

  @ApiOperation({ summary: '主管审批异常报价' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_APPROVE)
  @OperateLog('报价管理', '审批异常报价')
  @Post(':id/approve')
  async approve(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: QuoteApproveDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.quoteService.approve(id, dto, user.id)
  }

  @ApiOperation({ summary: '正式发送报价（线下发送补录凭证）' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_SEND)
  @OperateLog('报价管理', '正式发送报价')
  @Post(':id/send')
  async send(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: QuoteSendDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.quoteService.send(id, dto, user.id)
  }

  @ApiOperation({ summary: '登记买家确认凭证' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_UPDATE)
  @OperateLog('报价管理', '登记买家确认')
  @Post(':id/confirmations')
  async registerConfirmation(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: BuyerConfirmationCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderBuyerConfirmationVo> {
    return this.quoteService.registerBuyerConfirmation(id, dto, user.id)
  }
}

@ApiTags('交易履约-报价管理')
@ApiBearerAuth()
@Controller('order/confirmations')
export class OrderConfirmationController {
  constructor(private readonly quoteService: OrderQuoteService) {}

  @ApiOperation({ summary: '主管复核旧版或过期报价的买家确认记录' })
  @RequirePermissions(ORDER_PERMISSION_CODES.QUOTE_APPROVE)
  @OperateLog('报价管理', '复核买家确认')
  @Post(':id/review')
  async review(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ConfirmationReviewDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.quoteService.reviewConfirmation(id, dto, user.id)
  }
}
