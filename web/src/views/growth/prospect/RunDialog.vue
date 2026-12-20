<!--
  作者: Void
  创建: 2026-12-17

  描述: 选择商品、市场与查询来源，明确确认付费请求
-->
<template>
  <el-dialog
    :model-value="true"
    title="新建获客任务"
    width="min(610px, 95vw)"
    :close-on-click-modal="false"
    :show-close="!busy"
    :close-on-press-escape="!busy"
    @close="emit('close')"
  >
    <el-form label-position="top" :disabled="busy" @submit.prevent>
      <el-form-item label="数据来源">
        <el-radio-group v-model="source" @change="changeSource">
          <el-radio-button v-for="(label, key) in sources" :key="key" :value="key">
            {{
              label
            }}
          </el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-alert
        v-if="problem"
        type="warning"
        :closable="false"
        :title="problem"
        show-icon
      />
      <el-form-item :label="siteName + ' · 已上架商品（可选）'">
        <el-select
          v-model="productId"
          clearable
          filterable
          placeholder="直接研究市场"
          @change="selectProduct"
        >
          <el-option
            v-for="item in products"
            :key="item.id"
            :value="item.id"
            :label="item.code + ' · ' + item.title"
          />
        </el-select>
      </el-form-item>
      <div class="pair">
        <el-form-item label="目标市场">
          <el-select
            v-model="market"
            filterable
            allow-create
            default-first-option
            :disabled="source === 'importyeti'"
          >
            <el-option v-for="(label, key) in markets" :key="key" :value="key" :label="label + ' · ' + key" />
          </el-select>
        </el-form-item>
        <el-form-item :label="source === 'ted' ? '采购分类 CPV' : '产品与渠道关键词'">
          <el-input
            v-model="term"
            :maxlength="source === 'ted' ? 8 : 150"
            :placeholder="source === 'ted' ? '8 位分类代码' : '如 industrial filter'"
          />
        </el-form-item>
      </div>
      <template v-if="source === 'ted'">
        <el-form-item label="公告发布日期">
          <el-date-picker
            v-model="dates"
            type="daterange"
            range-separator="至"
            value-format="YYYY-MM-DD"
            :clearable="false"
          />
        </el-form-item>
        <el-checkbox v-model="mainOnly">
          仅匹配主采购分类
        </el-checkbox>
        <el-button link type="primary" @click="example">
          填入德国空气过滤器示例
        </el-button>
      </template>
      <div class="pair">
        <el-form-item label="本次最多获取">
          <el-input-number v-model="limit" :min="1" :max="max" :step="5" />
        </el-form-item>
        <el-form-item v-if="source !== 'tavily'" label="来源页码">
          <el-input-number v-model="page" :min="1" :max="100" />
        </el-form-item>
      </div>
      <div class="cost">
        <template v-if="source === 'ted'">
          免费检索公共采购公告。采购方与中标方分开标注，标段及截止日期以原公告为准。
        </template>
        <template v-else>
          {{
            source === 'importyeti'
              ? '按产品词查美国海运进口商，约 0.1 点/行。'
              : '每次 Basic 搜索 1 点。候选域名和市场归属需要核实。'
          }}
          每日上限 {{ options[source].daily }} 点。
          <br>
          <el-checkbox v-model="confirmed" :disabled="!!problem">
            确认本次预计消耗 {{ cost }} 点
          </el-checkbox>
        </template>
      </div>
    </el-form>
    <template #footer>
      <el-button :disabled="busy" @click="emit('close')">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="busy"
        :disabled="!!problem || (source !== 'ted' && !confirmed)"
        @click="submit"
      >
        提交采集
      </el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'

