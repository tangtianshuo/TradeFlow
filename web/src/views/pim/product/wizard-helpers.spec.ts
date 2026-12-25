import { describe, expect, it } from 'vitest'

import {
  buildCardParameterPreview,
  buildProductDraftPreviewUrl,
  generateSuggestedSpuCode,
  slugifyProductName,
} from '@/views/pim/product/wizard-helpers'

describe('五步向导式建品与上架辅助函数', () => {
  it('英文产品名应归一化为干净的 kebab-case URL slug 并在英文为空时回退编码', () => {
    expect(slugifyProductName('18L Wildland Firefighting Backpack (Cordura/TPU)')).toBe(
      '18l-wildland-firefighting-backpack-cordura-tpu',
    )
    expect(slugifyProductName('   ', 'SPU_POE_450ML')).toBe('spu-poe-450ml')
  })

  it('建议 SPU 编码应按品类倾向携带语义前缀', () => {
    const d = new Date('2026-12-25T10:00:00Z')
    expect(generateSuggestedSpuCode('firefighting', d)).toMatch(/^SPU-FIRE-1225-\d{3}$/)
    expect(generateSuggestedSpuCode('drinkware', d)).toMatch(/^SPU-DRINK-1225-\d{3}$/)
    expect(generateSuggestedSpuCode('custom', d)).toMatch(/^SPU-ITEM-1225-\d{3}$/)
  })

  it('商品卡片参数预览应提取主材质与排名前 2 行有效参数并自动回退英文数值', () => {
    const preview = buildCardParameterPreview(
      '316 Stainless Steel',
      [
        { nameEn: 'Capacity', nameZh: '容量', valueEn: '450', valueZh: '', unit: 'mL' },
        { nameEn: 'Weight', nameZh: '净重', valueEn: '265', valueZh: '265', unit: 'g' },
        { nameEn: 'Height', nameZh: '高度', valueEn: '210', valueZh: '210', unit: 'mm' },
      ],
      'zh-CN',
    )
    expect(preview).toBe('[眉标材质: 316 Stainless Steel]  容量 450 mL · 净重 265 g')
  })

  it('草稿预览链接应按站点多语言路由模式拼装，并在本地/带端口主机使用 http://', () => {
    expect(
      buildProductDraftPreviewUrl({
        host: 'www.poenyhome.com',
        locale: 'en',
        siteSlug: '450ml-vacuum-tumbler',
        previewToken: 'tok_123',
        urlLocaleMode: 'prefix',
      }),
    ).toBe('https://www.poenyhome.com/en/products/450ml-vacuum-tumbler?preview_token=tok_123')

    expect(
      buildProductDraftPreviewUrl({
        host: 'poenyhome.local',
        locale: 'zh-CN',
        siteSlug: '450ml-vacuum-tumbler',
        previewToken: 'tok_123',
        urlLocaleMode: 'query',
      }),
    ).toBe('http://poenyhome.local/products/450ml-vacuum-tumbler?lang=zh-CN&preview_token=tok_123')

    expect(
      buildProductDraftPreviewUrl({
        host: 'localhost:3100',
        locale: 'en',
        siteSlug: 'fire-pack',
        previewToken: 'tok_456',
      }),
    ).toBe('http://localhost:3100/en/products/fire-pack?preview_token=tok_456')

    expect(
      buildProductDraftPreviewUrl({
        host: '127.0.0.1',
        locale: 'en',
        siteSlug: 'fire-pack',
        previewToken: 'tok_456',
      }),
    ).toBe('http://127.0.0.1/en/products/fire-pack?preview_token=tok_456')
  })
})
