<!--
  作者: Void
  创建: 2026-12-11

  描述: 产品主档（SPU）新增 / 编辑工作台：支持基础属性、材质/应用场景筛选项联动、双语图文、动态技术参数表与核心卖点清单
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? `编辑产品与规格 (SPU: ${form.spuCode})` : '新增产品与规格 (SPU)'"
    width="940px"
    top="4vh"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <div v-loading="loadingDetail">
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-width="115px"
      >
        <el-tabs v-model="activeWorkTab" class="spu-work-tabs">
          <!-- Tab 1: 基础属性与双语图文 -->
          <el-tab-pane label="1. 基础信息与双语描述" name="basic">
            <el-row :gutter="16">
              <el-col :span="8">
                <el-form-item label="SPU 编码" prop="spuCode">
                  <el-input
                    v-model="form.spuCode"
                    placeholder="如 SPU-FIRE-18L"
                    maxlength="64"
                    :disabled="!!form.id"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item label="内部类目" prop="categoryId">
                  <el-tree-select
                    v-model="form.categoryId"
                    :data="categoryTreeOptions"
                    :props="{ label: 'label', value: 'id', children: 'children' }"
                    check-strictly
                    clearable
                    placeholder="选择产品类目"
                    style="width: 100%"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item label="主档状态" prop="status">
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

            <el-row :gutter="16">
              <el-col :span="8">
                <el-form-item label="品牌 / 系列" prop="brandName">
                  <el-input v-model="form.brandName" placeholder="如 SafetyBackpack / Poenyhome" maxlength="80" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item label="产品型号" prop="model">
                  <el-input v-model="form.model" placeholder="如 SB-18L / POE-450" maxlength="120" />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item label="厂商型号/编码" prop="manufacturerModel">
                  <el-input
                    v-model="form.manufacturerModel"
                    placeholder="保温杯站卡片角标优先读取此项"
                    maxlength="120"
                  />
                </el-form-item>
              </el-col>
            </el-row>

            <el-row :gutter="16">
              <el-col :span="12">
                <el-form-item label="主材质">
                  <el-select
                    v-model="form.material"
                    filterable
                    allow-create
                    default-first-option
                    clearable
                    placeholder="可下拉选或直接输入新材质（自动生成目录左侧材质筛选）"
                    style="width: 100%"
                  >
                    <el-option
                      v-for="mat in PIM_MATERIAL_PRESETS"
                      :key="mat"
                      :label="mat"
                      :value="mat"
                    />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="应用场景标签">
                  <el-select
                    v-model="form.applications"
                    multiple
                    filterable
                    allow-create
                    default-first-option
                    clearable
                    placeholder="回车添加场景（自动生成目录左侧场景筛选）"
                    style="width: 100%"
                  >
                    <el-option
                      v-for="app in PIM_APPLICATION_PRESETS"
                      :key="app"
                      :label="app"
                      :value="app"
                    />
                  </el-select>
                </el-form-item>
              </el-col>
            </el-row>

            <el-form-item label="兜底主图键" prop="coverImageKey">
              <el-input
                v-model="form.coverImageKey"
                placeholder="可选（日常多图与规格书 PDF 请在列表「图集与PDF」中拖拽上传管理）"
                maxlength="300"
              />
            </el-form-item>

            <el-tabs v-model="activeLocaleTab" type="border-card">
              <el-tab-pane label="英文主档 (en)" name="en">
                <el-form-item label="英文产品名" prop="nameEn">
                  <el-input v-model="form.nameEn" placeholder="English Product Name" maxlength="160" />
                </el-form-item>
                <el-form-item label="英文卖点摘要">
                  <el-input
                    v-model="form.summaryEn"
                    type="textarea"
                    :rows="2"
                    placeholder="列表卡片与详情首屏核心摘要（站点上架商品必填）"
                  />
                </el-form-item>
                <el-form-item label="英文详情描述">
                  <el-input
                    v-model="form.descriptionEn"
                    type="textarea"
                    :rows="5"
                    placeholder="空行分段；以 Specifications / Features / Applications 领起并换行的段落将被前台自动识别拆解"
                  />
                </el-form-item>
              </el-tab-pane>

              <el-tab-pane label="中文主档 (zh-CN)" name="zh-CN">
                <el-form-item label="中文产品名" prop="nameZh">
                  <el-input v-model="form.nameZh" placeholder="中文产品名称" maxlength="160" />
                </el-form-item>
                <el-form-item label="中文卖点摘要">
                  <el-input
                    v-model="form.summaryZh"
                    type="textarea"
                    :rows="2"
                    placeholder="中文列表卡片与详情首屏核心摘要"
                  />
                </el-form-item>
                <el-form-item label="中文详情描述">
                  <el-input
                    v-model="form.descriptionZh"
                    type="textarea"
                    :rows="5"
                    placeholder="空行分段；支持产品概览正文叙述"
                  />
                </el-form-item>
              </el-tab-pane>
            </el-tabs>
          </el-tab-pane>

          <!-- Tab 2: 动态技术参数表（核心高自定义规格） -->
          <el-tab-pane :label="`2. 动态技术参数表 (${validParamCount})`" name="parameters">
            <el-alert
              type="info"
              :closable="false"
              show-icon
              class="spec-guide-alert"
              title="高度自定义参数说明（零代码联动 3 处前台展示）"
              description="可为不同品类自由定义任意规格行：① 排名前 2 行参数会自动展示在独立站商品列表卡片上；② 全部参数行渲染至详情页「技术参数」表格；③ 与站点分类「型号对比参数」同名的规格将自动生成跨型号横向对比矩阵。若中文值与英文值一致（如纯数字），中文值可留空自动复用英文值。"
            />

            <div class="spec-toolbar">
              <div class="spec-toolbar__left">
                <el-button type="primary" plain @click="addParameterRow()">
                  + 新增参数行
                </el-button>
                <el-dropdown @command="applyParameterTemplate">
                  <el-button>
                    一键追加品类常用模板
                  </el-button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item
                        v-for="tpl in PIM_PARAMETER_TEMPLATES"
                        :key="tpl.key"
                        :command="tpl.key"
                      >
                        {{ tpl.label }}
                      </el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
              <el-button
                v-if="form.parameters.length > 0"
                link
                type="primary"
                @click="syncEmptyZhParamValues"
              >
                将空中文参数值一键填充为英文值
              </el-button>
            </div>

            <div v-if="form.parameters.length === 0" class="empty-spec-box">
              暂无技术参数，可点击上方「+ 新增参数行」或「一键追加品类常用模板」开始配置
            </div>

            <div v-else class="spec-table-wrap">
              <div class="spec-grid-header">
                <span>顺位</span>
                <span>英文参数名 (en)</span>
                <span>中文参数名 (zh-CN)</span>
                <span>英文参数值 (en)</span>
                <span>中文参数值 (zh-CN)</span>
                <span>单位</span>
                <span>调序 / 删除</span>
              </div>
              <div
                v-for="(row, idx) in form.parameters"
                :key="idx"
                class="spec-grid-row"
              >
                <div class="spec-rank-cell">
                  <span class="spec-index">#{{ idx + 1 }}</span>
                  <el-tag v-if="idx < 2" size="small" type="success">
                    卡片摘要
                  </el-tag>
                </div>
                <el-input v-model="row.nameEn" placeholder="如 Capacity" />
                <el-input v-model="row.nameZh" placeholder="如 容量" />
                <el-input v-model="row.valueEn" placeholder="如 18 或 Stainless Steel" />
                <el-input v-model="row.valueZh" placeholder="留空则同英文值" />
                <el-input v-model="row.unit" placeholder="L / mL / mm" />
                <div class="row-actions">
                  <el-button
                    link
                    size="small"
                    :disabled="idx === 0"
                    @click="moveItem(form.parameters, idx, -1)"
                  >
                    上移
                  </el-button>
                  <el-button
                    link
                    size="small"
                    :disabled="idx === form.parameters.length - 1"
                    @click="moveItem(form.parameters, idx, 1)"
                  >
                    下移
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="form.parameters.splice(idx, 1)"
                  >
                    删除
                  </el-button>
                </div>
              </div>
            </div>
          </el-tab-pane>

          <!-- Tab 3: 双语核心卖点清单 -->
          <el-tab-pane :label="`3. 首屏卖点清单 (${validFeatureCount})`" name="features">
            <el-alert
              type="info"
              :closable="false"
              show-icon
              class="spec-guide-alert"
              title="详情页首屏对勾卖点列表"
              description="展示在独立站商品详情页主图右侧的勾选要点清单（每行一条核心优势，建议 3~6 条）。"
            />

            <div class="spec-toolbar">
              <el-button type="primary" plain @click="addFeatureRow">
                + 新增卖点条目
              </el-button>
            </div>

            <div v-if="form.features.length === 0" class="empty-spec-box">
              暂无首屏勾选卖点，点击「+ 新增卖点条目」添加
            </div>

            <div v-else class="spec-table-wrap">
              <div class="feature-grid-header">
                <span>#</span>
                <span>英文卖点 (en)</span>
                <span>中文卖点 (zh-CN)</span>
                <span>操作</span>
              </div>
              <div
                v-for="(feat, idx) in form.features"
                :key="idx"
                class="feature-grid-row"
              >
                <span class="spec-index">#{{ idx + 1 }}</span>
                <el-input v-model="feat.en" placeholder="如 Ergonomic padded shoulder harness" />
                <el-input v-model="feat.zh" placeholder="如 人体工学加厚减压背带" />
                <div class="row-actions">
                  <el-button
                    link
                    size="small"
                    :disabled="idx === 0"
                    @click="moveItem(form.features, idx, -1)"
                  >
                    上移
                  </el-button>
                  <el-button
                    link
                    size="small"
                    :disabled="idx === form.features.length - 1"
                    @click="moveItem(form.features, idx, 1)"
                  >
                    下移
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="form.features.splice(idx, 1)"
                  >
                    删除
                  </el-button>
                </div>
              </div>
            </div>
          </el-tab-pane>
        </el-tabs>
      </el-form>
    </div>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        保存产品与规格
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { PimCategoryVO } from '@/api/pim/category'
import { formatI18nText } from '@/api/pim/category'
import type { PimItemStatus, PimProductParameterItem, PimProductVO } from '@/api/pim/product'
import {
  PIM_APPLICATION_PRESETS,
  PIM_ITEM_STATUS,
  PIM_ITEM_STATUS_OPTIONS,
  PIM_MATERIAL_PRESETS,
  PIM_PARAMETER_TEMPLATES,
  createProductApi,
  getProductDetailApi,
  updateProductApi,
} from '@/api/pim/product'

