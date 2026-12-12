<!--
  作者: Void
  创建: 2026-12-11

  描述: 站内双语页面新增 / 编辑弹窗：URL Slug、页面类型、双语标题与 SEO Meta 配置
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? `编辑页面 (${form.slug})` : '新建站内页面'"
    width="640px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="110px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="路径 Slug" prop="slug">
            <el-input v-model="form.slug" placeholder="首页填 /，其他如 /about" maxlength="160" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="页面类型" prop="pageType">
            <el-select v-model="form.pageType" style="width: 100%">
              <el-option
                v-for="item in CMS_PAGE_TYPE_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="排序">
            <el-input-number
              v-model="form.sort"
              :min="0"
              :step="1"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="参与发布">
            <el-switch v-model="form.isEnabled" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-tabs v-model="activeLocaleTab">
        <el-tab-pane label="英文 (en)" name="en">
          <el-form-item label="页面标题" prop="titleEn">
            <el-input v-model="form.titleEn" placeholder="Home / About Us" />
          </el-form-item>
          <el-form-item label="SEO Title">
            <el-input v-model="form.seoTitleEn" placeholder="Meta Title (en)" />
          </el-form-item>
          <el-form-item label="SEO Desc">
            <el-input
              v-model="form.seoDescEn"
              type="textarea"
              :rows="2"
              placeholder="Meta Description (en)"
            />
          </el-form-item>
        </el-tab-pane>
        <el-tab-pane label="中文 (zh-CN)" name="zh-CN">
          <el-form-item label="页面标题" prop="titleZh">
            <el-input v-model="form.titleZh" placeholder="首页 / 关于我们" />
          </el-form-item>
          <el-form-item label="SEO Title">
            <el-input v-model="form.seoTitleZh" placeholder="Meta Title (zh-CN)" />
          </el-form-item>
          <el-form-item label="SEO Desc">
            <el-input
              v-model="form.seoDescZh"
              type="textarea"
              :rows="2"
              placeholder="Meta Description (zh-CN)"
            />
          </el-form-item>
        </el-tab-pane>
      </el-tabs>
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

import type { CmsPageType, CmsPageVO } from '@/api/cms/page'
import {
  CMS_PAGE_TYPE,
  CMS_PAGE_TYPE_OPTIONS,
  createSitePageApi,
  updatePageApi,
} from '@/api/cms/page'

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const activeLocaleTab = ref('en')
const formRef = ref<FormInstance>()

const form = reactive({
  id: undefined as string | undefined,
  siteId: '',
  slug: '',
  pageType: CMS_PAGE_TYPE.LANDING as CmsPageType,
  sort: 0,
  isEnabled: true,
  titleEn: '',
  titleZh: '',
  seoTitleEn: '',
  seoDescEn: '',
  seoTitleZh: '',
  seoDescZh: '',
})

const rules: FormRules = {
  slug: [{ required: true, message: '请输入页面路径 Slug', trigger: 'blur' }],
  titleEn: [{ required: true, message: '请输入英文页面标题', trigger: 'blur' }],
  titleZh: [{ required: true, message: '请输入中文页面标题', trigger: 'blur' }],
}

function open(siteId: string, page?: CmsPageVO): void {
  form.siteId = siteId
  activeLocaleTab.value = 'en'
  if (page) {
    form.id = page.id
    form.slug = page.slug
    form.pageType = page.pageType
    form.sort = page.sort
    form.isEnabled = page.isEnabled
    form.titleEn = page.titleI18n?.en ?? ''
    form.titleZh = page.titleI18n?.['zh-CN'] ?? ''
    form.seoTitleEn = page.seoI18n?.en?.title ?? ''
    form.seoDescEn = page.seoI18n?.en?.description ?? ''
    form.seoTitleZh = page.seoI18n?.['zh-CN']?.title ?? ''
    form.seoDescZh = page.seoI18n?.['zh-CN']?.description ?? ''
  }
  visible.value = true
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.id = undefined
  form.siteId = ''
  form.slug = ''
  form.pageType = CMS_PAGE_TYPE.LANDING
  form.sort = 0
  form.isEnabled = true
  form.titleEn = ''
  form.titleZh = ''
  form.seoTitleEn = ''
  form.seoDescEn = ''
  form.seoTitleZh = ''
  form.seoDescZh = ''
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    const payload = {
      slug: form.slug.trim(),
      pageType: form.pageType,
      sort: form.sort,
      isEnabled: form.isEnabled,
      titleI18n: {
        en: form.titleEn.trim(),
        'zh-CN': form.titleZh.trim(),
      },
      seoI18n: {
        en: { title: form.seoTitleEn.trim(), description: form.seoDescEn.trim() },
        'zh-CN': { title: form.seoTitleZh.trim(), description: form.seoDescZh.trim() },
      },
    }
    if (form.id) {
      await updatePageApi(form.id, payload)
      ElMessage.success('页面信息已更新')
    }
    else {
      await createSitePageApi(form.siteId, payload)
      ElMessage.success('页面创建成功')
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
