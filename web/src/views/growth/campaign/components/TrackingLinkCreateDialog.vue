<!--
  作者: Void
  创建: 2026-12-11

  描述: 标准 UTM 追踪链接生成弹窗：选择活动与目标独立站主域，防开放重定向路径校验并实时预览链接
-->
<template>
  <el-dialog
    v-model="visible"
    title="生成标准 UTM 追踪链接"
    width="620px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="110px"
    >
      <el-form-item label="所属活动" prop="campaignId">
        <el-select v-model="form.campaignId" placeholder="选择推广活动" style="width: 100%">
          <el-option
            v-for="cmp in campaigns"
            :key="cmp.id"
            :label="`${cmp.name} (${cmp.code})`"
            :value="cmp.id"
          />
        </el-select>
      </el-form-item>

      <el-form-item label="落地独立站" prop="siteId">
        <el-select v-model="form.siteId" placeholder="选择落地站点（绑定主域）" style="width: 100%">
          <el-option
            v-for="site in sites"
            :key="site.id"
            :label="`${site.name} (${site.primaryDomain?.host || '未绑主域'})`"
            :value="site.id"
          />
        </el-select>
      </el-form-item>

      <el-form-item label="链接用途备注" prop="label">
        <el-input v-model="form.label" placeholder="如 LinkedIn 视频贴 #1" maxlength="120" />
      </el-form-item>

      <el-form-item label="站内落地路径" prop="landingPath">
        <el-input v-model="form.landingPath" placeholder="如 /products/cnc-lathe（必须 / 开头）" maxlength="255" />
      </el-form-item>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="utm_source" prop="utmSource">
            <el-input v-model="form.utmSource" placeholder="如 google / linkedin" maxlength="80" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="utm_medium" prop="utmMedium">
            <el-input v-model="form.utmMedium" placeholder="如 cpc / paid_social" maxlength="80" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="utm_campaign" prop="utmCampaign">
            <el-input v-model="form.utmCampaign" placeholder="如 2026_q4_cnc" maxlength="120" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="utm_content">
            <el-input v-model="form.utmContent" placeholder="可选：广告创意标识" maxlength="120" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="URL 实时预览">
        <el-input :model-value="previewUrl" type="textarea" :rows="2" readonly />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        生成链接
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { GrowthCampaignVO } from '@/api/growth/campaign'
import {
  buildStandardUtmUrl,
  createTrackingLinkApi,
  isValidLandingPath,
} from '@/api/growth/campaign'

const props = defineProps<{
  sites: CmsSiteVO[]
  campaigns: GrowthCampaignVO[]
}>()

const emit = defineEmits<{ created: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  campaignId: '',
  siteId: '',
  label: '',
  landingPath: '/',
  utmSource: '',
  utmMedium: '',
  utmCampaign: '',
  utmContent: '',
})

const rules: FormRules = {
  campaignId: [{ required: true, message: '请选择所属活动', trigger: 'change' }],
  siteId: [{ required: true, message: '请选择落地独立站', trigger: 'change' }],
  label: [{ required: true, message: '请输入链接用途备注', trigger: 'blur' }],
  landingPath: [
    { required: true, message: '请输入站内相对路径', trigger: 'blur' },
    {
      validator: (_rule, value: string, callback) => {
        if (!isValidLandingPath(value ?? '')) {
          callback(new Error('落地路径必须以 / 开头且不得包含外域协议（防开放重定向）'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  utmSource: [{ required: true, message: '请输入 utm_source', trigger: 'blur' }],
  utmMedium: [{ required: true, message: '请输入 utm_medium', trigger: 'blur' }],
  utmCampaign: [{ required: true, message: '请输入 utm_campaign', trigger: 'blur' }],
}

const previewUrl = computed(() => {
  const site = props.sites.find(s => s.id === form.siteId)
  const host = site?.primaryDomain?.host || 'your-site-domain.com'
  return buildStandardUtmUrl({
    primaryHost: host,
    landingPath: form.landingPath,
    utmSource: form.utmSource,
    utmMedium: form.utmMedium,
    utmCampaign: form.utmCampaign,
    utmContent: form.utmContent,
    linkCode: '<auto-tf_cid>',
  })
})

function open(defaultCampaign?: GrowthCampaignVO): void {
  if (defaultCampaign) {
    form.campaignId = defaultCampaign.id
    if (defaultCampaign.siteId) {
      form.siteId = defaultCampaign.siteId
    }
    form.utmCampaign = defaultCampaign.code
  }
  visible.value = true
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.campaignId = ''
  form.siteId = ''
  form.label = ''
  form.landingPath = '/'
  form.utmSource = ''
  form.utmMedium = ''
  form.utmCampaign = ''
  form.utmContent = ''
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    await createTrackingLinkApi({
      campaignId: form.campaignId,
      siteId: form.siteId,
      label: form.label.trim(),
      landingPath: form.landingPath.trim(),
      utmSource: form.utmSource.trim(),
      utmMedium: form.utmMedium.trim(),
      utmCampaign: form.utmCampaign.trim(),
      utmContent: form.utmContent.trim() || undefined,
    })
    ElMessage.success('标准 UTM 追踪链接生成成功')
    visible.value = false
    emit('created')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
