/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心通用纯工具：规范化 JSON 序列化、SKU 规格 SHA-256 哈希计算与图片魔数校验
 */
import { createHash } from 'node:crypto'

import type { I18nText } from './pim.constants'

export interface SkuContentHashInput {
  nameI18n: I18nText
  unit: string
  moq: number
  referencePrice: number | string | null | undefined
  currency: string
  hsCode: string | null | undefined
  specs: Record<string, unknown>
  images: string[]
}

/**
 * 规范化 JSON 序列化：递归按字典序排列对象键，消除属性顺序差异对哈希的影响。
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || value === undefined)
    return 'null'
  if (typeof value !== 'object')
    return JSON.stringify(value)
  if (Array.isArray(value))
    return `[${value.map(item => canonicalJsonStringify(item)).join(',')}]`

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const serialized = entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJsonStringify(v)}`)
  return `{${serialized.join(',')}}`
}

/** 统一数值价格为 4 位小数字符串或 null，避免 PG numeric(14,4) 与 JS number 精度表示差异 */
export function normalizeReferencePrice(
  price: number | string | null | undefined,
): string | null {
  if (price === null || price === undefined || price === '')
    return null
  const num = Number(price)
  if (!Number.isFinite(num))
    return null
  return num.toFixed(4)
}

/** 计算 SKU 规格内容 SHA-256 摘要，用于不可变版本去重与导入增量比对 */
export function computeSkuContentHash(input: SkuContentHashInput): string {
  const normalized = {
    nameI18n: input.nameI18n ?? {},
    unit: input.unit.trim(),
    moq: Number(input.moq ?? 1),
    referencePrice: normalizeReferencePrice(input.referencePrice),
    currency: (input.currency || 'USD').trim().toUpperCase(),
    hsCode: input.hsCode ? input.hsCode.trim() : null,
    specs: input.specs ?? {},
    images: input.images ?? [],
  }
  return createHash('sha256').update(canonicalJsonStringify(normalized)).digest('hex')
}

/** 根据文件魔数识别合法图片格式，不信任 Content-Type 响应头 */
export function detectImageMimeByMagicBytes(
  buffer: Buffer,
): { mime: string, ext: string } | null {
  if (buffer.length < 12)
    return null

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    return { mime: 'image/jpeg', ext: 'jpg' }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89
    && buffer[1] === 0x50
    && buffer[2] === 0x4e
    && buffer[3] === 0x47
    && buffer[4] === 0x0d
    && buffer[5] === 0x0a
    && buffer[6] === 0x1a
    && buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' }
  }

  // GIF87a / GIF89a
  const gifHeader = buffer.subarray(0, 6).toString('ascii')
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a')
    return { mime: 'image/gif', ext: 'gif' }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' }
  }

  return null
}

/** 构造导入/检索时的历史别名命中提示语 */
export function formatAliasMatchHint(aliasCode: string, currentSkuCode: string): string {
  return `命中历史编码 ${aliasCode} -> 当前编码 ${currentSkuCode}`
}
