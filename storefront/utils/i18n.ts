/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Storefront 双语界面词典与多语言字段读取辅助函数
 */

import type { I18nMap, StorefrontLocale } from '~/types/storefront'

const MESSAGES = {
  en: {
    home: 'Home',
    products: 'Products',
    contact: 'Contact',
    inquiryCart: 'Inquiry List',
    addToInquiry: 'Add to Inquiry List',
    addedToInquiry: 'Added',
    viewDetails: 'View Details',
    submitInquiry: 'Submit Inquiry',
    submitting: 'Submitting...',
    inquirySuccessTitle: 'Inquiry Received',
    inquirySuccessDesc: 'Thank you! Our sales team will review your requirements shortly. Reference No:',
    sendAnotherInquiry: 'Send Another Inquiry',
    selectedSkus: 'Selected Products / SKUs',
    noSkusSelected: 'No SKUs selected yet. You can select SKUs from our product catalog or describe custom requirements below.',
    remove: 'Remove',
    quantity: 'Qty',
    unit: 'Unit',
    customRequirement: 'Custom Spec / Note',
    buyerInfo: 'Your Contact Information',
    fullName: 'Full Name',
    companyName: 'Company Name',
    email: 'Business Email',
    phone: 'Phone / WhatsApp',
    country: 'Country / Region',
    messageBody: 'Project Requirements & Message',
    requiredField: 'Please fill in all required fields.',
    needContactMethod: 'Please provide at least an email address or phone/WhatsApp number.',
    invalidEmail: 'Please enter a valid email address.',
    needMessageOrSku: 'Please select at least one SKU or enter your requirements.',
    previewBanner: 'Draft Preview Mode — Not indexed by search engines',
    whatsappChat: 'WhatsApp',
    emailUs: 'Email Us',
    searchProducts: 'Search products by name or keyword...',
    search: 'Search',
    allCategories: 'All',
    productLoadError: 'Unable to load products. Please try again later.',
    noProducts: 'No products available.',
    specifications: 'Specifications',
    skuTable: 'Available SKUs & Specifications',
    selectSkuTip: 'Select one or more SKUs and quantities to add to your inquiry list.',
    addSelectedToInquiry: 'Add Selected SKUs to Inquiry List',
    moq: 'MOQ',
    skuCode: 'SKU Code',
    skuName: 'Specification',
    previousPage: 'Previous',
    nextPage: 'Next',
    emptyCart: 'Your inquiry list is empty.',
    browseProducts: 'Browse Products',
    proceedToInquiry: 'Proceed to Inquiry Form',
    clearList: 'Clear List',
    allRightsReserved: 'All rights reserved.',
    categories: 'Categories',
    buyingGuide: 'Buying Guide',
    modelComparison: 'Model Comparison & Parameters',
    productFaq: 'Frequently Asked Questions',
    oemOdmTitle: 'OEM / ODM Customization',
    oemOdmSubtitle: 'Tailored branding, materials, packaging, and compliance support for global B2B buyers.',
    oemOdmInquiryTitle: 'Request Custom OEM / ODM Quote',
    oemOdmInquiryDesc: 'Share your target models, customization details, and estimated volume. Our engineering & export team will respond within 24 hours.',
    filterReset: 'Reset Filters',
    backToProducts: 'Back to All Products',
    keyParameters: 'Key Parameters',
  },
  'zh-CN': {
    home: '首页',
    products: '产品中心',
    contact: '联系我们',
    inquiryCart: '询盘清单',
    addToInquiry: '加入询盘清单',
    addedToInquiry: '已加入',
    viewDetails: '查看详情',
    submitInquiry: '提交询盘',
    submitting: '提交中...',
    inquirySuccessTitle: '询盘已受理',
    inquirySuccessDesc: '感谢您的咨询！我们的外贸专员将尽快与您联系。您的受理编号：',
    sendAnotherInquiry: '继续提交新询盘',
    selectedSkus: '已选产品 / SKU 清单',
    noSkusSelected: '暂未选择具体 SKU，您可前往产品目录勾选，或直接在下方描述定制需求。',
    remove: '移除',
    quantity: '数量',
    unit: '单位',
    customRequirement: '规格备注 / 定制要求',
    buyerInfo: '联系信息',
    fullName: '您的姓名',
    companyName: '公司名称',
    email: '企业邮箱',
    phone: '电话 / WhatsApp',
    country: '国家 / 地区',
    messageBody: '采购需求说明',
    requiredField: '请填写完整必填项。',
    needContactMethod: '请至少填写企业邮箱或电话/WhatsApp 联系方式之一。',
    invalidEmail: '请输入有效的邮箱地址。',
    needMessageOrSku: '请至少勾选一个 SKU 或填写采购需求说明。',
    previewBanner: '草稿预览模式 — 已屏蔽搜索引擎抓取与公共缓存',
    whatsappChat: 'WhatsApp 咨询',
    emailUs: '邮件联系',
    searchProducts: '输入产品名称或关键词搜索...',
    search: '搜索',
    allCategories: '全部',
    productLoadError: '产品加载失败，请稍后重试。',
    noProducts: '暂无已上架产品。',
    specifications: '产品规格参数',
    skuTable: '可选 SKU 与规格明细',
    selectSkuTip: '勾选一个或多个 SKU 并设置数量后加入询盘清单。',
    addSelectedToInquiry: '将所选 SKU 加入询盘清单',
    moq: '起订量',
    skuCode: 'SKU 编码',
    skuName: '规格名称',
    previousPage: '上一页',
    nextPage: '下一页',
    emptyCart: '询盘清单为空。',
    browseProducts: '浏览产品目录',
    proceedToInquiry: '前往填写询盘表单',
    clearList: '清空清单',
    allRightsReserved: '版权所有。',
    categories: '产品分类',
    buyingGuide: '选购指南',
    modelComparison: '型号对比与参数',
    productFaq: '常见问题（FAQ）',
    oemOdmTitle: 'OEM / ODM 定制服务',
    oemOdmSubtitle: '面向全球 B2B 采购商提供品牌贴牌、材质配色、包装定制与合规认证支持。',
    oemOdmInquiryTitle: '提交 OEM / ODM 定制询盘',
    oemOdmInquiryDesc: '请告知意向型号、定制工艺、Logo 与预计采购量，我们的工程与外贸团队将在 24 小时内回复。',
    filterReset: '重置筛选',
    backToProducts: '返回全部产品',
    keyParameters: '核心参数',
  },
} as const

export type UiMessageKey = keyof (typeof MESSAGES)['en']

export function getUiText(locale: StorefrontLocale, key: UiMessageKey): string {
  return MESSAGES[locale]?.[key] ?? MESSAGES.en[key]
}

/** 从多语言映射对象中按当前语言提取文本，自动回退英文或首个非空值 */
export function pickI18nText(
  i18nMap: I18nMap | undefined | null,
  locale: StorefrontLocale,
  fallback = '',
): string {
  if (!i18nMap || typeof i18nMap !== 'object')
    return fallback
  const direct = i18nMap[locale]
  if (typeof direct === 'string' && direct.trim())
    return direct
  const en = i18nMap.en
  if (typeof en === 'string' && en.trim())
    return en
  const zh = i18nMap['zh-CN']
  if (typeof zh === 'string' && zh.trim())
    return zh
  for (const val of Object.values(i18nMap)) {
    if (typeof val === 'string' && val.trim())
      return val
  }
  return fallback
}
