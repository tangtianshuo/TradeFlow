/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 旧站核心公开页兜底内容与 8 个双语 FAQ（确保 /about、/contact、/enquiry、/privacy、/terms、/solutions、/resources 及 /resources/:slug 在 CMS 未配置时仍返回 200）
 */

import { escapeHtml, safeDecodeURIComponent } from './api'

import type { StorefrontLocale, StorefrontPageBlock } from '~/types/storefront'

export interface BilingualFaqEntry {
  question: Record<StorefrontLocale, string>
  answer: Record<StorefrontLocale, string>
}

export const CORE_BILINGUAL_FAQS: BilingualFaqEntry[] = [
  {
    question: {
      en: 'What is the minimum order quantity (MOQ) for standard and custom orders?',
      'zh-CN': '标准现货与定制订单的起订量（MOQ）分别是多少？',
    },
    answer: {
      en: 'Standard models typically start from 50–100 units per SKU, while OEM/ODM custom branding or color-matched orders start from 300–500 units depending on material and tooling requirements.',
      'zh-CN': '标准常规型号起订量通常为单个 SKU 50–100 件；OEM/ODM 贴牌、定制配色或开模定制订单通常为 300–500 件起，具体视材质与工艺要求而定。',
    },
  },
  {
    question: {
      en: 'Do you support OEM/ODM logo printing, custom colors, and private packaging?',
      'zh-CN': '是否支持 OEM/ODM Logo 定制、专色配色与品牌独立包装？',
    },
    answer: {
      en: 'Yes. We provide silk-screen, woven label, rubber patch, embroidery, Pantone color matching, custom hangtags, and retail-ready outer cartons tailored to your brand guidelines.',
      'zh-CN': '支持。我们提供丝印、织标、胶章、刺绣、潘通专色定制、定制吊牌及商超零售级外箱包装等全流程定制服务。',
    },
  },
  {
    question: {
      en: 'How long does sample development and mass production take?',
      'zh-CN': '打样周期与大货生产交期一般需要多久？',
    },
    answer: {
      en: 'In-stock samples ship within 3–5 business days. Custom pre-production samples take 7–12 days, and bulk production generally requires 25–35 days after sample approval and deposit.',
      'zh-CN': '常规现货样品 3–5 个工作日内寄出；定制产前样约 7–12 天；大货生产在确认样品并收到定金后一般为 25–35 天。',
    },
  },
  {
    question: {
      en: 'What international safety and quality certifications do your products meet?',
      'zh-CN': '产品符合哪些国际安全与质量合规认证标准？',
    },
    answer: {
      en: 'Our products can be supplied with REACH, RoHS, CPSIA, EN 13356 / ANSI high-visibility, or ISO 9001 factory quality documentation based on destination market regulations.',
      'zh-CN': '可根据目的国法规要求提供 REACH、RoHS、CPSIA、EN 13356 / ANSI 高可视反光标准及 ISO 9001 工厂质量体系检验报告。',
    },
  },
  {
    question: {
      en: 'How do you control product quality before shipment?',
      'zh-CN': '出货前如何保障大货品质与检验标准？',
    },
    answer: {
      en: 'Every batch undergoes incoming fabric inspection, in-line sewing & hardware checks, and AQL 2.5 final pre-shipment inspection. Third-party inspections (SGS, BV, Intertek) are welcome.',
      'zh-CN': '每批次产品均执行来料检验、产线缝制与五金抽检及 AQL 2.5 出货终检，并支持 SGS、BV、Intertek 等第三方验货机构驻厂验货。',
    },
  },
  {
    question: {
      en: 'What payment terms and trade terms (Incoterms) do you accept?',
      'zh-CN': '支持哪些贸易术语（Incoterms）与付款方式？',
    },
    answer: {
      en: 'We support EXW, FOB, CIF, and DDP shipping terms. Standard payment terms are T/T (30% deposit, 70% before shipment or against B/L copy) and irrevocable L/C for qualified bulk orders.',
      'zh-CN': '支持 EXW、FOB、CIF 及 DDP 门到门条款。常规付款方式为 T/T（30% 定金，70% 出货前或见提单副本付清），大宗订单可协商不可撤销信用证（L/C）。',
    },
  },
  {
    question: {
      en: 'Can I combine multiple models or SKUs in one trial order or container?',
      'zh-CN': '是否支持多个型号或不同 SKU 混批试单或拼柜出货？',
    },
    answer: {
      en: 'Yes. You can add multiple SKUs to your Inquiry List on this site to request a consolidated quotation, mixed-SKU trial order, or FCL/LCL shipping plan.',
      'zh-CN': '可以。您可以在本站将多个产品或 SKU 加入“询盘清单”一次性提交，我们将为您制定混批试单报价及整柜/拼箱物流方案。',
    },
  },
  {
    question: {
      en: 'How quickly will your team respond to an RFQ or technical inquiry?',
      'zh-CN': '提交询盘或技术咨询后多久能收到报价回复？',
    },
    answer: {
      en: 'Our export specialists review every inquiry and respond within 12–24 business hours with formal FOB/DDP pricing, lead times, and spec sheets.',
      'zh-CN': '我们的外贸与工程团队会在 12–24 个工作小时内回复正式 FOB/DDP 报价单、交期计划与规格参数表。',
    },
  },
]

