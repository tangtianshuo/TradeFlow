<!--
  作者: Void
  创建: 2026-12-17

  描述: 展示来源证据、进口行为与企业复核记录
-->
<template>
  <el-drawer :model-value="true" size="min(580px,100vw)" title="企业研判" :before-close="close">
    <h2>{{ detail.company.name }}</h2>
    <p class="muted">
      {{ detail.company.market }} · {{ reviews[detail.company.status] }} · 尚未核实联系许可
    </p>
    <template v-if="canReview">
      <el-radio-group v-model="status">
        <el-radio-button v-for="(label, key) in reviews" :key="key" :value="key">
          {{ label }}
        </el-radio-button>
      </el-radio-group>
      <el-input
        v-model="note"
        type="textarea"
        :rows="2"
        maxlength="500"
        show-word-limit
        placeholder="记录品类匹配、企业角色或排除原因"
      />
    </template>
    <p v-else>
      {{ note }}
    </p>
    <BuyerContacts :company="detail.company" :disabled="status === 'ignored'" @joined="emit('joined')" />
    <h3>来源证据 · 最近 {{ detail.evidence.length }} 条</h3>
    <article v-for="e in detail.evidence" :key="e.id">
      <div class="heading">
        <strong>{{ sources[e.source] }}</strong><el-tag size="small">
          {{ roles[e.signal.role] }}
        </el-tag>
      </div>
      <p class="muted">
        {{ e.product || '市场研究' }} · {{ e.term }} · {{ new Date(e.time).toLocaleDateString() }} 采集
      </p>
      <template v-if="e.source === 'importyeti'">
        <div class="metrics">
          <span>匹配提单<b>{{ e.signal.matched ?? '—' }}</b></span>
          <span>全部提单<b>{{ e.signal.shipments ?? '—' }}</b></span>
          <span>品类占比<b>{{ e.signal.share == null ? '—' : e.signal.share + '%' }}</b></span>
          <span>供应商<b>{{ e.signal.supplierCount ?? '—' }}</b></span>
        </div>
        <p v-if="(e.signal.matched ?? 0) > 1">
          多票匹配 · 请核对是否跨批次重复采购，票数不等于订单数。
        </p>
        <p v-if="e.signal.supplierCount === 1">
          记录中仅有一家供应商，可核实是否有备选供应商准入机制。
        </p>
        <p v-if="e.signal.suppliers?.length">
          供应商样本 · {{ e.signal.suppliers.join('、') }}
        </p>
        <p>{{ e.signal.summary }}</p>
        <small>历史匹配记录。请核对货描和企业角色，排除货代及代收机构。</small>
      </template>
      <template v-else-if="e.source === 'ted'">
        <p>{{ e.signal.summary }}</p>
        <p>{{ e.signal.main ? '主分类匹配' : '附加分类匹配' }} · {{ e.signal.published }} 发布</p>
        <p v-if="e.signal.deadline">
          公告所列截止日 {{ e.signal.deadline }}，请核对最新更正及标段。
        </p>
        <small>采购程序 {{ e.signal.procedure || '未提供' }}</small>
      </template>
      <template v-else>
        <strong>{{ e.signal.reference }}</strong>
        <p>{{ e.signal.summary }}</p>
        <small>请核对官网、实际市场和主营品类。</small>
      </template>
      <a
        :href="e.signal.link"
        target="_blank"
        rel="noopener noreferrer"
      >{{
        e.source === 'ted'
          ? '查看公告 ' + e.signal.reference
          : e.source === 'importyeti'
            ? '查看进口商档案'
            : '查看来源网页'
      }}
        ↗</a>
    </article>
    <template #footer>
      <el-button @click="close">
        关闭
      </el-button>
      <el-button v-if="canReview" type="primary" :loading="busy" @click="save">
        保存审核
      </el-button>
    </template>
  </el-drawer>
</template>
<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { ref } from 'vue'

import { prospects, sources, reviews, roles, type Detail } from '@/api/growth/prospect'
import { useAuthStore } from '@/stores/auth'

import BuyerContacts from './BuyerContacts.vue'

const props = defineProps<{ detail: Detail }>()
const emit = defineEmits<{ close: []; saved: []; joined: [] }>()
const canReview = useAuthStore().hasPermission('growth:prospect:review')
const status = ref(props.detail.company.status)
const note = ref(props.detail.company.note)
const busy = ref(false)
function close() {
  if (!busy.value) emit('close')
}
async function save() {
  busy.value = true
  try {
    await prospects.review(props.detail.company.id, status.value, note.value)
    ElMessage.success('已保存审核结论')
    emit('saved')
  } catch {
    /* 请求层已提示 */
  } finally {
    busy.value = false
  }
}
</script>
<style scoped>
h2 {
  margin: 0;
  overflow-wrap: anywhere;
}
h3 {
  margin-top: 26px;
}
article {
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
  padding: 16px;
  margin-top: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.heading,
.metrics {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.metrics {
  background: var(--n1-canvas);
  padding: 12px;
  border-radius: var(--n1-radius-small);
  font-size: 12px;
  flex-wrap: wrap;
}
b {
  display: block;
  font-size: 18px;
}
.muted,
small {
  color: var(--n1-text-2);
  font-size: 13px;
}
a {
  display: block;
  margin-top: 12px;
  color: var(--n1-color-primary);
  text-decoration: none;
}
.el-textarea {
  margin-top: 14px;
}
</style>
