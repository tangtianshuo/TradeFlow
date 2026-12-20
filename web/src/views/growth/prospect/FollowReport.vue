<!--
  作者: Void
  创建: 2026-12-18

  描述: 展示站点转化率、二次信效果、供应商用量和可调估算
-->
<template>
  <section v-loading="loading" class="report">
    <div class="line">
      <strong>站点获客成效</strong>
      <el-radio-group v-model="days" @change="load">
        <el-radio-button v-for="n in ['7', '30', '90', 'all']" :key="n" :value="n">
          {{ n === 'all' ? '全部' : '近 ' + n + ' 天' }}
        </el-radio-button>
      </el-radio-group>
      <el-button @click="load">
        刷新
      </el-button>
    </div>
    <template v-if="data">
      <div class="tiles">
        <div v-for="k in kpis" :key="k.label" class="tile">
          <span>{{ k.label }}</span><b>{{ rate(k.n, k.base) }}</b><small>{{ k.n }} / {{ k.base }} {{ k.unit }}</small>
        </div>
      </div>
      <div class="panels">
        <article>
          <h3>新增企业转化</h3>
          <p>以所选期间首次发现的企业为基数，同一企业的多个联系人只计一次。</p>
          <div v-for="step in stages" :key="step.name" class="stage">
            <span>{{ step.name }}</span>
            <div class="track">
              <div :style="{ width: (data.discovered ? (100 * step.value) / data.discovered : 0) + '%' }" />
            </div>
            <b>{{ step.value }}</b><span>{{ rate(step.value, data.discovered) }}</span>
          </div>
          <p>
            触达按邮件服务器接受计算，回复含拒绝与退订。询价来自回复研判。赢单仅统计会话明确关联的同客户、同站点已赢商机，不要求先识别到询价。
          </p>
        </article>
        <article>
          <h3>同期获客成本 · 人民币</h3>
          <p>按账单填入每点单价。未核账预留量不计入合计。不同平台点数分开核算。</p>
          <div v-for="u in data.usage" :key="u.source" class="cost">
            <span><strong>{{ providers[u.source] }}</strong> · {{ u.credits }} 点<small v-if="u.unsettled">另有 {{ u.unsettled }} 点待核对</small></span>
            <el-input-number
              v-if="u.credits"
              v-model="prices[u.source]"
              :aria-label="providers[u.source] + ' 每点单价'"
              :min="0"
              :max="100000"
              :controls="false"
              :precision="4"
              placeholder="元 / 点"
            />
            <b>{{
              money(u.credits ? (prices[u.source] == null ? null : u.credits * prices[u.source]!) : 0)
            }}</b>
          </div>
          <p v-if="!data.usage.length">
            该期间暂无数据源用量记录。
          </p>
          <div class="cost">
            <span>模型、邮箱及其他支出</span><el-input-number
              v-model="extra"
              aria-label="其他支出"
              :controls="false"
              :min="0"
              :precision="2"
              :max="100000000"
            /><b>{{ money(extra || 0) }}</b>
          </div>
          <div class="totals">
            <span>已知支出估算<b>{{ total == null ? '待填单价' : money(total) }}</b></span>
            <span>每家新企业<b>{{ unit(data.discovered) }}</b></span>
            <span>每家询价企业<b>{{ unit(data.rfq) }}</b></span>
            <span>每家赢单企业<b>{{ unit(data.won) }}</b></span>
          </div>
          <p>
            支出按期间内发起的全站任务归集，可能包含老客户用量。仅作测算，未填写的其他支出按零计。切换时间范围重置其他支出。
          </p>
        </article>
      </div>
    </template>
    <el-empty v-else-if="!loading" description="读取失败，请刷新" />
  </section>
</template>
<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'

import { estimate, follow, providers, rate, type Metrics } from '@/api/growth/follow'

const props = defineProps<{ siteId: string }>()
const days = ref('30')
const data = ref<Metrics>()
const prices = ref<Partial<Record<keyof typeof providers, number>>>({})
const extra = ref(0)
const loading = ref(false)
const total = computed(() => estimate(data.value?.usage ?? [], prices.value, extra.value || 0))
const money = (n: number | null) => (n == null ? '—' : '¥' + n.toFixed(2))
const unit = (n: number) => money(n && total.value != null ? total.value / n : null)
const kpis = computed(() => {
  const d = data.value!
  return [
    { label: '入库率', n: d.joined, base: d.discovered, unit: '家新增' },
    { label: '回复率', n: d.replied, base: d.sent, unit: '家触达' },
    { label: '询价转化率', n: d.rfq, base: d.sent, unit: '家触达' },
    { label: '二次信后回复率', n: d.afterSecond, base: d.seconds, unit: '封二次信' },
  ]
})
const stages = computed(() => {
  const d = data.value!
  return [
    { name: '发现企业', value: d.discovered },
    { name: '加入 CRM', value: d.joined },
    { name: '首封触达', value: d.sent },
    { name: '收到回复', value: d.replied },
    { name: '出现询价', value: d.rfq },
    { name: '关联赢单', value: d.won },
  ]
})
let last = ''
let version = 0
async function load() {
  const request = ++version
  loading.value = true
  data.value = undefined
  if (last !== days.value) extra.value = 0
  last = days.value
  try {
    const result = await follow.metrics(props.siteId, days.value)
    if (request === version) data.value = result
  } finally {
    if (request === version) loading.value = false
  }
}
onMounted(load)
</script>
<style scoped>
.report {
  color: var(--n1-text-1);
  line-height: 1.6;
}
.line,
.tiles,
.panels,
.cost,
.stage,
.totals {
  display: flex;
  align-items: center;
  gap: 14px;
}
.line {
  flex-wrap: wrap;
}
.line strong {
  margin-right: auto;
}
.tiles,
.panels {
  margin-top: 18px;
  display: grid;
  align-items: stretch;
}
.tiles {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.panels {
  grid-template-columns: 1fr 1.12fr;
}
.tile,
article {
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
  padding: 19px;
}
h3 {
  margin: 0;
  font-size: 16px;
}
small,
p,
.tile span,
.totals span {
  font-size: 13px;
  color: var(--n1-text-2);
}
b,
small {
  display: block;
}
.tile b {
  font-size: 27px;
  font-variant-numeric: tabular-nums;
}
.stage {
  margin: 21px 0;
  display: grid;
  grid-template-columns: 74px 1fr 32px 62px;
  text-align: right;
}
.stage span:first-child {
  text-align: left;
}
.track,
.track div {
  height: 10px;
  border-radius: 8px;
  background: var(--el-fill-color);
}
.track div {
  background: var(--n1-color-primary);
}
.cost {
  border-bottom: 1px solid var(--n1-border);
  padding: 12px 0;
  flex-wrap: wrap;
}
.cost span {
  flex: 1;
  min-width: 118px;
}
.cost b {
  min-width: 68px;
  text-align: right;
}
.el-input-number {
  width: 104px;
}
.totals {
  justify-content: space-between;
  flex-wrap: wrap;
  background: var(--n1-color-primary-bg-light);
  border-radius: 8px;
  padding: 16px;
  margin-top: 18px;
}
.totals b {
  color: var(--n1-color-primary);
  font-size: 18px;
}
@media (max-width: 1150px) {
  .panels {
    grid-template-columns: 1fr;
  }
  .tiles {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