export interface FallbackPageDefinition {
  title: Record<StorefrontLocale, string>
  description: Record<StorefrontLocale, string>
  showInquiryForm?: boolean
  showFaqs?: boolean
  blocks: StorefrontPageBlock[]
}

const CORE_PUBLIC_SLUGS = new Set([
  '/about',
  '/contact',
  '/enquiry',
  '/privacy',
  '/terms',
  '/solutions',
  '/resources',
])

export function isKnownPublicFallbackSlug(slug: string): boolean {
  if (CORE_PUBLIC_SLUGS.has(slug))
    return true
  return slug.startsWith('/resources/') && slug.length > '/resources/'.length
}

export function buildFaqBlock(locale: StorefrontLocale): StorefrontPageBlock {
  return {
    blockKey: 'core-bilingual-faq',
    blockType: 'FAQ',
    content: {
      title: locale === 'zh-CN' ? '常见问题解答（FAQ）' : 'Frequently Asked Questions',
      items: CORE_BILINGUAL_FAQS.map(item => ({
        question: item.question[locale] || item.question.en,
        answer: item.answer[locale] || item.answer.en,
      })),
    },
  }
}

export function resolveFallbackPage(
  slug: string,
  siteName: string,
): FallbackPageDefinition | null {
  if (!isKnownPublicFallbackSlug(slug))
    return null

  const brand = siteName || 'TradeFlow'
  const safeBrandHtml = escapeHtml(brand)

  if (slug === '/about') {
    return {
      title: { en: `About ${brand}`, 'zh-CN': `关于 ${brand}` },
      description: {
        en: `Learn about ${brand}'s manufacturing capabilities, quality management, and global B2B export experience.`,
        'zh-CN': `了解 ${brand} 的研发制造实力、品质管控体系与全球 B2B 出口服务经验。`,
      },
      showFaqs: true,
      blocks: [
        {
          blockKey: 'about-hero',
          blockType: 'HERO',
          contentI18n: {
            en: {
              title: `About ${brand}`,
              subtitle: 'Reliable factory-direct manufacturing, strict quality inspection, and responsive OEM/ODM engineering for global distributors and brand owners.',
              ctaLabel: 'Explore Products',
              ctaHref: '/products',
            },
            'zh-CN': {
              title: `关于 ${brand}`,
              subtitle: '面向全球品牌商与渠道采购商提供源头工厂直供、严苛品质检验与高效 OEM/ODM 定制工程服务。',
              ctaLabel: '浏览产品中心',
              ctaHref: '/products',
            },
          },
        },
        {
          blockKey: 'about-features',
          blockType: 'FEATURE_LIST',
          contentI18n: {
            en: {
              title: 'Why Global Buyers Partner With Us',
              items: [
                { title: 'Integrated Production', description: 'In-house R&D, sampling workshop, and scalable assembly lines ensure consistent lead times.' },
                { title: 'Strict Quality Assurance', description: 'Multi-stage QC from incoming materials to AQL 2.5 pre-shipment inspection.' },
                { title: 'Global Export Compliance', description: 'Full support for REACH, RoHS, CPSIA, and destination-specific labeling requirements.' },
              ],
            },
            'zh-CN': {
              title: '核心制造与服务优势',
              items: [
                { title: '研产一体化制造', description: '自有打样车间与规模化装配产线，保障大货品质与交期稳定性。' },
                { title: '全链路质量管控', description: '从来料检验、产线巡检到 AQL 2.5 出货终检，全程可追溯。' },
                { title: '全球出口合规经验', description: '支持 REACH、RoHS、CPSIA 等多国检测标准与合规包装标识。' },
              ],
            },
          },
        },
      ],
    }
  }

  if (slug === '/contact' || slug === '/enquiry') {
    return {
      title: {
        en: slug === '/enquiry' ? `Request a Quote - ${brand}` : `Contact ${brand}`,
        'zh-CN': slug === '/enquiry' ? `在线询盘报价 - ${brand}` : `联系 ${brand}`,
      },
      description: {
        en: `Contact ${brand} for product specifications, OEM/ODM customization, samples, and wholesale quotations.`,
        'zh-CN': `联系 ${brand} 获取产品规格表、OEM/ODM 定制方案、样品寄送与批量采购报价。`,
      },
      showInquiryForm: true,
      showFaqs: true,
      blocks: [
        {
          blockKey: 'contact-hero',
          blockType: 'HERO',
          contentI18n: {
            en: {
              title: slug === '/enquiry' ? 'Request a Wholesale or OEM Quote' : 'Contact Our Export Team',
              subtitle: 'Submit your target SKUs, quantities, or custom specifications below. We respond to all business inquiries within 24 hours.',
            },
            'zh-CN': {
              title: slug === '/enquiry' ? '获取批发与 OEM 定制报价' : '联系我们的外贸专员',
              subtitle: '请在下方提交意向型号、预计采购量或定制说明，我们将在 24 小时内为您提供正式报价与样品方案。',
            },
          },
        },
      ],
    }
  }

  if (slug === '/solutions') {
    return {
      title: { en: `Industry Solutions - ${brand}`, 'zh-CN': `行业解决方案 - ${brand}` },
      description: {
        en: `Discover tailored B2B product and supply-chain solutions offered by ${brand}.`,
        'zh-CN': `探索 ${brand} 面向不同应用场景与渠道客户定制的 B2B 产品与供应链解决方案。`,
      },
      showInquiryForm: true,
      blocks: [
        {
          blockKey: 'solutions-hero',
          blockType: 'HERO',
          contentI18n: {
            en: {
              title: 'Tailored B2B Supply Solutions',
              subtitle: 'From safety & institutional procurement to retail private-label lines, we engineer dependable solutions at scale.',
              ctaLabel: 'View OEM/ODM Capabilities',
              ctaHref: '/oem-odm',
            },
            'zh-CN': {
              title: '面向多场景的 B2B 行业解决方案',
              subtitle: '覆盖商超零售自有品牌、企业安全防护采购与跨境渠道供货，提供从选型到交付的一站式方案。',
              ctaLabel: '查看 OEM/ODM 定制服务',
              ctaHref: '/oem-odm',
            },
          },
        },
        {
          blockKey: 'solutions-list',
          blockType: 'FEATURE_LIST',
          contentI18n: {
            en: {
              title: 'Core Solution Tracks',
              items: [
                { title: 'Brand & Retail OEM/ODM', description: 'Custom colors, logos, barcoded retail packaging, and seasonal collection updates.' },
                { title: 'Safety & Enterprise Procurement', description: 'Durable, high-visibility and compliant equipment designed for demanding work environments.' },
                { title: 'Cross-Border & Distributor Supply', description: 'Flexible MOQ, consolidated multi-SKU shipments, and export-ready documentation.' },
              ],
            },
            'zh-CN': {
              title: '核心业务场景',
              items: [
                { title: '品牌商与商超贴牌定制', description: '支持专色开发、品牌标识工艺、条码包装及年度新品迭代。' },
                { title: '企业与工程安全防护采购', description: '满足高强度作业环境与合规可视标准的耐用型防护产品。' },
                { title: '跨境电商与区域分销供货', description: '支持多 SKU 混批、弹性起订量与完整出口清关单证。' },
              ],
            },
          },
        },
      ],
    }
  }

  if (slug === '/privacy') {
    return {
      title: { en: `Privacy Policy - ${brand}`, 'zh-CN': `隐私政策 - ${brand}` },
      description: {
        en: `How ${brand} collects, uses, and protects business inquiry and website visitor information.`,
        'zh-CN': `${brand} 关于收集、使用与保护商务询盘及网站访客信息的隐私政策说明。`,
      },
      blocks: [
        {
          blockKey: 'privacy-content',
          blockType: 'RICH_TEXT',
          contentI18n: {
            en: {
              title: 'Privacy Policy',
              html: `<p>${safeBrandHtml} respects your privacy and processes business contact information solely to respond to product inquiries, prepare quotations, and fulfill commercial communications.</p><h3>Information We Collect</h3><p>When you submit an inquiry form, we collect your name, business email, company name, phone/WhatsApp number, country, and selected product requirements.</p><h3>Data Protection & Retention</h3><p>We do not sell personal data to third parties. Access to inquiry records is restricted to authorized sales and customer support personnel.</p>`,
            },
            'zh-CN': {
              title: '隐私政策',
              html: `<p>${safeBrandHtml} 高度重视您的隐私安全，仅在回复产品询盘、提供报价及履行商务沟通之必要范围内处理您的联系信息。</p><h3>我们收集的信息</h3><p>当您提交询盘表单时，我们会收集您的姓名、企业邮箱、公司名称、联系电话/WhatsApp、国家/地区以及意向产品与采购需求。</p><h3>数据保护与留存</h3><p>我们绝不向第三方出售您的个人或企业数据，仅限授权的销售与客户支持人员访问相关询盘记录。</p>`,
            },
          },
        },
      ],
    }
  }

  if (slug === '/terms') {
    return {
      title: { en: `Terms & Conditions - ${brand}`, 'zh-CN': `服务条款 - ${brand}` },
      description: {
        en: `Terms of use and commercial inquiry guidelines for ${brand}.`,
        'zh-CN': `${brand} 网站使用条款与商务询盘合作须知。`,
      },
      blocks: [
        {
          blockKey: 'terms-content',
          blockType: 'RICH_TEXT',
          contentI18n: {
            en: {
              title: 'Terms & Conditions',
              html: `<p>Product specifications, reference prices, and minimum order quantities displayed on ${safeBrandHtml} are provided for B2B reference and are subject to final confirmation in a formal Proforma Invoice (PI) or sales contract.</p><h3>Intellectual Property</h3><p>All product photography, technical descriptions, and brand assets on this website remain the property of ${safeBrandHtml} or their respective licensors.</p>`,
            },
            'zh-CN': {
              title: '服务条款',
              html: `<p>${safeBrandHtml} 网站展示的产品规格参数、参考价格与起订量仅供 B2B 采购参考，具体交易条件以双方正式确认的形式发票（PI）或销售合同为准。</p><h3>知识产权声明</h3><p>本网站内的产品图片、技术文档与品牌素材均归 ${safeBrandHtml} 或其合法授权方所有，未经许可不得擅自转载或用于商业用途。</p>`,
            },
          },
        },
      ],
    }
  }

  // /resources 或 /resources/:slug
  const isDetail = slug.startsWith('/resources/')
  const articleSlug = isDetail ? safeDecodeURIComponent(slug.slice('/resources/'.length)) : ''
  const formattedTopic = articleSlug
    .split('-')
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
  const safeTopicHtml = escapeHtml(formattedTopic)

  return {
    title: {
      en: isDetail ? `${formattedTopic} - Resources | ${brand}` : `Resources & Buying Guides - ${brand}`,
      'zh-CN': isDetail ? `${formattedTopic} - 资料中心 | ${brand}` : `采购指南与资料中心 - ${brand}`,
    },
    description: {
      en: `Technical guides, sourcing checklists, compliance insights, and frequently asked questions from ${brand}.`,
      'zh-CN': `来自 ${brand} 的选型指南、采购清单、合规标准解读与常见问答。`,
    },
    showFaqs: true,
    blocks: [
      {
        blockKey: 'resources-hero',
        blockType: 'HERO',
        contentI18n: {
          en: {
            title: isDetail ? formattedTopic : 'Resources, Buying Guides & FAQs',
            subtitle: isDetail
              ? 'Practical B2B sourcing reference covering specifications, quality checkpoints, and OEM/ODM preparation.'
              : 'Explore sourcing guides, compliance checklists, and answers to the most common B2B procurement questions.',
            ctaLabel: 'Browse Product Catalog',
            ctaHref: '/products',
          },
          'zh-CN': {
            title: isDetail ? formattedTopic : '采购指南、技术资料与常见问题',
            subtitle: isDetail
              ? '面向 B2B 采购团队的选型参数说明、品质验货要点与 OEM/ODM 定制准备指南。'
              : '浏览产品选型指南、国际合规清单与外贸采购常见问答，助力高效决策。',
            ctaLabel: '浏览产品目录',
            ctaHref: '/products',
          },
        },
      },
      ...(isDetail
        ? [{
          blockKey: 'resource-article-body',
          blockType: 'RICH_TEXT',
          contentI18n: {
            en: {
              title: 'Key Sourcing Considerations',
              html: `<p>When evaluating suppliers for <strong>${safeTopicHtml}</strong>, confirm material durability, compliance documentation, sample lead time, and carton packing efficiency before placing bulk orders.</p><p>Need product datasheets or customized recommendations? Add your target SKUs to the Inquiry List or contact our specialists directly.</p>`,
            },
            'zh-CN': {
              title: '核心采购评估要点',
              html: `<p>在评估 <strong>${safeTopicHtml}</strong> 相关产品与供应商时，建议重点核验面料与五金耐久度、目的国合规认证文件、打样周期及装箱率参数。</p><p>如需完整规格书或定制选型建议，欢迎将意向 SKU 加入询盘清单或直接联系我们的外贸团队。</p>`,
            },
          },
        }]
        : []),
    ],
  }
}
