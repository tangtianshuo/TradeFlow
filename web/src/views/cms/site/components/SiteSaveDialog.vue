<!--
  作者: Void
  创建: 2026-12-11

  描述: 独立站新增 / 配置编辑弹窗：基础信息、多语言与外链转化配置、首页轮播图可视化管理（非破坏性合并保存）
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? `编辑站点配置 — ${form.code}` : '新建独立站'"
    width="820px"
    top="5vh"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="115px"
    >
      <el-tabs v-model="activeTab">
        <el-tab-pane label="1. 基础与转化配置" name="basic">
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="站点编码" prop="code">
                <el-input
                  v-model="form.code"
                  placeholder="如 poenyhome"
                  maxlength="64"
                  :disabled="!!form.id"
                />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="站点显示名称" prop="name">
                <el-input v-model="form.name" placeholder="如 Poenyhome" maxlength="120" />
              </el-form-item>
            </el-col>
          </el-row>

          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="绑定模板">
                <el-select
                  v-model="form.templateId"
                  clearable
                  placeholder="选择站点模板"
                  style="width: 100%"
                >
                  <el-option
                    v-for="tpl in templates"
                    :key="tpl.id"
                    :label="`${tpl.name} (v${tpl.templateVersion})`"
                    :value="tpl.id"
                  />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="默认产品集合">
                <el-select
                  v-model="form.defaultCollectionId"
                  clearable
                  placeholder="选择产品集合"
                  style="width: 100%"
                >
                  <el-option
                    v-for="col in collections"
                    :key="col.id"
                    :label="`${col.name} (${col.code})`"
                    :value="col.id"
                  />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>

          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="启用语种" prop="locales">
                <el-select
                  v-model="form.locales"
                  multiple
                  filterable
                  allow-create
                  placeholder="如 en, zh-CN"
                  style="width: 100%"
                >
                  <el-option label="English (en)" value="en" />
                  <el-option label="简体中文 (zh-CN)" value="zh-CN" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="默认主语种" prop="defaultLocale">
                <el-select v-model="form.defaultLocale" style="width: 100%">
                  <el-option
                    v-for="loc in form.locales"
                    :key="loc"
                    :label="loc"
                    :value="loc"
                  />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>

          <el-form-item v-if="!form.id" label="初始主域名" prop="primaryHost">
            <el-input
              v-model="form.primaryHost"
              placeholder="如 www.poenyhome.com（可选，后续也可在域名管理添加）"
              maxlength="255"
            />
          </el-form-item>

          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="对外联系邮箱">
                <el-input v-model="form.contactEmail" placeholder="sales@brand.com" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="WhatsApp 入口">
                <el-input v-model="form.whatsapp" placeholder="+8613800138000" />
              </el-form-item>
            </el-col>
          </el-row>

          <el-form-item label="站级 SEO 后缀">
            <el-input v-model="form.seoSuffixEn" placeholder="如 | Manufacturer" />
          </el-form-item>

          <el-divider content-position="left">
            独立站路由、外链白名单与转化配置
          </el-divider>

          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="URL 多语言模式">
                <el-select v-model="form.urlLocaleMode" style="width: 100%">
                  <el-option label="路径前缀 (/{locale}/...)" value="prefix" />
                  <el-option label="查询参数 (?lang=...)" value="query" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="客户询盘自动回执">
                <el-switch v-model="form.autoReceipt" />
              </el-form-item>
            </el-col>
          </el-row>

          <el-form-item label="信任外链域名" prop="trustedDomainsText">
            <el-input
              v-model="form.trustedDomainsText"
              placeholder="逗号分隔，如 alibaba.com, tiktok.com（支持粘贴 URL 自动清洗）"
            />
          </el-form-item>

          <el-row :gutter="16">
            <el-col :span="8">
              <el-form-item label="店铺转化浮标">
                <el-switch v-model="form.shopEnabled" />
              </el-form-item>
            </el-col>
            <el-col :span="16">
              <el-form-item label="浮标按钮文案">
                <el-input v-model="form.shopLabel" placeholder="如 Click to Shop" maxlength="48" />
              </el-form-item>
            </el-col>
          </el-row>

          <el-form-item v-if="form.shopEnabled" label="店铺跳转 URL" prop="shopUrl">
            <el-input v-model="form.shopUrl" placeholder="须以 https:// 开头并命中上方信任外链域名" />
          </el-form-item>

          <el-form-item label="OEM/ODM 引导说明">
            <el-input
              v-model="form.oemDetails"
              type="textarea"
              :rows="2"
              placeholder="选填：Poenyhome 等站点的 OEM/ODM 定制说明"
            />
          </el-form-item>
        </el-tab-pane>

        <el-tab-pane :label="`2. 首页轮播图 (${heroSlides.length})`" name="hero">
          <div style="margin-bottom: 12px">
            <el-button type="primary" plain @click="addHeroSlide">
              + 新增轮播帧
            </el-button>
          </div>

          <div v-if="heroSlides.length === 0" class="hero-empty-box">
            暂未配置自定义首页轮播帧（将展示站点默认首屏视觉）
          </div>

          <div v-else class="hero-slide-list">
            <div
              v-for="(slide, idx) in heroSlides"
              :key="idx"
              class="hero-slide-card"
            >
              <div class="hero-slide-card__header">
                <div class="hero-slide-card__left">
                  <span class="hero-slide-card__title">轮播帧 #{{ idx + 1 }}</span>
                  <el-switch v-model="slide.enabled" active-text="启用" />
                </div>
                <div>
                  <el-button
                    link
                    size="small"
                    :disabled="idx === 0"
                    @click="moveSlide(idx, -1)"
                  >
                    上移
                  </el-button>
                  <el-button
                    link
                    size="small"
                    :disabled="idx === heroSlides.length - 1"
                    @click="moveSlide(idx, 1)"
                  >
                    下移
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="heroSlides.splice(idx, 1)"
                  >
                    删除
                  </el-button>
                </div>
              </div>

              <el-row :gutter="12">
                <el-col :span="16">
                  <el-form-item label="图片地址" label-width="80px">
                    <el-input v-model="slide.imageUrl" placeholder="图片 URL 或 /api/storage/public/... 地址" />
                  </el-form-item>
                </el-col>
                <el-col :span="8">
                  <el-form-item label="跳转分类" label-width="80px">
                    <el-input v-model="slide.categorySlug" placeholder="分类 Slug（可选）" />
                  </el-form-item>
                </el-col>
              </el-row>

              <el-row :gutter="12">
                <el-col :span="12">
                  <el-form-item label="英文主标题" label-width="85px">
                    <el-input v-model="slide.titleEn" placeholder="Hero Title (en)" />
                  </el-form-item>
                  <el-form-item label="英文副标题" label-width="85px">
                    <el-input v-model="slide.descEn" type="textarea" :rows="2" placeholder="Hero Subtitle (en)" />
                  </el-form-item>
                </el-col>
                <el-col :span="12">
                  <el-form-item label="中文主标题" label-width="85px">
                    <el-input v-model="slide.titleZh" placeholder="中文轮播主标题" />
                  </el-form-item>
                  <el-form-item label="中文副标题" label-width="85px">
                    <el-input v-model="slide.descZh" type="textarea" :rows="2" placeholder="中文轮播副标题" />
                  </el-form-item>
                </el-col>
              </el-row>
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        保存配置
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteHeroSlideConfig, CmsSiteVO } from '@/api/cms/site'
import {
  createSiteApi,
  getSiteDetailApi,
  normalizeDomainHost,
  updateSiteApi,
} from '@/api/cms/site'
import type { CmsCollectionVO, CmsTemplateVO } from '@/api/cms/template'

