/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 内置工具注册表：阶段一只读工具（订单 / 客户 / 商品查询）与收尾工具，
 * 任务和对话按实时授权裁剪工具与查询范围
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import type { ToolSpec } from './deepseek.client'
import { businessError } from '../../../common/exceptions/business-error'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CRM_PERMISSION_CODES } from '../../crm/permissions'
import { OrderSalesOrderEntity } from '../../order/entities/order-sales-order.entity'
import { applyOrderScope } from '../../order/order-scope'
import { ORDER_PERMISSION_CODES } from '../../order/permissions'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PIM_PERMISSION_CODES } from '../../pim/permissions'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import type { DataScopeContext } from '../../system/scope/site-scope.service'
import { AiWorkerService } from '../worker/worker.service'

/** 工具执行上下文（任务归属，供工具按需读取） */
export interface ToolContext {
  taskId: string
  workerId: string
  bizRef: string | null
  scope?: DataScopeContext
}

/** 单工具定义 */
export interface AiTool {
  spec: ToolSpec
  execute: (args: Record<string, unknown>, ctx: ToolContext) => Promise<Record<string, unknown>>
}

/** 收尾工具名：执行即产出任务结论并结束 loop */
export const REPORT_TOOL_NAME = 'report_result'

const QUERY_LIMIT = 10

@Injectable()
export class AiToolRegistry {
  constructor(
    @InjectRepository(OrderSalesOrderEntity)
    private readonly orderRepository: Repository<OrderSalesOrderEntity>,
    @InjectRepository(CrmContactEntity)
    private readonly contactRepository: Repository<CrmContactEntity>,
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepository: Repository<CrmInquiryEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    private readonly workers: AiWorkerService,
    private readonly scopeService: SiteScopeService,
  ) {}

  /** 声明与执行分别校验，防止模型返回未声明工具或调用期间撤权。 */
  async authorized(workerId: string): Promise<AiTool[]> {
    const permissions: Record<string, string> = {
      query_orders: ORDER_PERMISSION_CODES.ORDER_QUERY,
      lookup_customers: CRM_PERMISSION_CODES.ACCOUNT_QUERY,
      lookup_inquiries: CRM_PERMISSION_CODES.INQUIRY_QUERY,
      search_products: PIM_PERMISSION_CODES.PRODUCT_QUERY,
    }
    const { codes } = await this.workers.executionAccess(workerId)
    return this.listTools().filter(tool => tool.spec.name === REPORT_TOOL_NAME || codes.has(permissions[tool.spec.name]))
      .map(tool => ({
        spec: tool.spec,
        execute: async (args, ctx) => {
          const live = await this.workers.executionAccess(workerId)
          if (ctx.workerId !== workerId || (tool.spec.name !== REPORT_TOOL_NAME && !live.codes.has(permissions[tool.spec.name])))
            throw businessError('工具授权已失效', { status: 403 })
          const scope = await this.scopeService.getScopeContext(live.worker.ownerUserId)
          if (!scope.hasValidScope)
            throw businessError('主人数据权限已失效', { status: 403 })
          return tool.execute(args, { ...ctx, scope })
        },
      }))
  }

