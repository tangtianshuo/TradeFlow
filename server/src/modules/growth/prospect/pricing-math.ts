/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 按本站已发布 SKU 版本匹配需求，按报价行金额核算预计毛利
 */
import type { EntityManager } from 'typeorm'

import type { PricingDraft } from './pricing.dto'
import type { Requirements } from './reply-analysis'
import { businessError } from '../../../common/exceptions/business-error'
import { computeQuoteTotals, computeLineAmount } from '../../order/order.utils'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'

export interface Candidate {
  versionId: string
  skuId: string
  code: string
  title: string
  zh: string
  product: string
  unit: string
  moq: number
  ref: string | null
  currency: string
  specs: Record<string, unknown>
}
export function pricingTotals(input: Pick<PricingDraft, 'lines' | 'freight' | 'shipping' | 'other'>) {
  const { lines, freight, shipping, other } = input
  const revenue = computeQuoteTotals(
    lines.map(l => ({ quantity: l.quantity, unitPrice: l.price })),
    freight,
  ).totalAmount
  const cost = Number(
    (lines.reduce((n, l) => n + computeLineAmount(l.quantity, l.cost), 0) + shipping + other).toFixed(2),
  )
  if (
    !Number.isFinite(revenue + cost)
    || Math.max(revenue, cost) > 1e12
    || lines.some(
      l => computeLineAmount(l.quantity, l.cost) <= 0 || computeLineAmount(l.quantity, l.price) <= 0,
    )
  )
    throw businessError('请检查行金额及成本，金额需在可报价范围内')
  const profit = Number((revenue - cost).toFixed(2))
  if (profit < 0) throw businessError('当前报价亏损，请重新核价')
  // 向下保留四位，避免在审批线附近因四舍五入跳过审批。
  const margin
    = Number((BigInt(Math.round(profit * 100)) * 10000n) / BigInt(Math.round(revenue * 100))) / 10000
  return { revenue, cost, profit, margin }
}
function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
    .replaceAll('×', 'x')
}
export function matchScore(c: Candidate, n: Requirements, text: string) {
  const spec = normalize(n.spec ?? '')
  const specs = normalize(JSON.stringify(c.specs))
  const names = normalize([c.code, c.product, c.title, c.zh].join('|'))
  const name = normalize(n.product ?? '')
  const code = c.code.toLowerCase()
  const exact
    = code.length >= 2
      && text
        .toLowerCase()
        .split(/[^a-z0-9_-]+/)
        .includes(code)
  const product = name.length >= 2 && names.includes(name)
  const overlap = (n.product ?? '')
    .toLowerCase()
    .split(/\W+/)
    .filter(x => x.length >= 3 && names.includes(x)).length
  return (
    (exact ? 100 : 0)
    + (product ? 50 : Math.min(30, overlap * 10))
    + (spec.length >= 2 && (specs.includes(spec) || names.includes(spec)) ? 35 : 0)
  )
}

export async function catalog(
  m: EntityManager,
  site: string,
  needs: Requirements,
  text: string,
  keyword = '',
  ids?: string[],
) {
  const qb = m
    .getRepository(PimSkuEntity)
    .createQueryBuilder('s')
    .innerJoin(PimSkuVersionEntity, 'v', 'v.id=s.currentVersionId AND v.skuId=s.id')
    .innerJoin(PimProductEntity, 'p', 'p.id=s.productId AND p.status=:active', {
      active: PIM_PRODUCT_STATUS.ACTIVE,
    })
    .innerJoin(PimSiteProductEntity, 'a', 'a.productId=p.id AND a.siteId=:site AND a.isPublished=true', {
      site,
    })
    .where('s.status=:live', { live: PIM_SKU_STATUS.ACTIVE })
    .select('v.id', 'versionId')
    .addSelect('s.id', 'skuId')
    .addSelect('v.skuCodeSnapshot', 'code')
    .addSelect('COALESCE(NULLIF(v.name_i18n_snapshot->>\'en\',\'\'),p.name_i18n->>\'en\',s.sku_code)', 'title')
    .addSelect(
      'COALESCE(NULLIF(v.name_i18n_snapshot->>\'zh-CN\',\'\'),v.name_i18n_snapshot->>\'zh\',p.name_i18n->>\'zh-CN\',\'\')',
      'zh',
    )
    .addSelect('COALESCE(a.override_title_i18n->>\'en\',p.name_i18n->>\'en\',p.spu_code)', 'product')
    .addSelect('v.moqSnapshot', 'moq')
    .addSelect('v.currencySnapshot', 'currency')
    .addSelect('v.unitSnapshot', 'unit')
    .addSelect('v.referencePriceSnapshot', 'ref')
    .addSelect('v.specSnapshot', 'specs')
    .orderBy('s.skuCode', 'ASC')
  if (ids) {
    qb.andWhere('v.id IN (:...ids)', { ids })
    if (m.queryRunner?.isTransactionActive) qb.setLock('pessimistic_read', undefined, ['s', 'a', 'p'])
  }
  else {
    const haystack
      = 'lower(concat_ws(\' \',s.sku_code,p.spu_code,p.name_i18n::text,v.name_i18n_snapshot::text,v.spec_snapshot::text,a.override_title_i18n::text))'
    if (keyword.trim())
      qb.andWhere('strpos(' + haystack + ',:term)>0', { term: keyword.trim().toLowerCase() })
    else {
      const parts = [needs.product, needs.spec, ...(needs.product ?? '').split(/\s+/)]
        .filter((x): x is string => !!x && x.length >= 2)
        .slice(0, 8)
      const clauses = parts.map((value, i) => {
        qb.setParameter('part' + i, value.toLowerCase())
        return 'CASE WHEN strpos(' + haystack + ',:part' + i + ')>0 THEN 1 ELSE 0 END'
      })
      qb.setParameter('mailText', text.toLowerCase())
      qb.orderBy(
        ['CASE WHEN strpos(:mailText,lower(s.sku_code))>0 THEN 20 ELSE 0 END', ...clauses].join('+'),
        'DESC',
      ).addOrderBy('s.skuCode', 'ASC')
    }
    qb.limit(100)
  }
  const items = await qb.getRawMany<Candidate>()
  return items
    .map(c => ({ ...c, score: matchScore(c, needs, text) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
}
export function quoteItems(input: PricingDraft, products: Candidate[]) {
  if (new Set(input.lines.map(l => l.versionId)).size !== input.lines.length)
    throw businessError('请合并同一 SKU 的数量')
  return input.lines.map((l) => {
    const p = products.find(x => x.versionId === l.versionId)
    if (!p?.currency || p.currency !== products[0].currency)
      throw businessError('商品版本已失效、未发布或币种不一致，请重新选择')
    if (l.quantity < p.moq) throw businessError(p.code + ' 未达到起订量')
    return {
      isCustom: false,
      skuId: p.skuId,
      skuVersionId: p.versionId,
      itemName: ((input.language === 'zh' && p.zh) || p.title).slice(0, 200),
      unit: p.unit,
      moq: p.moq,
      quantity: l.quantity,
      unitPrice: l.price,
    }
  })
}
