/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 分批履约与外贸单证控制器：批次创建/更新、单证上传登记与放单门槛校验接口
 */
import { Body, Controller, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { ORDER_PERMISSION_CODES } from '../permissions'
import {
  FulfillmentBatchCreateDto,
  FulfillmentBatchUpdateDto,
  OrderDocumentCreateDto,
  OrderDocumentReleaseDto,
} from './dto/fulfillment.dto'
import type {
  OrderDocumentReleaseResultVo,
  OrderDocumentVo,
  OrderFulfillmentBatchVo,
} from './dto/fulfillment.dto'
import { OrderFulfillmentService } from './fulfillment.service'

@ApiTags('交易履约-履约与单证')
@ApiBearerAuth()
@Controller('order/sales-orders')
export class OrderFulfillmentController {
  constructor(private readonly fulfillmentService: OrderFulfillmentService) {}

  @ApiOperation({ summary: '创建分批履约批次' })
  @RequirePermissions(ORDER_PERMISSION_CODES.FULFILLMENT_MANAGE)
  @OperateLog('履约与单证', '创建履约批次')
  @Post(':id/fulfillment-batches')
  async createBatch(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: FulfillmentBatchCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderFulfillmentBatchVo> {
    return this.fulfillmentService.createBatch(id, dto, user.id)
  }

  @ApiOperation({ summary: '上传外贸单证（PI/CI/PL/BL 等元数据登记）' })
  @RequirePermissions(ORDER_PERMISSION_CODES.DOCUMENT_MANAGE)
  @OperateLog('履约与单证', '上传外贸单证')
  @Post(':id/documents')
  async uploadDocument(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: OrderDocumentCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderDocumentVo> {
    return this.fulfillmentService.uploadDocument(id, dto, user.id)
  }
}

@ApiTags('交易履约-履约与单证')
@ApiBearerAuth()
@Controller('order/fulfillment-batches')
export class OrderFulfillmentBatchController {
  constructor(private readonly fulfillmentService: OrderFulfillmentService) {}

  @ApiOperation({ summary: '更新履约批次状态（备货/验货/出货/交付凭证/延期）' })
  @RequirePermissions(ORDER_PERMISSION_CODES.FULFILLMENT_MANAGE)
  @OperateLog('履约与单证', '更新履约批次')
  @Put(':batchId')
  async updateBatch(
    @Param('batchId', new ParseUUIDPipe({ version: '4' })) batchId: string,
    @Body() dto: FulfillmentBatchUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderFulfillmentBatchVo> {
    return this.fulfillmentService.updateBatch(batchId, dto, user.id)
  }
}

@ApiTags('交易履约-履约与单证')
@ApiBearerAuth()
@Controller('order/documents')
export class OrderDocumentReleaseController {
  constructor(private readonly fulfillmentService: OrderFulfillmentService) {}

  @ApiOperation({ summary: '校验放单门槛并执行单证放单' })
  @RequirePermissions(ORDER_PERMISSION_CODES.DOCUMENT_RELEASE)
  @OperateLog('履约与单证', '单证放单')
  @Post(':docId/release')
  async releaseDocument(
    @Param('docId', new ParseUUIDPipe({ version: '4' })) docId: string,
    @Body() dto: OrderDocumentReleaseDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderDocumentReleaseResultVo> {
    return this.fulfillmentService.releaseDocument(docId, dto, user.id)
  }
}
