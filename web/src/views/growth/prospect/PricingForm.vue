<!--
  作者: Void
  创建: 2026-12-18

  描述: 按已发布 SKU 选择报价明细、核对费用和预计毛利
-->
<template>
  <div class="editor">
    <div class="title">
      <b>匹配商品</b><el-input
        v-model="keyword"
        clearable
        aria-label="搜索报价商品"
        placeholder="搜索本站商品、SKU 或规格"
        @clear="search"
        @keyup.enter="search"
      /><el-button :loading="searching" @click="search">
        搜索
      </el-button>
    </div>
    <div class="choices">
      <button
        v-for="p in options"
        :key="p.versionId"
        type="button"
        class="choice"
        :disabled="selected(p) || form.lines.length >= 20"
        @click="add(p)"
      >
        <span><b>{{ p.code }}</b> · {{ p.title }}
          <el-tag v-if="p.score > 0" size="small" type="success">匹配</el-tag>
          <small>{{ p.zh }} {{ Object.values(p.specs).join(' · ') }} · 起订 {{ p.moq }} {{ p.unit }}</small></span>
        <span>{{ p.ref ? p.currency + ' ' + Number(p.ref) : '暂无参考价'
        }}<small>{{ selected(p) ? '已添加' : '＋ 加入报价' }}</small></span>
      </button>
      <p v-if="!options.length">
        未找到可报价的 SKU。请检查本站商品发布状态和当前版本。
      </p>
    </div>
    <p>按型号、品名与规格匹配。参考价仅供核对，请确认数量单位、售价和采购成本。</p>
    <div v-if="form.lines.length" class="items">
      <div class="line">
        <b>报价行 · {{ currency }}</b><span>数量</span><span>对客单价</span><span>采购单价</span><span />
      </div>
      <div v-for="(l, i) in form.lines" :key="l.versionId" class="line">
        <div>
          <b>{{ product(l)?.code || '版本失效' }}</b><small>{{ product(l)?.unit }} · 起订 {{ product(l)?.moq }}</small>
        </div>
        <el-input-number
          v-model="l.quantity"
          aria-label="报价数量"
          :controls="false"
          :min="0"
          :precision="4"
        />
        <el-input-number
          v-model="l.price"
          aria-label="对客单价"
          :controls="false"
          :min="0"
          :precision="4"
        />
        <el-input-number
          v-model="l.cost"
          aria-label="采购单价"
          :controls="false"
          :min="0"
          :precision="4"
          placeholder="必填"
        />
        <el-button link type="danger" @click="form.lines.splice(i, 1)">
          移除
        </el-button>
      </div>
    </div>
    <div class="grid">
      <label>对客收取运费<el-input-number
        v-model="form.freight"
        aria-label="对客收取运费"
        :controls="false"
        :min="0"
        :precision="2"
      /></label>
      <label>我方物流成本<el-input-number
        v-model="form.shipping"
        aria-label="我方物流成本"
        :controls="false"
        :min="0"
        :precision="2"
      /></label>
      <label>其他成本<el-input-number
        v-model="form.other"
        aria-label="其他成本"
        :controls="false"
        :min="0"
        :precision="2"
      /></label>
    </div>
    <div class="totals">
      <div v-for="entry in summary" :key="entry.label">
        {{ entry.label }}<strong>{{ entry.value }}</strong>
      </div>
    </div>
    <p v-if="warning" class="warning">
      {{ warning }}
    </p>
    <p v-else-if="totals && totals.margin < detail.threshold" class="warning">
      毛利率低于 {{ detail.threshold * 100 }}%，需主管审批后才能发送。
    </p>
    <b>商务条款</b>
    <div class="grid">
      <label>贸易术语<el-select
        v-model="form.incoterm"
        aria-label="贸易术语"
      ><el-option
        v-for="term in ORDER_INCOTERM_OPTIONS"
        :key="term"
        :value="term"
        :label="term"
      /></el-select></label>
      <label>指定地点<el-input v-model="form.place" aria-label="指定地点" maxlength="120" /></label>
      <label>报价语言<el-select
        v-model="form.language"
        aria-label="报价语言"
      ><el-option value="en" label="英文" /><el-option value="zh" label="中文" /></el-select></label>
      <label>交期（天）<el-input-number
        v-model="form.leadDays"
        aria-label="交期天数"
        :min="0"
        :max="3650"
        :precision="0"
        :controls="false"
      /></label>
      <label>有效期（天）<el-input-number
        v-model="form.validDays"
        aria-label="有效期天数"
        :min="1"
        :max="365"
        :precision="0"
        :controls="false"
      /></label>
      <label class="payment">付款条件<el-input
        v-model="form.payment"
        aria-label="付款条件"
        maxlength="255"
        placeholder="使用买家能理解的语言填写"
      /></label>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'

