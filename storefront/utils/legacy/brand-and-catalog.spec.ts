import { describe, expect, it } from 'vitest'

import {
  capMaterials,
  filterLegacyProducts,
  formatWhatsAppNumber,
  productDetails,
  projectLegacyCategories,
  projectLegacyProducts,
  resolveLegacySafetyRedirect,
} from './brand-and-catalog'

describe('legacy brand-and-catalog 1:1 projection & filter rules', () => {
  it('formats WhatsApp numbers & resolves legacy sentra-* safety slugs', () => {
    expect(formatWhatsAppNumber('8613812345678')).toBe('+86 138 1234 5678')
    expect(resolveLegacySafetyRedirect('sentra-fir-001')).toBe('safetybackpack-fir-001')
    expect(resolveLegacySafetyRedirect('safetybackpack-fir-001')).toBeNull()
  })

  it('projects product parameters with unit, SKU _parameters, and filters by Cap material / Application / Material', () => {
    const categories = projectLegacyCategories([
      {
        id: 'cat-root',
        parentId: null,
        slug: 'drinkware',
        nameI18n: { en: 'Drinkware' },
      },
      {
        id: 'cat-child',
        parentId: 'cat-root',
        slug: 'kids-bottles',
        nameI18n: { en: 'Kids Bottles' },
      },
    ], 'en')

    const products = projectLegacyProducts([
      {
        id: 'sp-1',
        productId: 'p-1',
        siteSlug: 'dino-bottle',
        spuCode: 'POE-01',
        titleI18n: { en: 'Dino Insulated Bottle' },
        summaryI18n: { en: 'Double wall 316 stainless steel' },
        descriptionI18n: { en: 'Overview paragraph.\n\nFeatures\nLeakproof lid' },
        model: 'POE-DINO',
        manufacturerModel: 'M-DINO-450',
        material: '316 Stainless Steel',
        applications: ['School', 'Outdoor'],
        categoryIds: ['cat-child'],
        publicLocales: ['en'],
        parameters: [
          { name: { en: 'Capacity' }, value: { en: '450' }, unit: 'mL' },
        ],
        featuresI18n: [{ en: 'BPA-free lid' }],
        gallery: [{ url: '/api/media/file/dino.jpg', altI18n: { en: 'Dino Bottle' } }],
        skus: [
          {
            id: 'sku-1',
            skuCode: 'POE-DINO-GRN',
            specs: {
              _parameters: [
                { labelI18n: { en: 'Color' }, value: 'Green', unit: '' },
                { labelI18n: { en: 'Cap material' }, value: 'Silicone', unit: '' },
              ],
            },
          },
        ],
      },
    ], categories, {
      id: 'site-poe',
      code: 'poenyhome',
      name: 'poenyhome',
      locales: ['en'],
      defaultLocale: 'en',
    }, 'en')

    expect(products).toHaveLength(1)
    expect(products[0]!.parameters).toEqual([{ label: 'Capacity', value: '450', unit: 'mL' }])
    expect(capMaterials(products[0]!)).toEqual(['Silicone'])

    // Root category descendant filtering
    expect(filterLegacyProducts(products, categories, new URLSearchParams({ category: 'drinkware' }))).toHaveLength(1)
    // Cap material filtering
    expect(filterLegacyProducts(products, categories, new URLSearchParams({ cap: 'Silicone' }))).toHaveLength(1)
    expect(filterLegacyProducts(products, categories, new URLSearchParams({ cap: 'PVC' }))).toHaveLength(0)

    const details = productDetails(products[0]!, {
      model: 'Model',
      productBrand: 'Brand',
      material: 'Material',
      application: 'Application',
    })
    expect(details.overview).toEqual(['Overview paragraph.'])
    expect(details.lists).toEqual([{ title: 'Features', items: ['Leakproof lid'] }])
    expect(details.rows).toEqual([
      { label: 'Model', value: 'M-DINO-450', unit: '' },
      { label: 'Material', value: '316 Stainless Steel', unit: '' },
      { label: 'Capacity', value: '450', unit: 'mL' },
    ])
  })
})
