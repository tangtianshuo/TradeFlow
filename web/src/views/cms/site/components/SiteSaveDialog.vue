<!--
  作者: Void
  创建: 2026-12-11

  描述: 独立站新增 / 配置编辑弹窗：基础信息、模板与集合绑定、支持语种与默认主语种、联系方式配置
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? `编辑站点配置 — ${form.code}` : '新建独立站'"
    width="660px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="115px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="站点编码" prop="code">
            <el-input
              v-model="form.code"
              placeholder="如 site-cnc-us"
              maxlength="64"
              :disabled="!!form.id"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="站点显示名称" prop="name">
            <el-input v-model="form.name" placeholder="如 Apex CNC Tools" maxlength="120" />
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
          placeholder="如 www.apexcnc.com（可选，后续也可在域名管理添加）"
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
        <el-input v-model="form.seoSuffixEn" placeholder="如 | Apex CNC Manufacturer" />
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

      <el-form-item label="信任外链域名">
        <el-input
          v-model="form.trustedDomainsText"
          placeholder="逗号分隔，如 alibaba.com, tiktok.com"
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

      <el-form-item v-if="form.shopEnabled" label="店铺跳转 URL">
        <el-input v-model="form.shopUrl" placeholder="须命中上方信任外链域名（HTTPS）" />
      </el-form-item>

      <el-form-item label="OEM/ODM 引导说明">
        <el-input
          v-model="form.oemDetails"
          type="textarea"
          :rows="2"
          placeholder="选填：Poenyhome 等站点的 OEM/ODM 定制说明"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        保存
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import {
  createSiteApi,
  getSiteDetailApi,
  normalizeDomainHost,
  updateSiteApi,
} from '@/api/cms/site'
import type { CmsCollectionVO, CmsTemplateVO } from '@/api/cms/template'

defineProps<{
  templates: CmsTemplateVO[]
  collections: CmsCollectionVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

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

const rules: FormRules = {
  code: [{ required: true, message: '请输入站点编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入站点显示名称', trigger: 'blur' }],
  locales: [{ type: 'array', required: true, min: 1, message: '至少启用一个语种', trigger: 'change' }],
  defaultLocale: [{ required: true, message: '请选择默认主语种', trigger: 'change' }],
}

async function open(site?: CmsSiteVO): Promise<void> {
  visible.value = true
  if (site) {
    const detail = await getSiteDetailApi(site.id).catch(() => site)
    form.id = detail.id
    form.code = detail.code
    form.name = detail.name
    form.templateId = detail.templateId
    form.defaultCollectionId = detail.defaultCollectionId
    form.locales = detail.locales?.length ? [...detail.locales] : ['en']
    form.defaultLocale = detail.defaultLocale || form.locales[0]
    form.contactEmail = String(detail.contactConfig?.email ?? '')
    form.whatsapp = String(detail.contactConfig?.whatsapp ?? '')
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
  }
}

function resetForm(): void {
  formRef.value?.resetFields()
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

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    const contactConfig = {
      email: form.contactEmail.trim() || undefined,
      whatsapp: form.whatsapp.trim() || undefined,
    }
    const seoDefaultsI18n = form.seoSuffixEn.trim()
      ? { en: { titleSuffix: form.seoSuffixEn.trim() } }
      : {}
    const trustedDomains = form.trustedDomainsText
      .split(/[,\n]/)
      .map(d => d.trim().toLowerCase())
      .filter(Boolean)
    const siteConfig = {
      trustedDomains,
      autoReceipt: form.autoReceipt,
      shopConfig: {
        enabled: form.shopEnabled,
        label: form.shopLabel.trim() || undefined,
        url: form.shopUrl.trim() || undefined,
      },
      oemConfig: {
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
      ElMessage.success('站点配置更新成功')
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