import { prospectRequestId, prospects, sources, type Options, type Source, type RunInput } from '@/api/growth/prospect'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{ options: Options; siteId: string; initial?: RunInput }>()
const emit = defineEmits<{ close: []; created: [id: string] }>()
const auth = useAuthStore()
const markets = {
  DEU: '德国',
  FRA: '法国',
  NLD: '荷兰',
  ESP: '西班牙',
  ITA: '意大利',
  POL: '波兰',
  AUT: '奥地利',
  BEL: '比利时',
  SWE: '瑞典',
  DNK: '丹麦',
  GBR: '英国',
  USA: '美国',
  CAN: '加拿大',
  AUS: '澳大利亚',
}
const products = computed(() => props.options.products.filter((p) => p.siteId === props.siteId))
const siteName = computed(() => props.options.sites.find((s) => s.id === props.siteId)?.name)
const prior = props.initial
const source = ref<Source>(prior?.source ?? 'ted')
const productId = ref(prior?.productId ?? '')
const term = ref(prior?.term ?? '')
const market = ref(prior?.market ?? 'DEU')
const mainOnly = ref(prior?.mainOnly ?? true)
const today = new Date().toISOString().slice(0, 10)
const dates = ref([prior?.start ?? new Date().getFullYear() - 1 + '-01-01', prior?.end ?? today])
const page = ref(prior?.page ?? 1)
const limit = ref(prior?.limit ?? 50)
const busy = ref(false)
const confirmed = ref(false)
const max = computed(() => (source.value === 'ted' ? 100 : source.value === 'importyeti' ? 50 : 20))
const cost = computed(() => (source.value === 'importyeti' ? limit.value / 10 : 1))
const problem = computed(() => {
  if (source.value === 'ted') return ''
  if (source.value === 'importyeti' && !auth.hasPermission('growth:prospect:import'))
    return '需要美国进口数据扣点权限'
  const config = props.options[source.value]
  if (!config.enabled)
    return (
      '来源未启用，请在 API 和 Worker 配置 ' +
      (source.value === 'tavily' ? 'TAVILY_API_KEY' : 'IMPORTYETI_API_KEY') +
      ' 和每日点数上限'
    )
  return cost.value > config.daily ? '本次用量超过单日上限' : ''
})
function selectProduct() {
  if (source.value !== 'ted')
    term.value = products.value.find((p) => p.id === productId.value)?.title.slice(0, 150) ?? ''
}
function changeSource() {
  page.value = 1
  limit.value = source.value === 'ted' ? 50 : 10
  term.value = ''
  market.value = source.value === 'ted' ? 'DEU' : 'USA'
  selectProduct()
}
function example() {
  term.value = '42514310'
  market.value = 'DEU'
  mainOnly.value = true
  dates.value = ['2025-01-01', today]
  page.value = 1
  limit.value = 100
  productId.value = ''
}
let requestId = prospectRequestId()
watch([source, productId, market, term, dates, page, limit, mainOnly], () => {
  confirmed.value = false
  requestId = prospectRequestId()
})
async function submit() {
  if (busy.value || problem.value) return
  if (!/^[A-Z]{3}$/.test(market.value) || !term.value.trim() || !limit.value || !page.value)
    return ElMessage.warning('请填入市场三字码、查询词和有效数量')
  if (source.value === 'ted' && (!/^\d{8}$/.test(term.value) || !dates.value?.[1]))
    return ElMessage.warning('请输入 8 位 CPV 和日期范围')
  busy.value = true
  try {
    const id = await prospects.run({
      siteId: props.siteId,
      requestId,
      productId: productId.value || undefined,
      source: source.value,
      market: market.value,
      term: term.value.trim(),
      page: page.value,
      limit: limit.value,
      ...(source.value === 'ted'
        ? { start: dates.value[0], end: dates.value[1], mainOnly: mainOnly.value }
        : { confirmSpend: confirmed.value }),
    })
    emit('created', id)
  } catch {
    /* 请求层显示错误。同一表单重试保留幂等键。 */
  } finally {
    busy.value = false
  }
}
</script>
<style scoped>
.pair {
  display: grid;
  grid-template-columns: 1fr 1.3fr;
  gap: 16px;
  margin-top: 12px;
}
.cost {
  background: var(--n1-canvas);
  padding: 12px 16px;
  border-radius: var(--n1-radius-small);
  line-height: 1.7;
  color: var(--n1-text-2);
}
.el-checkbox + .el-button {margin-left:12px}
.el-alert {
  margin-bottom: 16px;
}
@media (max-width: 560px) {
  .pair {
    display: block;
  }
}
</style>
