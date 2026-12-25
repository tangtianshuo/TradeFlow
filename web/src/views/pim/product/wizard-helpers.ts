/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 五步全链路向导式新增独立站产品纯函数辅助工具（编码建议、URL Slug 归一化、卡片规格摘要实时预览与草稿预览链接拼装）
 */

export type WizardCategoryPreset = 'firefighting' | 'drinkware' | 'custom'

export interface WizardEditableParameter {
  nameEn: string
  nameZh: string
  valueEn: string
  valueZh: string
  unit: string
}

/**
 * 按品类倾向生成带日期戳的建议 SPU 编码
 */
export function generateSuggestedSpuCode(preset: WizardCategoryPreset, now = new Date()): string {
  const prefix =
    preset === 'firefighting' ? 'SPU-FIRE' : preset === 'drinkware' ? 'SPU-DRINK' : 'SPU-ITEM'
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const rand = String(Math.floor(100 + Math.random() * 900))
  return `${prefix}-${mm}${dd}-${rand}`
}

/**
 * 根据英文产品名（及兜底编码）自动生成干净的站内 URL Slug（kebab-case，最长 120 字符）
 */
export function slugifyProductName(nameEn: string, fallbackCode = ''): string {
  const source = nameEn.trim() || fallbackCode.trim()
  if (!source) {
    return ''
  }
  const normalized = source
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
  return normalized.slice(0, 120).replace(/-+$/g, '')
}

/**
 * 实时计算独立站商品列表卡片上的材质与前 2 项技术参数预览文案
 */
export function buildCardParameterPreview(
  material: string,
  parameters: readonly WizardEditableParameter[],
  locale: 'en' | 'zh-CN' = 'zh-CN',
): string {
  const validTopTwo = parameters
    .map((row) => {
      const label =
        locale === 'zh-CN'
          ? row.nameZh.trim() || row.nameEn.trim()
          : row.nameEn.trim() || row.nameZh.trim()
      const val =
        locale === 'zh-CN'
          ? row.valueZh.trim() || row.valueEn.trim()
          : row.valueEn.trim() || row.valueZh.trim()
      const unit = row.unit.trim()
      if (!label || !val) {
        return ''
      }
      return unit ? `${label} ${val} ${unit}` : `${label} ${val}`
    })
    .filter(Boolean)
    .slice(0, 2)

  const parts: string[] = []
  if (material.trim()) {
    parts.push(`[眉标材质: ${material.trim()}]`)
  }
  if (validTopTwo.length > 0) {
    parts.push(validTopTwo.join(' · '))
  }
  return parts.length > 0 ? parts.join('  ') : '填写主材质与前 2 行参数后，此处将实时预览商品卡片规格摘要'
}

/**
 * 拼装直达该新商品详情页的受控草稿预览 URL
 */
export function buildProductDraftPreviewUrl(options: {
  host: string
  locale: string
  siteSlug: string
  previewToken: string
  urlLocaleMode?: 'prefix' | 'query'
}): string {
  const cleanHost = options.host
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/g, '')
  const hostOnly = cleanHost.replace(/:\d+$/, '').toLowerCase()
  const hasPort = /:\d+$/.test(cleanHost)
  const useHttp =
    hasPort
    || hostOnly === 'localhost'
    || hostOnly === '127.0.0.1'
    || hostOnly.endsWith('.local')
  const protocol = useHttp ? 'http' : 'https'
  const cleanSlug = encodeURIComponent(options.siteSlug.trim())
  const encodedToken = encodeURIComponent(options.previewToken.trim())
  if (options.urlLocaleMode === 'query') {
    return `${protocol}://${cleanHost}/products/${cleanSlug}?lang=${encodeURIComponent(options.locale)}&preview_token=${encodedToken}`
  }
  return `${protocol}://${cleanHost}/${encodeURIComponent(options.locale)}/products/${cleanSlug}?preview_token=${encodedToken}`
}
