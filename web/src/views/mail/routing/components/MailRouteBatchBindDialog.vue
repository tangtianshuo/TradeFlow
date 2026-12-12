<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）批量绑定物理邮箱与站点别名路由弹窗（含冲突检测）
-->
<template>
  <el-dialog
    v-model="visible"
    title="批量绑定站点收件路由"
    width="760px"
    destroy-on-close
  >
    <div class="batch-toolbar">
      <span class="batch-tip">
        支持一箱一主站或一箱多站别名绑定，提交时自动校验收件地址全局唯一性与站点冲突。
      </span>
      <el-button size="small" type="primary" plain @click="addRow">
        + 添加绑定行
      </el-button>
    </div>

    <div class="batch-rows">
      <div v-for="(row, idx) in items" :key="idx" class="batch-row">
        <el-select v-model="row.mailboxId" placeholder="物理邮箱" style="width: 170px">
          <el-option
            v-for="mb in mailboxes"
            :key="mb.id"
            :label="mb.emailAddress"
            :value="mb.id"
          />
        </el-select>
        <el-select v-model="row.siteId" placeholder="归属站点" style="width: 150px">
          <el-option
            v-for="site in sites"
            :key="site.id"
            :label="site.name"
            :value="site.id"
          />
        </el-select>
        <el-input
          v-model="row.recipientAddress"
          placeholder="可信收件地址或别名"
          style="flex: 1"
        />
        <el-select v-model="row.routeType" style="width: 120px">
          <el-option
            v-for="opt in MAIL_ROUTE_TYPE_OPTIONS"
            :key="opt.value"
            :label="opt.label"
            :value="opt.value"
          />
        </el-select>
        <el-button link type="danger" :disabled="items.length <= 1" @click="removeRow(idx)">
          移除
        </el-button>
      </div>
    </div>

    <el-alert
      v-if="conflicts.length > 0"
      type="error"
      :closable="false"
      show-icon
      title="检测到收件地址绑定冲突"
      class="conflict-alert"
    >
      <template #default>
        <div v-for="c in conflicts" :key="c.recipientAddress">
          {{ c.recipientAddress }}：与站点「{{ c.conflictSiteName }}」冲突（{{ c.reason }}）
        </div>
      </template>
    </el-alert>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        执行批量绑定
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type {
  MailMailboxVO,
  MailRouteBatchBindItem,
  MailRouteBatchBindResult,
} from '@/api/mail/mailbox'
import {
  MAIL_ROUTE_TYPE,
  MAIL_ROUTE_TYPE_OPTIONS,
  batchBindMailRoutesApi,
} from '@/api/mail/mailbox'

defineOptions({ name: 'MailRouteBatchBindDialog' })

const props = defineProps<{
  mailboxes: MailMailboxVO[]
  sites: CmsSiteVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const items = ref<MailRouteBatchBindItem[]>([])
const conflicts = ref<MailRouteBatchBindResult['conflicts']>([])

function createBlankRow(): MailRouteBatchBindItem {
  return {
    mailboxId: props.mailboxes[0]?.id ?? '',
    siteId: props.sites[0]?.id ?? '',
    recipientAddress: '',
    routeType: MAIL_ROUTE_TYPE.DEDICATED,
    isEnabled: true,
  }
}

function open(): void {
  conflicts.value = []
  items.value = [createBlankRow()]
  visible.value = true
}

function addRow(): void {
  items.value.push(createBlankRow())
}

function removeRow(index: number): void {
  items.value.splice(index, 1)
}

async function handleSubmit(): Promise<void> {
  const validItems = items.value.filter(
    item => item.mailboxId && item.siteId && item.recipientAddress.trim(),
  )
  if (validItems.length === 0) {
    ElMessage.warning('请至少填写一条完整的绑定规则')
    return
  }
  submitting.value = true
  try {
    const result = await batchBindMailRoutesApi(
      validItems.map(item => ({
        ...item,
        recipientAddress: item.recipientAddress.trim().toLowerCase(),
      })),
    )
    conflicts.value = result.conflicts ?? []
    if (conflicts.value.length === 0) {
      ElMessage.success(`已成功绑定 ${result.boundCount} 条站点路由`)
      visible.value = false
      emit('saved')
    }
    else {
      ElMessage.warning(`已绑定 ${result.boundCount} 条，存在 ${conflicts.value.length} 条冲突`)
      emit('saved')
    }
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.batch-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  gap: 12px;
}

.batch-tip {
  font-size: 13px;
  color: var(--n1-text-2);
}

.batch-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.batch-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.conflict-alert {
  margin-top: 12px;
}
</style>