interface EditableParameterRow {
  nameEn: string
  nameZh: string
  valueEn: string
  valueZh: string
  unit: string
}

interface EditableFeatureRow {
  en: string
  zh: string
}

const props = defineProps<{
  categories: PimCategoryVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const loadingDetail = ref(false)
const submitting = ref(false)
const activeWorkTab = ref('basic')
const activeLocaleTab = ref('en')
const formRef = ref<FormInstance>()

const form = reactive({
  id: undefined as string | undefined,
  spuCode: '',
  categoryId: null as string | null,
  brandName: '',
  model: '',
  manufacturerModel: '',
  material: '',
  applications: [] as string[],
  coverImageKey: '',
  status: PIM_ITEM_STATUS.DRAFT as PimItemStatus,
  nameEn: '',
  nameZh: '',
  summaryEn: '',
  summaryZh: '',
  descriptionEn: '',
  descriptionZh: '',
  parameters: [] as EditableParameterRow[],
  features: [] as EditableFeatureRow[],
})

const rules: FormRules = {
  spuCode: [{ required: true, message: '请输入 SPU 编码', trigger: 'blur' }],
  nameEn: [{ required: true, message: '请输入英文产品名', trigger: 'blur' }],
  nameZh: [{ required: true, message: '请输入中文产品名', trigger: 'blur' }],
}

interface TreeOption {
  id: string
  label: string
  children: TreeOption[]
}

const categoryTreeOptions = computed<TreeOption[]>(() => {
  const mapNodes = (nodes: PimCategoryVO[]): TreeOption[] =>
    nodes.map(node => ({
      id: node.id,
      label: `${formatI18nText(node.nameI18n)} (${node.code})`,
      children: node.children ? mapNodes(node.children) : [],
    }))
  return mapNodes(props.categories)
})

const validParamCount = computed(
  () =>
    form.parameters.filter(
      r => r.nameEn.trim() || r.nameZh.trim() || r.valueEn.trim() || r.valueZh.trim(),
    ).length,
)

const validFeatureCount = computed(
  () => form.features.filter(f => f.en.trim() || f.zh.trim()).length,
)

function hydrateForm(product: PimProductVO): void {
  form.id = product.id
  form.spuCode = product.spuCode
  form.categoryId = product.categoryId
  form.brandName = product.brandName ?? ''
  form.model = product.model ?? ''
  form.manufacturerModel = product.manufacturerModel ?? ''
  form.material = product.material ?? ''
  form.applications = Array.isArray(product.applications) ? [...product.applications] : []
  form.coverImageKey = product.coverImageKey ?? ''
  form.status = product.status
  form.nameEn = product.nameI18n?.en ?? ''
  form.nameZh = product.nameI18n?.['zh-CN'] ?? ''
  form.summaryEn = product.summaryI18n?.en ?? ''
  form.summaryZh = product.summaryI18n?.['zh-CN'] ?? ''
  form.descriptionEn = product.descriptionI18n?.en ?? ''
  form.descriptionZh = product.descriptionI18n?.['zh-CN'] ?? ''
  form.parameters = (product.parameters ?? []).map(item => ({
    nameEn: item.name?.en ?? '',
    nameZh: item.name?.['zh-CN'] ?? '',
    valueEn: item.value?.en ?? '',
    valueZh: item.value?.['zh-CN'] ?? '',
    unit: item.unit ?? '',
  }))
  form.features = (product.featuresI18n ?? []).map(item => ({
    en: item.en ?? '',
    zh: item['zh-CN'] ?? '',
  }))
}

async function open(product?: PimProductVO): Promise<void> {
  visible.value = true
  activeWorkTab.value = 'basic'
  activeLocaleTab.value = 'en'
  if (!product) {
    return
  }
  hydrateForm(product)
  loadingDetail.value = true
  try {
    const detail = await getProductDetailApi(product.id)
    hydrateForm(detail)
  }
  catch {
    // 列表行已含参数字段时兜底保留当前表单
  }
  finally {
    loadingDetail.value = false
  }
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.id = undefined
  form.spuCode = ''
  form.categoryId = null
  form.brandName = ''
  form.model = ''
  form.manufacturerModel = ''
  form.material = ''
  form.applications = []
  form.coverImageKey = ''
  form.status = PIM_ITEM_STATUS.DRAFT
  form.nameEn = ''
  form.nameZh = ''
  form.summaryEn = ''
  form.summaryZh = ''
  form.descriptionEn = ''
  form.descriptionZh = ''
  form.parameters = []
  form.features = []
}

function addParameterRow(seed?: Partial<EditableParameterRow>): void {
  form.parameters.push({
    nameEn: seed?.nameEn ?? '',
    nameZh: seed?.nameZh ?? '',
    valueEn: seed?.valueEn ?? '',
    valueZh: seed?.valueZh ?? '',
    unit: seed?.unit ?? '',
  })
}

function applyParameterTemplate(templateKey: string): void {
  const tpl = PIM_PARAMETER_TEMPLATES.find(t => t.key === templateKey)
  if (!tpl)
    return
  const existingEnNames = new Set(
    form.parameters.map(r => r.nameEn.trim().toLowerCase()).filter(Boolean),
  )
  let added = 0
  for (const item of tpl.items) {
    if (existingEnNames.has(item.nameEn.toLowerCase()))
      continue
    addParameterRow({
      nameEn: item.nameEn,
      nameZh: item.nameZh,
      unit: item.unit,
    })
    added += 1
  }
  if (added > 0) {
    ElMessage.success(`已追加 ${added} 项常用参数行，请填写具体数值`)
  }
  else {
    ElMessage.info('当前参数表已包含该模板的全部参数项')
  }
}

function syncEmptyZhParamValues(): void {
  let filled = 0
  for (const row of form.parameters) {
    if (!row.valueZh.trim() && row.valueEn.trim()) {
      row.valueZh = row.valueEn.trim()
      filled += 1
    }
  }
  ElMessage.success(filled > 0 ? `已自动填充 ${filled} 行中文参数值` : '无需填充')
}

function addFeatureRow(): void {
  form.features.push({ en: '', zh: '' })
}

function moveItem<T>(arr: T[], index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= arr.length)
    return
  const [moved] = arr.splice(index, 1)
  arr.splice(target, 0, moved)
}

