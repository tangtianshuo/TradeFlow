<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）销售手工登记线下真实询盘弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="手工登记线下询盘"
    width="600px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
      <el-form-item label="归属站点" prop="siteId">
        <el-select v-model="form.siteId" placeholder="请选择归属站点" style="width: 100%">
          <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
        </el-select>
      </el-form-item>
      <el-row :gutter="12">
        <el-col :span="12">
          <el-form-item label="联系人姓名" prop="contactName">
            <el-input v-model="form.contactName" placeholder="例如：John Smith" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="客户公司">
            <el-input v-model="form.companyName" placeholder="例如：Acme Machinery LLC" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="12">
        <el-col :span="12">
          <el-form-item label="联系邮箱">
            <el-input v-model="form.contactEmail" placeholder="buyer@acme.com" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="联系电话/WA">
            <el-input v-model="form.contactPhone" placeholder="+1 555 0100" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="12">
        <el-col :span="12">
          <el-form-item label="国家代码">
            <el-input v-model="form.countryCode" placeholder="US / DE / GB" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="买家语种">
            <el-input v-model="form.locale" placeholder="en" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="询价商品/SKU">
        <el-input v-model="form.productName" placeholder="可选，快速填写主询价产品名称" />
      </el-form-item>
      <el-form-item label="询盘需求详情" prop="messageBody">
        <el-input
          v-model="form.messageBody"
          type="textarea"
          :rows="4"
          placeholder="请记录展会名片、WhatsApp 沟通或线下电话需求要点"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        提交登记
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { createManualInquiryApi } from '@/api/crm/inquiry'

defineOptions({ name: 'InquiryManualDialog' })

const props = defineProps<{
  sites: CmsSiteVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  siteId: '',
  companyName: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  countryCode: '',
  locale: 'en',
  productName: '',
  messageBody: '',
})

const rules: FormRules = {
  siteId: [{ required: true, message: '请选择归属站点', trigger: 'change' }],
  contactName: [{ required: true, message: '请输入联系人姓名', trigger: 'blur' }],
  messageBody: [{ required: true, message: '请输入询盘需求详情', trigger: 'blur' }],
}

function open(): void {
  form.siteId = props.sites[0]?.id ?? ''
  form.companyName = ''
  form.contactName = ''
  form.contactEmail = ''
  form.contactPhone = ''
  form.countryCode = ''
  form.locale = 'en'
  form.productName = ''
  form.messageBody = ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    await createManualInquiryApi({
      siteId: form.siteId,
      companyName: form.companyName.trim() || undefined,
      contactName: form.contactName.trim(),
      contactEmail: form.contactEmail.trim() || undefined,
      contactPhone: form.contactPhone.trim() || undefined,
      countryCode: form.countryCode.trim() || undefined,
      locale: form.locale.trim() || 'en',
      messageBody: form.messageBody.trim(),
      items: form.productName.trim()
        ? [{ productName: form.productName.trim() }]
        : undefined,
    })
    ElMessage.success('线下询盘已登记并执行去重分单')
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
