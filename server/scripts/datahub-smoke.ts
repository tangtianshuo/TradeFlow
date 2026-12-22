/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: NovaDataHub 开放网关连通性冒烟脚本：真实换发 + 三端点检索，部署后改 env 即可复用
 */
import 'dotenv/config'

import { Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { DatahubClientService, DatahubNotConfiguredError } from '../src/modules/datahub-client/datahub-client.service'

const logger = new Logger('DatahubSmoke')

async function main(): Promise<void> {
  const configService = {
    get: (path: string) => ({
      'datahub.baseUrl': process.env.DATAHUB_BASE_URL ?? 'http://localhost:3101',
      'datahub.appId': process.env.DATAHUB_APP_ID ?? '',
      'datahub.appSecret': process.env.DATAHUB_APP_SECRET ?? '',
      'datahub.timeoutMs': Number(process.env.DATAHUB_TIMEOUT_MS ?? 10000),
    })[path],
  } as unknown as ConfigService
  const client = new DatahubClientService(configService)

  if (!client.isConfigured()) {
    logger.error('DATAHUB_APP_ID / DATAHUB_APP_SECRET 未配置，冒烟中止')
    process.exit(1)
  }

  // 1. 数据集健康
  const datasets = await client.getDatasets()
  logger.log(`[datasets] ${datasets.length} 个数据集：${datasets.map(d => `${d.code}(${d.status}${d.latestSnapshot ? `/${d.latestSnapshot.rows ?? '?'}行` : ''})`).join('、')}`)

  // 2. 流程关键词检索（keyset 游标翻一页验证游标契约）
  // 注意：平台游标不携带排序键，翻页请求必须原样重复 sort / order / keyword，
  // 否则默认排序键漂移（date 游标会以 relevance 的 real cast 解析直接 500）
  const page1 = await client.searchProcesses({ keyword: 'hospital', pageSize: 3, sort: 'date' })
  logger.log(`[processes] keyword=hospital 首页 ${page1.list.length} 条，署名 ${page1.meta.attribution.slice(0, 60)}…`)
  if (page1.pagination.cursor) {
    const page2 = await client.searchProcesses({ keyword: 'hospital', pageSize: 3, sort: 'date', cursor: page1.pagination.cursor })
    const overlap = page1.list.filter(p => page2.list.some(q => q.id === p.id)).length
    logger.log(`[processes] 游标翻页 ${page2.list.length} 条，与首页重叠 ${overlap} 条（应为 0）`)
  }

  // 3. 授标检索（供应商视角：以首页流程的中标供应商回查）
  const awards = await client.searchAwards({ dateFrom: '2024-01-01', pageSize: 3 })
  logger.log(`[awards] 2024+ 授标 ${awards.list.length} 条，样例 ${awards.list.slice(0, 2).map(a => `${(a.supplierNames[0] ?? '?')}@${a.ocid.slice(0, 20)}`).join('、')}`)

  // 3. 企业检索 + 详情回溯
  const companies = await client.searchCompanies({ country: 'GB', pageSize: 3 })
  logger.log(`[companies] GB 企业 total=${companies.total}，样例 ${companies.list.slice(0, 3).map(c => `${c.name}[${c.identifierScheme ?? '?'}:${c.identifierValue ?? '?'}]`).join('、')}`)
  if (companies.list.length) {
    const detail = await client.getCompanyDetail(companies.list[0].id)
    logger.log(`[company] ${detail.company.name} 归并置信度 ${detail.company.mergeConfidence}，观测 ${detail.company.observationCount} 次，最近流程 ${detail.recentProcesses.length} 条`)
  }

  logger.log('冒烟通过')
}

main().catch((error: unknown) => {
  if (error instanceof DatahubNotConfiguredError) {
    logger.error(error.message)
  }
  else {
    logger.error(`冒烟失败：${error instanceof Error ? error.message : String(error)}`)
  }
  process.exit(1)
})