function serializeParameters(): PimProductParameterItem[] {
  const list: PimProductParameterItem[] = []
  for (const row of form.parameters) {
    const nameEn = row.nameEn.trim()
    const nameZh = row.nameZh.trim()
    const valueEn = row.valueEn.trim()
    const valueZh = row.valueZh.trim()
    const unit = row.unit.trim()
    if (!nameEn && !nameZh && !valueEn && !valueZh)
      continue
    const name: Record<string, string> = {}
    if (nameEn)
      name.en = nameEn
    if (nameZh)
      name['zh-CN'] = nameZh
    const value: Record<string, string> = {}
    if (valueEn)
      value.en = valueEn
    if (valueZh)
      value['zh-CN'] = valueZh
    else if (valueEn)
      value['zh-CN'] = valueEn
    list.push({
      name,
      value,
      ...(unit ? { unit } : {}),
    })
  }
  return list
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => {
    activeWorkTab.value = 'basic'
    return false
  })
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    const featuresI18n = form.features
      .map((f) => {
        const out: Record<string, string> = {}
        if (f.en.trim())
          out.en = f.en.trim()
        if (f.zh.trim())
          out['zh-CN'] = f.zh.trim()
        return out
      })
      .filter(f => Object.keys(f).length > 0)

    const payload = {
      spuCode: form.spuCode.trim(),
      categoryId: form.categoryId || null,
      brandName: form.brandName.trim() || null,
      model: form.model.trim() || null,
      manufacturerModel: form.manufacturerModel.trim() || null,
      material: form.material.trim() || null,
      applications: form.applications.map(a => a.trim()).filter(Boolean),
      parameters: serializeParameters(),
      featuresI18n,
      coverImageKey: form.coverImageKey.trim() || null,
      status: form.status,
      nameI18n: {
        en: form.nameEn.trim(),
        'zh-CN': form.nameZh.trim(),
      },
      summaryI18n: {
        en: form.summaryEn.trim(),
        'zh-CN': form.summaryZh.trim(),
      },
      descriptionI18n: {
        en: form.descriptionEn.trim(),
        'zh-CN': form.descriptionZh.trim(),
      },
    }
    if (form.id) {
      await updateProductApi(form.id, payload)
      ElMessage.success('产品与规格参数已更新（发布站点后同步线上）')
    }
    else {
      await createProductApi(payload)
      ElMessage.success('产品创建成功')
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
.spec-guide-alert {
  margin-bottom: 14px;
}

.spec-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  gap: 10px;
}

