<!--
  作者: Void
  创建: 2026-12-11

  描述: SKU 新增 / 编辑弹窗：规格字段变更提交后自动生成不可变版本快照
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? `编辑 SKU（${form.skuCode}）` : '新增 SKU'"
    width="640px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-alert
      v-if="form.id"
      type="info"
      :closable="false"
      show-icon
      class="version-tip"
      title="规格快照提示"
      description="修改名称、单位、MOQ、参考单价、HS 编码、规格参数或图集时，将自动生成新的不可变版本快照（历史询盘/报价不受影响）。如需修改 SKU 编码，请使用「SKU 改码」。"
    />

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="110px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="SKU 编码" prop="skuCode">
            <el-input
              v-model="form.skuCode"
              placeholder="如 SKU-CNC-001-A"
              maxlength="64"
              :disabled="!!form.id"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="计量单位" prop="unit">
            <el-input v-model="form.unit" placeholder="PCS / SET / KG" maxlength="32" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="英文规格名" prop="nameEn">
            <el-input v-model="form.nameEn" placeholder="English SKU Title" maxlength="160" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="中文规格名" prop="nameZh">
            <el-input v-model="form.nameZh" placeholder="中文规格名称" maxlength="160" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="8">
          <el-form-item label="MOQ" prop="moq">
            <el-input-number
              v-model="form.moq"
              :min="1"
              :step="1"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="参考单价" prop="referencePrice">
            <el-input-number
              v-model="form.referencePrice"
              :min="0"
              :precision="4"
              :step="1"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="币种" prop="currency">
            <el-input v-model="form.currency" placeholder="USD" maxlength="8" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="海关编码" prop="hsCode">
            <el-input v-model="form.hsCode" placeholder="HS Code（可选）" maxlength="32" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="状态" prop="status">
            <el-select v-model="form.status" style="width: 100%">
              <el-option
                v-for="item in PIM_ITEM_STATUS_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="规格 JSON" prop="specsText">
        <el-input
          v-model="form.specsText"
          type="textarea"
          :rows="3"
          placeholder="如 {&quot;material&quot;:&quot;304 Stainless&quot;,&quot;voltage&quot;:&quot;220V&quot;}"
        />
      </el-form-item>

      <el-form-item label="图集键/URL">
        <el-input
          v-model="form.imagesText"
          type="textarea"
          :rows="2"
          placeholder="每行一个存储键或远程图片 URL"
        />
      </el-form-item>

      <el-form-item label="版本变更备注">
        <el-input
          v-model="form.changeNote"
          placeholder="记录本次规格调整说明（写入版本历史）"
          maxlength="255"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确定
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { reactive, ref } from 'vue'

import type { PimItemStatus, PimSkuVO } from '@/api/pim/product'
import {
  PIM_ITEM_STATUS,
  PIM_ITEM_STATUS_OPTIONS,
  createSkuApi,
  updateSkuApi,
} from '@/api/pim/product'

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  id: undefined as string | undefined,
  productId: '',
  skuCode: '',
  nameEn: '',
  nameZh: '',
  unit: 'PCS',
  moq: 1,
  referencePrice: 0 as number | undefined,
  currency: 'USD',
  hsCode: '',
  status: PIM_ITEM_STATUS.ACTIVE as PimItemStatus,
  specsText: '{}',
  imagesText: '',
  changeNote: '',
})

const rules: FormRules = {
  skuCode: [{ required: true, message: '请输入 SKU 编码', trigger: 'blur' }],
  unit: [{ required: true, message: '请输入计量单位', trigger: 'blur' }],
  nameEn: [{ required: true, message: '请输入英文规格名', trigger: 'blur' }],
  nameZh: [{ required: true, message: '请输入中文规格名', trigger: 'blur' }],
}

function openCreate(productId: string): void {
  visible.value = true
  form.productId = productId
}

function openEdit(sku: PimSkuVO): void {
  visible.value = true
  form.id = sku.id
  form.productId = sku.productId
  form.skuCode = sku.skuCode
  form.nameEn = sku.nameI18n?.en ?? ''
  form.nameZh = sku.nameI18n?.['zh-CN'] ?? ''
  form.unit = sku.unit
  form.moq = sku.moq
  form.referencePrice = sku.referencePrice != null ? Number(sku.referencePrice) : undefined
  form.currency = sku.currency || 'USD'
  form.hsCode = sku.hsCode ?? ''
  form.status = sku.status
  form.specsText = JSON.stringify(sku.specs ?? {}, null, 2)
  form.imagesText = (sku.images ?? []).join('\n')
  form.changeNote = ''
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.id = undefined
  form.productId = ''
  form.skuCode = ''
  form.nameEn = ''
  form.nameZh = ''
  form.unit = 'PCS'
  form.moq = 1
  form.referencePrice = 0
  form.currency = 'USD'
  form.hsCode = ''
  form.status = PIM_ITEM_STATUS.ACTIVE
  form.specsText = '{}'
  form.imagesText = ''
  form.changeNote = ''
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  let parsedSpecs: Record<string, unknown> = {}
  try {
    const raw = form.specsText.trim()
    parsedSpecs = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
  }
  catch {
    ElMessage.error('规格 JSON 格式不合法，请检查后重试')
    return
  }

  const images = form.imagesText
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)

  submitting.value = true
  try {
    const basePayload = {
      nameI18n: {
        en: form.nameEn.trim(),
        'zh-CN': form.nameZh.trim(),
      },
      unit: form.unit.trim(),
      moq: form.moq,
      referencePrice: form.referencePrice ?? null,
      currency: form.currency.trim() || 'USD',
      hsCode: form.hsCode.trim() || undefined,
      specs: parsedSpecs,
      images,
      status: form.status,
      changeNote: form.changeNote.trim() || undefined,
    }
    if (form.id) {
      await updateSkuApi(form.id, basePayload)
      ElMessage.success('SKU 更新成功（已同步检查版本快照）')
    }
    else {
      await createSkuApi({
        productId: form.productId,
        skuCode: form.skuCode.trim(),
        ...basePayload,
      })
      ElMessage.success('SKU 创建成功')
    }
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ openCreate, openEdit })
</script>

<style scoped>
.version-tip {
  margin-bottom: 14px;
}
</style>
