<!--
  作者: Void
  创建: 2026-12-11

  描述: 交易履约（Order）销售订单逐项关单条件检查与结案关单弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    :title="checkResult ? `关单前置检查：${checkResult.orderNo}` : '关单前置检查'"
    width="620px"
    destroy-on-close
  >
    <div v-loading="loading" class="check-wrap">
      <el-alert
        v-if="checkResult && !canClose"
        type="warning"
        :closable="false"
        show-icon
        title="尚有未满足的关单条件，请逐项处理后再执行结案关单。"
      />
      <el-alert
        v-else-if="checkResult && canClose"
        type="success"
        :closable="false"
        show-icon
        title="四大前置条件已全部通过，可以执行结案关单。"
      />

      <div v-if="checkResult" class="check-list">
        <div
          v-for="item in checkResult.checks"
          :key="item.key"
          class="check-item"
        >
          <div class="check-item-head">
            <span class="check-title">{{ item.title }}</span>
            <el-tag :type="item.passed ? 'success' : 'danger'" size="small">
              {{ item.passed ? '已满足' : '未通过' }}
            </el-tag>
          </div>
          <div class="check-detail">
            {{ item.detail }}
          </div>
          <div v-if="!item.passed && item.blockingReason" class="check-blocking">
            阻塞原因：{{ item.blockingReason }}
          </div>
        </div>
      </div>

      <el-form v-if="checkResult && canClose" label-width="84px" style="margin-top: 8px">
        <el-form-item label="结案备注">
          <el-input
            v-model="remark"
            type="textarea"
            :rows="2"
            placeholder="可选填结案归档说明"
          />
        </el-form-item>
      </el-form>
    </div>

    <template #footer>
      <el-button @click="visible = false">
        关闭
      </el-button>
      <el-button
        v-hasPermi="'order:order:close'"
        type="primary"
        :disabled="!canClose"
        :loading="closing"
        @click="handleCloseOrder"
      >
        确认结案关单
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'

import type { OrderCloseCheckResultVO } from '@/api/order/sales-order'
import {
  canCloseOrderFromCheck,
  closeSalesOrderApi,
  getOrderCloseCheckApi,
} from '@/api/order/sales-order'

const emit = defineEmits<{
  closed: []
}>()

const visible = ref(false)
const loading = ref(false)
const closing = ref(false)
const currentOrderId = ref<string | null>(null)
const checkResult = ref<OrderCloseCheckResultVO | null>(null)
const remark = ref('')

const canClose = computed(() => canCloseOrderFromCheck(checkResult.value))

async function open(orderId: string): Promise<void> {
  currentOrderId.value = orderId
  remark.value = ''
  checkResult.value = null
  visible.value = true
  loading.value = true
  try {
    checkResult.value = await getOrderCloseCheckApi(orderId)
  }
  finally {
    loading.value = false
  }
}

async function handleCloseOrder(): Promise<void> {
  if (!currentOrderId.value || !canClose.value) {
    return
  }
  closing.value = true
  try {
    await closeSalesOrderApi(currentOrderId.value, {
      remark: remark.value.trim() || undefined,
    })
    ElMessage.success('订单已成功结案关单')
    visible.value = false
    emit('closed')
  }
  finally {
    closing.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.check-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.check-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.check-item {
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.check-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.check-title {
  font-weight: 600;
  color: var(--n1-text-1);
}

.check-detail {
  font-size: 13px;
  color: var(--n1-text-2);
}

.check-blocking {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-color-danger);
}
</style>
