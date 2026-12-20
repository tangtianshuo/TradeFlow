<!--
  作者: Void
  创建: 2026-12-18

  描述: 本人询盘、报价、买家确认与转单结果汇总
-->
<template>
  <section v-loading="loading" class="pricing">
    <div class="heading">
      <strong>我的报价</strong><span>按开发信会话统计，每个报价组只计一次</span><el-button @click="load">
        刷新报价
      </el-button>
    </div>
    <template v-if="report">
      <div class="stats">
        <div>
          <span>CRM 询盘</span><b>{{ report.inquiries }}</b><small>{{ report.total - report.inquiries }} 条待建询盘</small>
        </div>
        <div>
          <span>已生成报价</span><b>{{ report.drafts }}</b><small>含草稿与审批中</small>
        </div>
        <div>
          <span>正式发出</span><b>{{ report.sent }}</b><small>{{ report.won }} 个商机已赢单</small>
        </div>
        <div v-if="report.orders">
          <span>报价转单率</span><b>{{ rate(report.converted, report.sent) }}</b><small>{{ report.converted }} / {{ report.sent }} 组转为有效订单</small>
        </div>
      </div>
      <N1Table
        v-if="report.list.length"
        :data="report.list"
        :columns="columns"
        :cell-config="{height:70}"
        :show-overflow="false"
        persist-key="GrowthProspect:pricing"
      >
        <template #company="{ row }">
          <el-button link type="primary" @click="open(row.id)">
            {{ row.company }}
          </el-button><small>{{ row.recipient }}</small>
        </template>
        <template #inquiry="{ row }">
          {{ row.inquiryNo || '待建询盘'
          }}<small>{{ intents[row.intent as Intent] }} · {{ date(row.receivedAt) }}</small>
        </template>
        <template #quote="{ row }">
          {{ row.quoteNo ? row.quoteNo + ' v' + row.version : '待核价'
          }}<small v-if="row.status != null">{{ row.currency }} {{ Number(row.amount).toFixed(2) }} ·
            {{ row.queued ? '投递中' : getQuoteStatusMeta(row.status).label }}</small>
        </template>
        <template #sent="{ row }">
          {{ row.sentAt ? date(row.sentAt) : '—'
          }}<small v-if="row.validUntil">有效至 {{ new Date(row.validUntil).toISOString().slice(0, 10) }}</small>
        </template>
        <template #status="{ row }">
          <el-tag :type="row.orderNo || row.stage === 4 ? 'success' : row.stage === 5 ? 'danger' : 'info'">
            {{
              row.orderNo
                ? '已转单'
                : row.stage === 5
                  ? '已丢单'
                  : row.stage === 4
                    ? '商机赢单'
                    : row.confirmed
                      ? '买家已确认'
                      : row.sentAt
                        ? '待买家确认'
                        : row.inquiryNo
                          ? '跟进中'
                          : '待建询盘'
            }}
          </el-tag><small v-if="row.orderNo || row.lostReason">{{ row.orderNo || row.lostReason }}</small>
        </template>
        <template #action="{ row }">
          <el-button type="primary" plain size="small" @click="open(row.id)">
            {{
              row.quoteNo ? '查看报价' : '处理询价'
            }}
          </el-button>
        </template>
      </N1Table>
      <el-empty v-else description="尚无询价。开发信收到询价后会自动进入此处，也可在智能跟单中复核意向。" />
      <el-pagination
        v-if="report.total > 12"
        v-model:current-page="page"
        layout="total,prev,pager,next"
        :page-size="12"
        :total="report.total"
        @current-change="load"
      />
    </template>
    <PricingDrawer v-if="active" :id="active" @close="active = ''" @changed="load" />
  </section>
</template>
<script setup lang="ts">
import { ref, onMounted } from 'vue'

import { rate, intents, type Intent } from '@/api/growth/follow'
import { pricing, type PricingReport } from '@/api/growth/pricing'
import { getQuoteStatusMeta } from '@/api/order/quote'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'

import PricingDrawer from './PricingDrawer.vue'

const props = defineProps<{ siteId: string }>()
const report = ref<PricingReport>(),
  active = ref(''),
  loading = ref(false),
  page = ref(1)
const date = (s: string) => new Date(s).toLocaleDateString('zh-CN')
const columns: N1TableColumn[] = [
  { field: 'company', title: '客户 / 联系人', slot: 'company', minWidth: 192 },
  { field: 'inquiryNo', title: '询盘 / 最近来信', slot: 'inquiry', minWidth: 187 },
  { field: 'quoteNo', title: '最新报价 / 金额', slot: 'quote', minWidth: 194 },
  { field: 'sentAt', title: '最近发出', slot: 'sent', minWidth: 152 },
  { field: 'stage', title: '确认与成交', slot: 'status', minWidth: 160 },
  { field: 'action', title: '操作', slot: 'action', fixed: 'right', width: 116 },
]
async function load() {
  loading.value = true
  try {
    report.value = await pricing.list(props.siteId, page.value)
  } finally {
    loading.value = false
  }
}
function open(id: string) {
  active.value = id
}
onMounted(load)
</script>
<style scoped>
.pricing {
  line-height: 1.5;
  color: var(--n1-text-1);
}
.heading,
.stats {
  display: flex;
  gap: 16px;
  align-items: center;
  margin-bottom: 18px;
}
.heading span,
small,
.stats span {
  font-size: 12px;
  color: var(--n1-text-2);
}
small {
  display: block;
  margin-top: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.heading .el-button {
  margin-left: auto;
}
.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(178px, 1fr));
}
.stats div {
  padding: 16px 20px;
  border: 1px solid var(--n1-border);
  border-radius: 9px;
}
.stats div:last-child {
  background: var(--n1-color-primary-bg-light);
}
.stats b {
  display: block;
  font-size: 25px;
  font-variant-numeric: tabular-nums;
  margin-top: 5px;
}
</style>