.spec-toolbar__left {
  display: flex;
  gap: 10px;
  align-items: center;
}

.empty-spec-box {
  padding: 28px 16px;
  text-align: center;
  color: var(--n1-text-3);
  border: 1px dashed var(--n1-border);
  border-radius: 8px;
}

.spec-table-wrap {
  border: 1px solid var(--n1-border);
  border-radius: 8px;
  overflow: hidden;
}

.spec-grid-header,
.spec-grid-row {
  display: grid;
  grid-template-columns: 92px 1.1fr 1fr 1.2fr 1.1fr 86px 128px;
  gap: 8px;
  align-items: center;
  padding: 8px 10px;
}

.feature-grid-header,
.feature-grid-row {
  display: grid;
  grid-template-columns: 44px 1fr 1fr 128px;
  gap: 8px;
  align-items: center;
  padding: 8px 10px;
}

.spec-grid-header,
.feature-grid-header {
  background: var(--n1-table-header-bg);
  color: var(--n1-text-2);
  font-size: 12px;
  font-weight: 600;
  border-bottom: 1px solid var(--n1-border);
}

.spec-grid-row + .spec-grid-row,
.feature-grid-row + .feature-grid-row {
  border-top: 1px solid var(--n1-divider);
}

.spec-rank-cell {
  display: flex;
  align-items: center;
  gap: 4px;
}

.spec-index {
  font-size: 12px;
  color: var(--n1-text-2);
  font-weight: 600;
}

.row-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
</style>