interface EditableHeroSlide {
  enabled: boolean
  imageUrl: string
  imageFilename?: string | null
  imageWidth?: number | null
  imageHeight?: number | null
  imageAltI18n?: Record<string, string>
  categorySlug: string
  categoryNameI18n?: Record<string, string>
  titleEn: string
  titleZh: string
  descEn: string
  descZh: string
}

defineProps<{
  templates: CmsTemplateVO[]
  collections: CmsCollectionVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const activeTab = ref('basic')
const formRef = ref<FormInstance>()

const rawSiteConfig = ref<Record<string, unknown>>({})
const rawContactConfig = ref<Record<string, unknown>>({})
const rawSeoDefaultsI18n = ref<Record<string, unknown>>({})
const heroSlides = ref<EditableHeroSlide[]>([])

const form = reactive({
  id: undefined as string | undefined,
  code: '',
  name: '',
  templateId: null as string | null,
  defaultCollectionId: null as string | null,
  locales: ['en', 'zh-CN'] as string[],
  defaultLocale: 'en',
  primaryHost: '',
  contactEmail: '',
  whatsapp: '',
  seoSuffixEn: '',
  urlLocaleMode: 'prefix' as 'prefix' | 'query',
  autoReceipt: false,
  trustedDomainsText: '',
  shopEnabled: false,
  shopLabel: 'Click to Shop',
  shopUrl: '',
  oemDetails: '',
})

function parseTrustedDomains(rawText: string): {
  domains: string[]
  invalidBareDomain: string | null
} {
  const entries = rawText
    .split(/[,\n]/)
    .map(d => normalizeDomainHost(d))
    .filter(Boolean)
  const unique = [...new Set(entries)]
  for (const domain of unique) {
    const labels = domain.split('.')
    if (labels.length < 2 || labels.some(label => !label)) {
      return { domains: unique, invalidBareDomain: domain }
    }
  }
  return { domains: unique, invalidBareDomain: null }
}

function validateShopUrlAgainstTrustedDomains(shopUrlRaw: string, trustedDomains: string[]): string | null {
  const trimmed = shopUrlRaw.trim()
  if (!trimmed) {
    return null
  }
  if (!trimmed.startsWith('https://')) {
    return '店铺跳转 URL 必须以 https:// 开头'
  }
  let parsedHost = ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') {
      return '店铺跳转 URL 必须使用 HTTPS 协议'
    }
    parsedHost = parsed.hostname.toLowerCase()
  }
  catch {
    return '请输入合法的店铺跳转 URL（如 https://www.alibaba.com/...）'
  }
  if (trustedDomains.length === 0) {
    return '请先在「信任外链域名」中添加该店铺所属域名'
  }
  const matched = trustedDomains.some(
    domain => parsedHost === domain || parsedHost.endsWith(`.${domain}`),
  )
  if (!matched) {
    return `店铺域名「${parsedHost}」未命中信任外链域名白名单，请先添加至上方信任域名`
  }
  return null
}