import {
  pricing,
  estimateQuote,
  type Form,
  type PricingDetail,
  type Line,
  type Product,
} from '@/api/growth/pricing'
import { ORDER_INCOTERM_OPTIONS } from '@/api/order/quote'

const props = defineProps<{ detail: PricingDetail }>()
const form = defineModel<Form>({ required: true })
const options = ref(props.detail.candidates)
const products = ref([...options.value])
const keyword = ref(''),
  searching = ref(false)
const selected = (p: Product) => form.value.lines.some((l) => l.versionId === p.versionId)
const product = (l: Line) => products.value.find((p) => p.versionId === l.versionId)
const currency = computed(() => product(form.value.lines[0] ?? { versionId: '' })?.currency)
const totals = computed(() => estimateQuote(form.value))
const money = (n?: number) => (n == null ? '—' : n.toFixed(2))
const summary = computed(() => [
  { label: '报价合计', value: money(totals.value?.revenue) },
  { label: '预计成本', value: money(totals.value?.cost) },
  { label: '预计毛利', value: money(totals.value?.profit) },
  { label: '毛利率', value: totals.value ? (totals.value.margin * 100).toFixed(2) + '%' : '—' },
])
const warning = computed(() => {
  const lines = form.value.lines
  if (!lines.length) return '请选择本站 SKU。'
  if (lines.some((l) => !product(l))) return '商品版本已变化，请移除失效行并重新选择。'
  if (lines.some((l) => product(l)?.currency !== currency.value)) return '同一份报价只能使用一种币种。'
  if (lines.some((l) => l.quantity != null && l.quantity < product(l)!.moq))
    return '报价数量低于起订量，请与客户核对。'
  if (!totals.value) return '请补齐数量、售价、采购成本及费用。'
  return totals.value.profit < 0 ? '当前报价亏损，请重新核价。' : ''
})
const ready = computed(
  () =>
    !warning.value &&
    ORDER_INCOTERM_OPTIONS.includes(form.value.incoterm) &&
    form.value.payment.trim() &&
    form.value.place.trim() &&
    form.value.leadDays != null &&
    form.value.validDays > 0,
)
function add(p: Product) {
  const count = props.detail.count
  const sameUnit = count?.unit?.toLowerCase() === p.unit.toLowerCase()
  form.value.lines.push({
    versionId: p.versionId,
    quantity: !form.value.lines.length && sameUnit ? count?.quantity : undefined,
    price: p.ref ? Number(p.ref) : undefined,
  })
}
async function search() {
  if (searching.value) return
  searching.value = true
  try {
    const data = await pricing.view(props.detail.id, keyword.value.trim())
    options.value = data.candidates
    for (const c of options.value)
      if (!products.value.some((p) => p.versionId === c.versionId)) products.value.push(c)
  } finally {
    searching.value = false
  }
}
defineExpose({ ready })
</script>
<style scoped>
.editor {
  line-height: 1.5;
}
.title,
.choice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.title .el-input {
  max-width: 268px;
  margin-left: auto;
}
.choices {
  max-height: 155px;
  overflow: auto;
  margin: 10px 0 6px;
  border: 1px solid var(--n1-border);
  border-radius: 8px;
}
.choice {
  background: transparent;
  border: 0;
  color: inherit;
  text-align: left;
  width: 100%;
  font: inherit;
  padding: 10px 14px;
  cursor: pointer;
}
.choice + .choice {
  border-top: 1px solid var(--n1-border);
}
.choice:disabled {
  cursor: default;
  background: var(--n1-color-primary-bg-light);
}
.choice:hover:not(:disabled) {
  background: var(--el-fill-color-light);
}
.choice span:last-child {
  text-align: right;
  white-space: nowrap;
}
small,
.editor p,
.grid label,
.line span,
.totals {
  display: block;
  color: var(--n1-text-2);
  font-size: 12px;
}
.choice span:last-child small,
.totals strong {
  color: var(--n1-color-primary);
}
.items {
  overflow: auto;
}
.line {
  display: grid;
  grid-template-columns: 1.25fr repeat(3, 1fr) 40px;
  gap: 10px;
  min-width: 500px;
  align-items: center;
  padding: 6px 0;
}
.grid,
.totals {
  display: grid;
  gap: 12px;
  margin: 12px 0 16px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.grid label {
  display: grid;
  gap: 5px;
}
.editor .el-input-number {
  width: 100%;
  min-width: 0;
}
.totals {
  background: var(--n1-color-primary-bg-light);
  padding: 14px;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-radius: 10px;
}
.totals strong {
  display: block;
  font-size: 17px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.editor .warning {
  color: var(--el-color-warning-dark-2);
}
@media (max-width: 600px) {
  .grid,
  .totals {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
