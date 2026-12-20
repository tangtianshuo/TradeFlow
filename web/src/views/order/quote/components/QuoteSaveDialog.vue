<!--
  作者: Void
  创建: 2026-12-11

  描述: 交易履约（Order）多版本报价新建/编辑/派生新版弹窗：支持标准 SKU 快照行与 OEM 非标定制行混排、阶梯价、MOQ 与贸易术语配置
-->
<template>
  <el-dialog
    v-model="visible"
    :title="dialogTitle"
    width="1040px"
    destroy-on-close
  >
    <el-alert
      v-if="deriveNewVersion"
      type="warning"
      :closable="false"
      show-icon
      style="margin-bottom: 12px"
      :title="`原版本 v${sourceVersionNo} 已冻结，保存后将基于当前条款派生 v${sourceVersionNo + 1} 新版本并替代旧版。`"
    />

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="108px"
    >
      <el-row :gutter="14">
        <el-col :span="8">
          <el-form-item label="关联商机" prop="opportunityId">
            <el-select
              v-model="form.opportunityId"
              filterable
              allow-create
              default-first-option
              placeholder="选择商机或输入商机 ID"
              style="width: 100%"
              @change="handleOpportunityChange"
            >
              <el-option
                v-for="opp in opportunities"
                :key="opp.id"
                :label="`${opp.oppNo} - ${opp.title}`"
                :value="opp.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="归属站点" prop="siteId">
            <el-select
              v-model="form.siteId"
              placeholder="选择站点"
              style="width: 100%"
            >
              <el-option
                v-for="site in sites"
                :key="site.id"
                :label="site.name"
                :value="site.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="报价币种" prop="currency">
            <el-select v-model="form.currency" style="width: 100%">
              <el-option
                v-for="cur in ORDER_CURRENCY_OPTIONS"
                :key="cur"
                :label="cur"
                :value="cur"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="14">
        <el-col :span="8">
          <el-form-item label="贸易术语" prop="incoterm">
            <el-select v-model="form.incoterm" style="width: 100%">
              <el-option
                v-for="term in ORDER_INCOTERM_OPTIONS"
                :key="term"
                :label="term"
                :value="term"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="指定港口/地点" prop="namedPlace">
            <el-input
              v-model="form.namedPlace"
              placeholder="如 Ningbo Port / Hamburg"
              maxlength="120"
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="交期（天）" prop="leadTimeDays">
            <el-input-number
              v-model="form.leadTimeDays"
              :min="1"
              :max="365"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="14">
        <el-col :span="12">
          <el-form-item label="付款条款" prop="paymentTerms">
            <el-input
              v-model="form.paymentTerms"
              placeholder="如 30% T/T Deposit, 70% Balance Before Shipment"
              maxlength="255"
            />
          </el-form-item>
        </el-col>
        <el-col :span="6">
          <el-form-item label="报价有效期至" prop="validUntil">
            <el-date-picker
              v-model="form.validUntil"
              type="datetime"
              value-format="x"
              placeholder="选择截止时间"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="6">
          <el-form-item label="预估毛利率(%)">
            <el-input-number
              v-model="form.estimatedMarginRate"
              :min="0"
              :max="100"
              :precision="2"
              placeholder="可选"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="14">
        <el-col :span="8">
          <el-form-item label="运费">
            <el-input-number
              v-model="form.freightAmount"
              :min="0"
              :precision="2"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="打样费">
            <el-input-number
              v-model="form.sampleFee"
              :min="0"
              :precision="2"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <div class="total-summary-box">
            <span>整单合计：</span>
            <strong>{{ form.currency }} {{ computedTotals.totalAmount.toFixed(2) }}</strong>
          </div>
        </el-col>
      </el-row>

      <div class="items-header">
        <div class="items-title-group">
          <h4 class="section-title">
            报价明细行（标准 SKU 快照与 OEM 非标定制混排）
          </h4>
          <span class="items-tip">变更数量时将自动匹配已配置的阶梯价</span>
        </div>
        <div class="items-actions">
          <el-select
            v-model="selectedSkuId"
            filterable
            remote
            clearable
            :remote-method="searchSkus"
            :loading="skuLoading"
            placeholder="搜索并添加标准 SKU"
            style="width: 240px"
            @change="handleAddStandardSku"
          >
            <el-option
              v-for="sku in skuOptions"
              :key="sku.id"
              :label="`${sku.skuCode} · ${resolveSkuName(sku)}`"
              :value="sku.id"
            />
          </el-select>
          <el-button type="primary" plain @click="addCustomOemItem">
            + 添加 OEM 非标行
          </el-button>
        </div>
      </div>

      <el-table :data="form.items" border size="small" max-height="360">
        <el-table-column label="#" width="44" align="center">
          <template #default="{ $index }">
            {{ $index + 1 }}
          </template>
        </el-table-column>
        <el-table-column label="类型" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="row.isCustom ? 'warning' : 'success'" size="small">
              {{ row.isCustom ? 'OEM非标' : '标准SKU' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="编码 / 品名与规格" min-width="220">
          <template #default="{ row }">
            <div class="line-item-cell">
              <div class="line-item-meta">
                <el-input
                  v-model="row.skuCodeSnapshot"
                  :disabled="!row.isCustom"
                  placeholder="OEM型号 / SKU编码"
                  size="small"
                  style="width: 135px"
                />
                <el-input
                  v-model="row.itemName"
                  placeholder="产品名称"
                  size="small"
                  style="flex: 1"
                />
              </div>
              <el-input
                v-model="row.packingNote"
                placeholder="打样 / OEM 定制 / 包装备注"
                size="small"
              />
            </div>
          </template>
        </el-table-column>
        <el-table-column label="单位" width="76">
          <template #default="{ row }">
            <el-input v-model="row.unit" size="small" placeholder="PCS" />
          </template>
        </el-table-column>
        <el-table-column label="MOQ" width="90">
          <template #default="{ row }">
            <el-input-number
              v-model="row.moq"
              :min="1"
              :controls="false"
              size="small"
              style="width: 100%"
            />
          </template>
        </el-table-column>
        <el-table-column label="数量" width="108">
          <template #default="{ row }">
            <el-input-number
              v-model="row.quantity"
              :min="0.0001"
              :precision="2"
              :controls="false"
              size="small"
              style="width: 100%"
              @change="() => handleQuantityChange(row)"
            />
            <div v-if="row.quantity < row.moq" class="moq-warn">
              低于 MOQ({{ row.moq }})
            </div>
          </template>
        </el-table-column>
        <el-table-column label="单价" width="110">
          <template #default="{ row }">
            <el-input-number
              v-model="row.unitPrice"
              :min="0"
              :precision="4"
              :controls="false"
              size="small"
              style="width: 100%"
            />
          </template>
        </el-table-column>
        <el-table-column label="行小计" width="100" align="right">
          <template #default="{ row }">
            {{ (Number(row.quantity || 0) * Number(row.unitPrice || 0)).toFixed(2) }}
          </template>
        </el-table-column>
        <el-table-column label="阶梯价" width="110" align="center">
          <template #default="{ row, $index }">
            <el-button link type="primary" size="small" @click="openTierEditor($index)">
              {{ row.tierPricing?.length ? `已设 ${row.tierPricing.length} 档` : '配置阶梯' }}
            </el-button>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="66" align="center">
          <template #default="{ $index }">
            <el-button link type="danger" size="small" @click="removeItem($index)">
              移除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-form>

    <el-dialog
      v-model="tierDialogVisible"
      title="配置阶梯报价（按数量自动生效）"
      width="480px"
      append-to-body
    >
      <div class="tier-list">
        <div v-for="(tier, idx) in editingTiers" :key="idx" class="tier-row">
          <span>起订量 ≥</span>
          <el-input-number v-model="tier.minQty" :min="1" size="small" style="width: 120px" />
          <span>单价</span>
          <el-input-number
            v-model="tier.unitPrice"
            :min="0"
            :precision="4"
            size="small"
            style="width: 130px"
          />
          <el-button link type="danger" size="small" @click="editingTiers.splice(idx, 1)">
            删
          </el-button>
        </div>
        <el-button type="primary" plain size="small" @click="addTierRow">
          + 增加阶梯档位
        </el-button>
      </div>
      <template #footer>
        <el-button @click="tierDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" @click="confirmTierEditor">
          应用阶梯价
        </el-button>
      </template>
    </el-dialog>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">
        {{ deriveNewVersion ? `保存并生成 v${sourceVersionNo + 1}` : '保存报价' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { CrmOpportunityVO } from '@/api/crm/account'
import type {
  OrderQuoteItemInput,
  OrderQuoteTierPrice,
  OrderQuoteVO,
} from '@/api/order/quote'
import {
  ORDER_CURRENCY_OPTIONS,
  ORDER_INCOTERM_OPTIONS,
  computeQuoteTotals,
  createQuoteApi,
  getQuoteDetailApi,
  ORDER_QUOTE_STATUS,
  resolveTierUnitPrice,
  updateQuoteApi,
} from '@/api/order/quote'
import type { PimSkuVO } from '@/api/pim/product'
import { getSkuPageApi } from '@/api/pim/product'

const props = defineProps<{
  sites: CmsSiteVO[]
  opportunities: CrmOpportunityVO[]
}>()

const emit = defineEmits<{
  saved: []
}>()

const visible = ref(false)
const saving = ref(false)
const formRef = ref<FormInstance>()

const editingQuoteId = ref<string | null>(null)
const deriveNewVersion = ref(false)
const sourceVersionNo = ref(1)

const skuLoading = ref(false)
const skuOptions = ref<PimSkuVO[]>([])
const selectedSkuId = ref<string | undefined>(undefined)

const tierDialogVisible = ref(false)
const tierEditingIndex = ref(-1)
const editingTiers = ref<OrderQuoteTierPrice[]>([])

interface EditableQuoteItem extends OrderQuoteItemInput {
  tierPricing: OrderQuoteTierPrice[]
}

const form = reactive({
  opportunityId: '',
  siteId: '',
  accountId: null as string | null,
  incoterm: 'FOB',
  namedPlace: '',
  paymentTerms: '30% T/T Deposit, 70% Balance Before Shipment',
  leadTimeDays: 25,
  validUntil: String(Date.now() + 14 * 24 * 3600 * 1000),
  currency: 'USD',
  freightAmount: 0,
  sampleFee: 0,
  estimatedMarginRate: undefined as number | undefined,
  items: [] as EditableQuoteItem[],
})

const rules: FormRules = {
  opportunityId: [{ required: true, message: '请选择或输入关联商机', trigger: 'change' }],
  siteId: [{ required: true, message: '请选择归属站点', trigger: 'change' }],
  incoterm: [{ required: true, message: '请选择贸易术语', trigger: 'change' }],
  namedPlace: [{ required: true, message: '请填写港口或交货地', trigger: 'blur' }],
  paymentTerms: [{ required: true, message: '请填写付款条款', trigger: 'blur' }],
  validUntil: [{ required: true, message: '请选择报价有效期', trigger: 'change' }],
}

const dialogTitle = computed(() => {
  if (!editingQuoteId.value) {
    return '新建报价草稿'
  }
  if (deriveNewVersion.value) {
    return `基于 v${sourceVersionNo.value} 派生新版本报价`
  }
  return `编辑报价 v${sourceVersionNo.value}`
})

const computedTotals = computed(() =>
  computeQuoteTotals(form.items, form.freightAmount, form.sampleFee),
)

function resolveSkuName(sku: PimSkuVO): string {
  return sku.nameI18n?.zh || sku.nameI18n?.en || sku.skuCode
}

async function searchSkus(keyword = ''): Promise<void> {
  skuLoading.value = true
  try {
    const page = await getSkuPageApi({ pageNo: 1, pageSize: 30, keyword: keyword || undefined, status: 1 })
    skuOptions.value = page.list
  }
  catch {
    skuOptions.value = []
  }
  finally {
    skuLoading.value = false
  }
}

function resetForm(): void {
  form.opportunityId = ''
  form.siteId = props.sites[0]?.id || ''
  form.accountId = null
  form.incoterm = 'FOB'
  form.namedPlace = ''
  form.paymentTerms = '30% T/T Deposit, 70% Balance Before Shipment'
  form.leadTimeDays = 25
  form.validUntil = String(Date.now() + 14 * 24 * 3600 * 1000)
  form.currency = 'USD'
  form.freightAmount = 0
  form.sampleFee = 0
  form.estimatedMarginRate = undefined
  form.items = []
  selectedSkuId.value = undefined
}

function openCreate(defaultOppId?: string): void {
  editingQuoteId.value = null
  deriveNewVersion.value = false
  sourceVersionNo.value = 1
  resetForm()
  if (defaultOppId) {
    form.opportunityId = defaultOppId
    handleOpportunityChange(defaultOppId)
  }
  searchSkus()
  visible.value = true
}

async function openEdit(quote: OrderQuoteVO): Promise<void> {
  editingQuoteId.value = quote.id
  sourceVersionNo.value = quote.versionNo
  deriveNewVersion.value = quote.status !== ORDER_QUOTE_STATUS.DRAFT
  resetForm()
  visible.value = true
  searchSkus()

  const detail = quote.items ? quote : await getQuoteDetailApi(quote.id)
  deriveNewVersion.value = detail.status !== ORDER_QUOTE_STATUS.DRAFT
  form.opportunityId = detail.opportunityId
  form.siteId = detail.siteId
  form.accountId = detail.accountId
  form.incoterm = detail.incoterm
  form.namedPlace = detail.namedPlace
  form.paymentTerms = detail.paymentTerms
  form.leadTimeDays = detail.leadTimeDays
  form.validUntil = String(detail.validUntil || Date.now() + 14 * 24 * 3600 * 1000)
  form.currency = detail.currency
  form.freightAmount = Number(detail.freightAmount || 0)
  form.sampleFee = Number(detail.sampleFee || 0)
  form.estimatedMarginRate = detail.estimatedMarginRate == null ? undefined : Number((detail.estimatedMarginRate * 100).toFixed(2))
  form.items = (detail.items || []).map(item => ({
    lineNo: item.lineNo,
    isCustom: item.isCustom,
    skuId: item.skuId,
    skuVersionId: item.skuVersionId,
    skuCodeSnapshot: item.skuCodeSnapshot,
    itemName: item.itemName,
    specSnapshot: item.specSnapshot,
    unit: item.unit,
    moq: item.moq || 1,
    quantity: Number(item.quantity),
    unitPrice: Number(item.unitPrice),
    tierPricing: item.tierPricing ? [...item.tierPricing] : [],
    packingNote: item.packingNote || '',
  }))
}

function handleOpportunityChange(oppId: string): void {
  const matched = props.opportunities.find(item => item.id === oppId)
  if (matched) {
    if (matched.originSiteId) {
      form.siteId = matched.originSiteId
    }
    form.accountId = matched.accountId
    if (matched.currency) {
      form.currency = matched.currency
    }
  }
}

function handleAddStandardSku(skuId: string | undefined): void {
  if (!skuId) {
    return
  }
  const sku = skuOptions.value.find(item => item.id === skuId)
  if (!sku) {
    return
  }
  if (!sku.currentVersionId) {
    ElMessage.warning('该 SKU 尚无不可变版本快照，无法锁定报价')
    selectedSkuId.value = undefined
    return
  }
  const refPrice = Number(sku.referencePrice || 0)
  const moq = sku.moq || 1
  form.items.push({
    isCustom: false,
    skuId: sku.id,
    skuVersionId: sku.currentVersionId,
    skuCodeSnapshot: sku.skuCode,
    itemName: resolveSkuName(sku),
    specSnapshot: sku.specs || {},
    unit: sku.unit || 'PCS',
    moq,
    quantity: moq,
    unitPrice: refPrice,
    tierPricing: [],
    packingNote: '',
  })
  selectedSkuId.value = undefined
}

function addCustomOemItem(): void {
  form.items.push({
    isCustom: true,
    skuId: null,
    skuVersionId: null,
    skuCodeSnapshot: '',
    itemName: '',
    specSnapshot: {},
    unit: 'PCS',
    moq: 1,
    quantity: 100,
    unitPrice: 0,
    tierPricing: [],
    packingNote: '',
  })
}

function removeItem(index: number): void {
  form.items.splice(index, 1)
}

function handleQuantityChange(row: EditableQuoteItem): void {
  if (row.tierPricing.length > 0) {
    row.unitPrice = resolveTierUnitPrice(row.tierPricing, row.quantity, row.unitPrice)
  }
}

function openTierEditor(index: number): void {
  tierEditingIndex.value = index
  const row = form.items[index]
  editingTiers.value = (row.tierPricing || []).map(item => ({ ...item }))
  tierDialogVisible.value = true
}

function addTierRow(): void {
  const row = form.items[tierEditingIndex.value]
  editingTiers.value.push({
    minQty: row?.moq || 100,
    unitPrice: row?.unitPrice || 0,
  })
}

function confirmTierEditor(): void {
  const row = form.items[tierEditingIndex.value]
  if (!row) {
    return
  }
  row.tierPricing = editingTiers.value
    .filter(item => item.minQty > 0 && item.unitPrice >= 0)
    .sort((a, b) => a.minQty - b.minQty)
  row.unitPrice = resolveTierUnitPrice(row.tierPricing, row.quantity, row.unitPrice)
  tierDialogVisible.value = false
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  if (form.items.length === 0) {
    ElMessage.warning('请至少添加一条标准 SKU 行或 OEM 非标行')
    return
  }
  const hasInvalidItem = form.items.some(item => !item.itemName.trim() || item.quantity <= 0)
  if (hasInvalidItem) {
    ElMessage.warning('请完善明细行品名并确保数量大于 0')
    return
  }

  saving.value = true
  try {
    const payload = {
      opportunityId: form.opportunityId,
      siteId: form.siteId,
      accountId: form.accountId,
      incoterm: form.incoterm,
      namedPlace: form.namedPlace.trim(),
      paymentTerms: form.paymentTerms.trim(),
      leadTimeDays: form.leadTimeDays,
      validUntil: Number(form.validUntil),
      currency: form.currency,
      freightAmount: Number(form.freightAmount || 0),
      sampleFee: Number(form.sampleFee || 0),
      estimatedMarginRate: form.estimatedMarginRate == null ? null : Number((form.estimatedMarginRate / 100).toFixed(4)),
      createNewVersion: deriveNewVersion.value || undefined,
      items: form.items.map((item, idx) => ({
        lineNo: idx + 1,
        isCustom: item.isCustom,
        skuId: item.isCustom ? null : item.skuId,
        skuVersionId: item.isCustom ? null : item.skuVersionId,
        skuCodeSnapshot: item.skuCodeSnapshot?.trim() || null,
        itemName: item.itemName.trim(),
        specSnapshot: item.specSnapshot || {},
        unit: item.unit.trim() || 'PCS',
        moq: item.moq,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        tierPricing: item.tierPricing.length > 0 ? item.tierPricing : null,
        packingNote: item.packingNote?.trim() || null,
      })),
    }

    if (editingQuoteId.value) {
      await updateQuoteApi(editingQuoteId.value, payload)
      ElMessage.success(deriveNewVersion.value ? '已派生新版本报价' : '报价更新成功')
    }
    else {
      await createQuoteApi(payload)
      ElMessage.success('报价草稿创建成功')
    }
    visible.value = false
    emit('saved')
  }
  finally {
    saving.value = false
  }
}

defineExpose({ openCreate, openEdit })
</script>

<style scoped>
.total-summary-box {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-fill-hover);
  color: var(--n1-text-1);
}

.items-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 12px 0 8px;
}

.items-title-group {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.items-tip {
  font-size: 12px;
  color: var(--n1-text-3);
}

.items-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.line-item-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.line-item-meta {
  display: flex;
  gap: 6px;
}

.moq-warn {
  margin-top: 2px;
  font-size: 11px;
  color: var(--el-color-warning);
}

.tier-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tier-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