const rules: FormRules = {
  code: [{ required: true, message: '请输入站点编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入站点显示名称', trigger: 'blur' }],
  locales: [{ type: 'array', required: true, min: 1, message: '至少启用一个语种', trigger: 'change' }],
  defaultLocale: [{ required: true, message: '请选择默认主语种', trigger: 'change' }],
  trustedDomainsText: [
    {
      validator: (_rule, value: string, callback) => {
        const { invalidBareDomain } = parseTrustedDomains(value ?? '')
        if (invalidBareDomain) {
          callback(new Error(`信任域名「${invalidBareDomain}」不能为裸顶级域名，请填写完整域名（如 alibaba.com）`))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  shopUrl: [
    {
      validator: (_rule, value: string, callback) => {
        if (!form.shopEnabled || !(value ?? '').trim()) {
          callback()
          return
        }
        const { domains } = parseTrustedDomains(form.trustedDomainsText)
        const err = validateShopUrlAgainstTrustedDomains(value ?? '', domains)
        if (err) {
          callback(new Error(err))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

async function open(site?: CmsSiteVO): Promise<void> {
  visible.value = true
  activeTab.value = 'basic'
  if (site) {
    const detail = await getSiteDetailApi(site.id).catch(() => site)
    rawSiteConfig.value = detail.siteConfig ? { ...detail.siteConfig } : {}
    rawContactConfig.value = detail.contactConfig ? { ...detail.contactConfig } : {}
    rawSeoDefaultsI18n.value = detail.seoDefaultsI18n ? { ...detail.seoDefaultsI18n } : {}

    form.id = detail.id
    form.code = detail.code
    form.name = detail.name
    form.templateId = detail.templateId
    form.defaultCollectionId = detail.defaultCollectionId
    form.locales = detail.locales?.length ? [...detail.locales] : ['en']
    form.defaultLocale = detail.defaultLocale || form.locales[0]
    form.contactEmail = String(detail.contactConfig?.email ?? '')
    form.whatsapp = String(detail.contactConfig?.whatsapp ?? detail.siteConfig?.whatsapp ?? '')
    form.seoSuffixEn = String((detail.seoDefaultsI18n?.en as Record<string, unknown> | undefined)?.titleSuffix ?? '')
    form.urlLocaleMode = detail.urlLocaleMode ?? 'prefix'
    form.autoReceipt = Boolean(detail.siteConfig?.autoReceipt)
    form.trustedDomainsText = Array.isArray(detail.siteConfig?.trustedDomains)
      ? detail.siteConfig.trustedDomains.join(', ')
      : ''
    form.shopEnabled = Boolean(detail.siteConfig?.shopConfig?.enabled)
    form.shopLabel = detail.siteConfig?.shopConfig?.label ?? 'Click to Shop'
    form.shopUrl = detail.siteConfig?.shopConfig?.url ?? ''
    form.oemDetails = detail.siteConfig?.oemConfig?.details ?? ''

    heroSlides.value = (detail.siteConfig?.heroSlides ?? []).map(s => ({
      enabled: s.enabled !== false,
      imageUrl: s.imageUrl ?? '',
      imageFilename: s.imageFilename ?? null,
      imageWidth: s.imageWidth ?? null,
      imageHeight: s.imageHeight ?? null,
      imageAltI18n: s.imageAltI18n,
      categorySlug: s.categorySlug ?? '',
      categoryNameI18n: s.categoryNameI18n,
      titleEn: s.titleI18n?.en ?? '',
      titleZh: s.titleI18n?.['zh-CN'] ?? '',
      descEn: s.descriptionI18n?.en ?? '',
      descZh: s.descriptionI18n?.['zh-CN'] ?? '',
    }))
  }
}

function resetForm(): void {
  formRef.value?.resetFields()
  rawSiteConfig.value = {}
  rawContactConfig.value = {}
  rawSeoDefaultsI18n.value = {}
  heroSlides.value = []
  form.id = undefined
  form.code = ''
  form.name = ''
  form.templateId = null
  form.defaultCollectionId = null
  form.locales = ['en', 'zh-CN']
  form.defaultLocale = 'en'
  form.primaryHost = ''
  form.contactEmail = ''
  form.whatsapp = ''
  form.seoSuffixEn = ''
  form.urlLocaleMode = 'prefix'
  form.autoReceipt = false
  form.trustedDomainsText = ''
  form.shopEnabled = false
  form.shopLabel = 'Click to Shop'
  form.shopUrl = ''
  form.oemDetails = ''
}

function addHeroSlide(): void {
  heroSlides.value.push({
    enabled: true,
    imageUrl: '',
    categorySlug: '',
    titleEn: '',
    titleZh: '',
    descEn: '',
    descZh: '',
  })
}

function moveSlide(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= heroSlides.value.length)
    return
  const [moved] = heroSlides.value.splice(index, 1)
  heroSlides.value.splice(target, 0, moved)
}

function serializeHeroSlides(): CmsSiteHeroSlideConfig[] {
  return heroSlides.value
    .filter(s => s.imageUrl.trim() || s.titleEn.trim() || s.titleZh.trim())
    .map(s => ({
      enabled: s.enabled,
      imageUrl: s.imageUrl.trim() || null,
      ...(s.imageFilename !== undefined ? { imageFilename: s.imageFilename } : {}),
      ...(s.imageWidth !== undefined ? { imageWidth: s.imageWidth } : {}),
      ...(s.imageHeight !== undefined ? { imageHeight: s.imageHeight } : {}),
      ...(s.imageAltI18n ? { imageAltI18n: s.imageAltI18n } : {}),
      categorySlug: s.categorySlug.trim() || null,
      ...(s.categoryNameI18n ? { categoryNameI18n: s.categoryNameI18n } : {}),
      titleI18n: {
        ...(s.titleEn.trim() ? { en: s.titleEn.trim() } : {}),
        ...(s.titleZh.trim() ? { 'zh-CN': s.titleZh.trim() } : {}),
      },
      descriptionI18n: {
        ...(s.descEn.trim() ? { en: s.descEn.trim() } : {}),
        ...(s.descZh.trim() ? { 'zh-CN': s.descZh.trim() } : {}),
      },
    }))
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => {
    activeTab.value = 'basic'
    return false
  })
  if (!valid) {
    return
  }
  const { domains: trustedDomains, invalidBareDomain } = parseTrustedDomains(form.trustedDomainsText)
  if (invalidBareDomain) {
    activeTab.value = 'basic'
    ElMessage.warning(`信任域名「${invalidBareDomain}」不能为裸顶级域名，请填写完整域名（如 alibaba.com）`)
    return
  }
  if (form.shopEnabled && form.shopUrl.trim()) {
    const shopErr = validateShopUrlAgainstTrustedDomains(form.shopUrl, trustedDomains)
    if (shopErr) {
      activeTab.value = 'basic'
      ElMessage.warning(shopErr)
      return
    }
  }
  form.trustedDomainsText = trustedDomains.join(', ')

  submitting.value = true
  try {
    const whatsappTrimmed = form.whatsapp.trim()
    const contactConfig = {
      ...rawContactConfig.value,
      email: form.contactEmail.trim() || undefined,
      whatsapp: whatsappTrimmed || undefined,
    }
    const prevEnSeo = (rawSeoDefaultsI18n.value.en as Record<string, unknown> | undefined) ?? {}
    const seoDefaultsI18n = {
      ...rawSeoDefaultsI18n.value,
      en: {
        ...prevEnSeo,
        ...(form.seoSuffixEn.trim() ? { titleSuffix: form.seoSuffixEn.trim() } : {}),
      },
    }
    const prevOem = (rawSiteConfig.value.oemConfig as Record<string, unknown> | undefined) ?? {}
    const siteConfig: Record<string, unknown> = {
      ...rawSiteConfig.value,
      ...(whatsappTrimmed ? { whatsapp: whatsappTrimmed } : {}),
      trustedDomains,
      autoReceipt: form.autoReceipt,
      heroSlides: serializeHeroSlides(),
      shopConfig: {
        enabled: form.shopEnabled,
        label: form.shopLabel.trim() || undefined,
        url: form.shopUrl.trim() || undefined,
      },
      oemConfig: {
        ...prevOem,
        details: form.oemDetails.trim() || undefined,
      },
    }
    if (form.id) {
      await updateSiteApi(form.id, {
        name: form.name.trim(),
        templateId: form.templateId,
        defaultCollectionId: form.defaultCollectionId,
        locales: form.locales,
        defaultLocale: form.defaultLocale,
        urlLocaleMode: form.urlLocaleMode,
        siteConfig,
        contactConfig,
        seoDefaultsI18n,
      })
      ElMessage.success('站点配置与首页轮播图已保存（发布站点后同步线上）')
    }
    else {
      await createSiteApi({
        code: form.code.trim(),
        name: form.name.trim(),
        templateId: form.templateId,
        defaultCollectionId: form.defaultCollectionId,
        locales: form.locales,
        defaultLocale: form.defaultLocale,
        urlLocaleMode: form.urlLocaleMode,
        siteConfig,
        primaryHost: form.primaryHost.trim() ? normalizeDomainHost(form.primaryHost) : undefined,
        contactConfig,
        seoDefaultsI18n,
      })
      ElMessage.success('独立站创建成功')
    }
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.hero-empty-box {
  padding: 28px 16px;
  text-align: center;
  color: var(--n1-text-3);
  border: 1px dashed var(--n1-border);
  border-radius: 8px;
}

.hero-slide-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hero-slide-card {
  padding: 12px 14px 4px;
  border: 1px solid var(--n1-border);
  border-radius: 8px;
}

.hero-slide-card__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.hero-slide-card__left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.hero-slide-card__title {
  font-weight: 600;
  font-size: 13px;
  color: var(--n1-text-1);
}
</style>
