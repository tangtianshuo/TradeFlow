<!--
  作者: Void
  创建: 2026-12-11

  描述: SKU 新增 / 编辑弹窗：默认零 JSON 可视化变体规格行编辑，自动同步双语 _parameters 与不可变版本快照
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? `编辑 SKU（${form.skuCode}）` : '新增 SKU'"
    width="760px"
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
      description="修改名称、单位、MOQ、参考单价、HS 编码、变体规格或图集时，将自动生成新的不可变版本快照（历史询盘/报价不受影响）。如需修改 SKU 编码，请使用「SKU 改码」。"
    />

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="105px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="SKU 编码" prop="skuCode">
            <el-input
              v-model="form.skuCode"
              placeholder="如 POE-450-GRN-SIL"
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

      <el-form-item label="变体规格属性">
        <div class="sku-spec-editor">
          <div class="sku-spec-toolbar">
            <div class="sku-spec-toolbar__left">
              <el-button
                v-if="!rawJsonMode"
                type="primary"
                plain
                size="small"
                @click="addSpecRow()"
              >
                + 添加变体属性
              </el-button>
              <el-dropdown v-if="!rawJsonMode" @command="handlePresetSpec">
                <el-button size="small">
                  快捷添加常用属性
                </el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-for="preset in PIM_SKU_SPEC_PRESETS"
                      :key="preset.labelEn"
                      :command="preset"
                    >
                      {{ preset.labelZh }} ({{ preset.labelEn }})
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
            <el-button link type="primary" size="small" @click="toggleJsonMode">
              {{ rawJsonMode ? '切回可视化表格' : '高级 JSON 模式' }}
            </el-button>
          </div>

          <template v-if="!rawJsonMode">
            <div v-if="specRows.length === 0" class="sku-spec-empty">
              单规格产品可留空；多变体产品（如不同颜色、杯盖材质、尺寸）请添加变体属性，前台详情页将自动拼接为 SKU 下拉选项（其中 Cap material 属性还会自动生成保温杯站左侧筛选）。
            </div>
            <div v-else class="sku-spec-grid-box">
              <div class="sku-spec-header">
                <span>英文属性名 (en)</span>
                <span>中文属性名 (zh-CN)</span>
                <span>属性值</span>
                <span>单位</span>
                <span>调序 / 删除</span>
              </div>
              <div
                v-for="(row, idx) in specRows"
                :key="idx"
                class="sku-spec-row"
              >
                <el-input
                  v-model="row.labelEn"
                  placeholder="如 Color / Cap material"
                  @blur="autoFillZhLabel(row)"
                />
                <el-input v-model="row.labelZh" placeholder="如 颜色 / 杯盖材质" />
                <el-input v-model="row.value" placeholder="如 Green / Silicone" />
                <el-input v-model="row.unit" placeholder="可选" />
                <div class="sku-spec-actions">
                  <el-button
                    link
                    size="small"
                    :disabled="idx === 0"
                    @click="moveSpecRow(idx, -1)"
                  >
                    ↑
                  </el-button>
                  <el-button
                    link
                    size="small"
                    :disabled="idx === specRows.length - 1"
                    @click="moveSpecRow(idx, 1)"
                  >
                    ↓
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="specRows.splice(idx, 1)"
                  >
                    删除
                  </el-button>
                </div>
              </div>
            </div>
          </template>

          <el-input
            v-else
            v-model="form.specsText"
            type="textarea"
            :rows="5"
            placeholder="请输入合法 JSON 对象"
          />
        </div>
      </el-form-item>

      <el-form-item label="图集键/URL">
        <el-input
          v-model="form.imagesText"
          type="textarea"
          :rows="2"
          placeholder="每行一个存储键或远程图片 URL（可选）"
        />
      </el-form-item>

      <el-form-item label="版本变更备注">
        <el-input
          v-model="form.changeNote"
          placeholder="记录本次规格调整说明（写入不可变版本历史）"
          maxlength="255"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确定保存
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { reactive, ref } from 'vue'

import type { PimItemStatus, PimSkuSpecRow, PimSkuVO } from '@/api/pim/product'
import {
  PIM_ITEM_STATUS,
  PIM_ITEM_STATUS_OPTIONS,
  PIM_SKU_SPEC_PRESETS,
  buildSkuSpecsPayload,
  createSkuApi,
  parseSkuSpecRows,
  updateSkuApi,
} from '@/api/pim/product'

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const rawJsonMode = ref(false)
const formRef = ref<FormInstance>()

const specRows = ref<PimSkuSpecRow[]>([])
const preservedExtraSpecs = ref<Record<string, unknown>>({})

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
  rawJsonMode.value = false
  form.productId = productId
  specRows.value = []
  preservedExtraSpecs.value = {}
}