  /** 全量内置工具清单（阶段一为只读 + 收尾，无不可逆动作） */
  private listTools(): AiTool[] {
    return [
      {
        spec: {
          name: 'query_orders',
          description: '按关键词查询销售订单（匹配订单编号），返回最近记录。用于跟单、催办前了解订单状态。',
          parameters: {
            type: 'object',
            properties: {
              keyword: { type: 'string', description: '订单编号关键词' },
            },
          },
        },
        execute: async (args, ctx) => {
          const qb = this.orderRepository
            .createQueryBuilder('order')
            .orderBy('order.createTime', 'DESC')
            .take(QUERY_LIMIT)
          const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : ''
          if (keyword)
            qb.where('order.orderNo ILIKE :kw', { kw: `%${keyword}%` })
          applyOrderScope(qb, ctx.scope!)
          const orders = await qb.getMany()
          return {
            orders: orders.map(order => ({
              orderNo: order.orderNo,
              currency: order.currency,
              totalAmount: order.totalAmount,
              fulfillmentStatus: order.fulfillmentStatus,
              paymentStatus: order.paymentStatus,
            })),
          }
        },
      },
      {
        spec: {
          name: 'lookup_customers',
          description: '按关键词查询客户联系人（匹配姓名或邮箱），返回联系档案。用于了解询盘客户背景。',
          parameters: {
            type: 'object',
            properties: {
              keyword: { type: 'string', description: '姓名或邮箱关键词' },
            },
          },
        },
        execute: async (args, ctx) => {
          const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : ''
          const qb = this.contactRepository
            .createQueryBuilder('contact')
            .leftJoin(CrmAccountEntity, 'account', 'account.id = contact.accountId')
            .orderBy('contact.createTime', 'DESC')
            .take(QUERY_LIMIT)
          if (keyword)
            qb.where('(contact.fullName ILIKE :kw OR contact.primaryEmail ILIKE :kw)', { kw: `%${keyword}%` })
          applyOrderScope(qb, ctx.scope!, 'account.primarySiteId')
          const contacts = await qb.getMany()
          return {
            contacts: contacts.map(contact => ({
              fullName: contact.fullName,
              email: contact.primaryEmail,
              phone: contact.phone,
              accountId: contact.accountId,
              locale: contact.locale,
            })),
          }
        },
      },
      {
        spec: {
          name: 'lookup_inquiries',
          description: '按受理编号查询询盘记录，返回询盘概要。用于处理来源业务（bizRef 形如 inquiry:<编号或 id>）。',
          parameters: {
            type: 'object',
            properties: {
              inquiryNo: { type: 'string', description: '询盘受理编号' },
            },
          },
        },
        execute: async (args, ctx) => {
          const inquiryNo = typeof args.inquiryNo === 'string' ? args.inquiryNo.trim() : ''
          if (!inquiryNo)
            return { inquiry: null }
          const qb = this.inquiryRepository.createQueryBuilder('inquiry')
            .where('LOWER(inquiry.inquiryNo) = LOWER(:inquiryNo)', { inquiryNo })
          applyOrderScope(qb, ctx.scope!)
          const inquiry = await qb.getOne()
          return {
            inquiry: inquiry
              ? {
                  inquiryNo: inquiry.inquiryNo,
                  sourceType: inquiry.sourceType,
                  accountId: inquiry.accountId,
                  contactId: inquiry.contactId,
                }
              : null,
          }
        },
      },
      {
        spec: {
          name: 'search_products',
          description: '按关键词搜索商品主档（匹配编码或品牌），返回商品概要。用于报价、选品参考。',
          parameters: {
            type: 'object',
            properties: {
              keyword: { type: 'string', description: '商品编码或品牌关键词' },
            },
          },
        },
        execute: async (args) => {
          const qb = this.productRepository
            .createQueryBuilder('product')
            .orderBy('product.createTime', 'DESC')
            .take(QUERY_LIMIT)
          const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : ''
          if (keyword)
            qb.where('product.spuCode ILIKE :kw OR product.brandName ILIKE :kw', { kw: `%${keyword}%` })
          const products = await qb.getMany()
          return {
            products: products.map(product => ({
              spuCode: product.spuCode,
              brandName: product.brandName,
              status: product.status,
            })),
          }
        },
      },
      {
        spec: {
          name: REPORT_TOOL_NAME,
          description: '提交任务结论并结束任务。summary 必须完整包含面向主人的结果说明（如草稿全文与依据）。',
          parameters: {
            type: 'object',
            properties: {
              summary: { type: 'string', description: '任务结论（完整文本）' },
            },
            required: ['summary'],
          },
        },
        execute: (args) => {
          const summary = typeof args.summary === 'string' ? args.summary.trim() : ''
          return Promise.resolve({ summary, reported: summary.length > 0 })
        },
      },
    ]
  }
}