function openEdit(sku: PimSkuVO): void {
  visible.value = true
  rawJsonMode.value = false
  form.id = sku.id
  form.productId = sku.productId
  form.skuCode = sku.skuCode
  form.nameEn = sku.nameI18n?.en ?? ''
  form.nameZh = sku.nameI18n?.['zh-CN'] ?? sku.nameI18n?.en ?? ''
  form.unit = sku.unit
  form.moq = sku.moq
  form.referencePrice = sku.referencePrice != null ? Number(sku.referencePrice) : undefined
  form.currency = sku.currency || 'USD'
  form.hsCode = sku.hsCode ?? ''
  form.status = sku.status
  const parsed = parseSkuSpecRows(sku.specs)
  specRows.value = parsed.rows
  preservedExtraSpecs.value = parsed.extraFields
  form.specsText = JSON.stringify(sku.specs ?? {}, null, 2)
  form.imagesText = (sku.images ?? []).join('\n')
  form.changeNote = ''
}

function resetForm(): void {
  formRef.value?.resetFields()
  rawJsonMode.value = false
  specRows.value = []
  preservedExtraSpecs.value = {}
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

function addSpecRow(seed?: Partial<PimSkuSpecRow>): void {
  specRows.value.push({
    labelEn: seed?.labelEn ?? '',
    labelZh: seed?.labelZh ?? '',
    value: seed?.value ?? '',
    unit: seed?.unit ?? '',
  })
}

function handlePresetSpec(preset: { labelEn: string; labelZh: string }): void {
  addSpecRow({ labelEn: preset.labelEn, labelZh: preset.labelZh })
}

function autoFillZhLabel(row: PimSkuSpecRow): void {
  if (row.labelZh.trim() || !row.labelEn.trim())
    return
  const matched = PIM_SKU_SPEC_PRESETS.find(
    p => p.labelEn.toLowerCase() === row.labelEn.trim().toLowerCase(),
  )
  if (matched)
    row.labelZh = matched.labelZh
}

function moveSpecRow(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= specRows.value.length)
    return
  const [moved] = specRows.value.splice(index, 1)
  specRows.value.splice(target, 0, moved)
}

function toggleJsonMode(): void {
  if (!rawJsonMode.value) {
    const built = buildSkuSpecsPayload(specRows.value, preservedExtraSpecs.value)
    form.specsText = JSON.stringify(built, null, 2)
    rawJsonMode.value = true
  }
  else {
    try {
      const raw = form.specsText.trim()
      const obj = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        ElMessage.error('JSON 顶层必须为对象')
        return
      }
      const parsed = parseSkuSpecRows(obj)
      specRows.value = parsed.rows
      preservedExtraSpecs.value = parsed.extraFields
      rawJsonMode.value = false
    }
    catch {
      ElMessage.error('当前 JSON 格式有误，请修正后再切换回可视化表格')
    }
  }
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  let parsedSpecs: Record<string, unknown> = {}
  if (rawJsonMode.value) {
    try {
      const raw = form.specsText.trim()
      const candidate = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        ElMessage.error('规格 JSON 必须为对象格式')
        return
      }
      parsedSpecs = candidate
    }
    catch {
      ElMessage.error('规格 JSON 格式不合法，请检查后重试')
      return
    }
  }
  else {
    parsedSpecs = buildSkuSpecsPayload(specRows.value, preservedExtraSpecs.value)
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
      ElMessage.success('SKU 规格已保存（已同步检查版本快照）')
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

.sku-spec-editor {
  width: 100%;
}

.sku-spec-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  gap: 8px;
}

.sku-spec-toolbar__left {
  display: flex;
  gap: 8px;
  align-items: center;
}

.sku-spec-empty {
  padding: 12px 14px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--n1-text-2);
  background: var(--n1-table-header-bg);
  border: 1px dashed var(--n1-border);
  border-radius: 6px;
}

.sku-spec-grid-box {
  border: 1px solid var(--n1-border);
  border-radius: 6px;
  overflow: hidden;
}

.sku-spec-header,
.sku-spec-row {
  display: grid;
  grid-template-columns: 1.1fr 1fr 1.1fr 78px 105px;
  gap: 8px;
  align-items: center;
  padding: 7px 10px;
}

.sku-spec-header {
  background: var(--n1-table-header-bg);
  color: var(--n1-text-2);
  font-size: 12px;
  font-weight: 600;
  border-bottom: 1px solid var(--n1-border);
}

.sku-spec-row + .sku-spec-row {
  border-top: 1px solid var(--n1-divider);
}

.sku-spec-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
</style>
