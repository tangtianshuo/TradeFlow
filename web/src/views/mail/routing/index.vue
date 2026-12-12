<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）物理邮箱管理、批量绑定站点路由、连接健康与待归站/Client Sent 认领页
-->
<template>
  <div class="page-container">
    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="物理邮箱与健康状态" name="mailbox">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="mailboxKeyword"
                placeholder="邮箱名称 / 地址"
                clearable
                @keyup.enter="loadMailboxes"
              />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="loadMailboxes">
                查询
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'mail:mailbox:manage'"
                type="primary"
                @click="openMailboxDialog()"
              >
                新增物理邮箱
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="站点路由与品牌发信身份" name="route">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item label="所属站点">
              <el-select
                v-model="routeSiteId"
                placeholder="全部站点"
                clearable
                style="width: 180px"
                @change="loadRoutesAndIdentities"
              >
                <el-option
                  v-for="site in sites"
                  :key="site.id"
                  :label="site.name"
                  :value="site.id"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="loadRoutesAndIdentities">
                刷新
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'mail:route:manage'"
                type="primary"
                @click="openBatchBindDialog"
              >
                批量绑定站点路由
              </el-button>
              <el-button
                v-hasPermi="'mail:route:manage'"
                type="success"
                @click="openSenderIdentityDialog"
              >
                新增品牌发信身份
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="待归站与 Sent 认领队列" name="unassigned">
          <el-form class="search-bar" inline :model="unassignedQuery" @submit.prevent>
            <el-form-item label="队列状态">
              <el-select
                v-model="unassignedQuery.status"
                placeholder="全部"
                clearable
                style="width: 140px"
                @change="handleUnassignedQuery"
              >
                <el-option label="待认领" :value="0" />
                <el-option label="已归站归档" :value="1" />
                <el-option label="已忽略" :value="2" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleUnassignedQuery">
                查询
              </el-button>
              <el-button @click="handleUnassignedReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'mailbox'" class="table-card">
      <N1Table
        persist-key="MailRouting:mailboxes"
        :columns="mailboxColumns"
        :data="mailboxes"
        :loading="mailboxLoading"
      >
        <template #healthStatus="{ row }">
          <el-tag :type="getMailboxHealthMeta(row.healthStatus).tagType" size="small">
            {{ getMailboxHealthMeta(row.healthStatus).label }}
          </el-tag>
        </template>
        <template #isEnabled="{ row }">
          <el-tag :type="row.isEnabled ? 'success' : 'info'" size="small">
            {{ row.isEnabled ? '启用' : '停用' }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'mail:mailbox:manage'"
            link
            type="primary"
            @click="openMailboxDialog(row)"
          >
            编辑
          </el-button>
          <el-button
            v-hasPermi="'mail:mailbox:manage'"
            link
            type="warning"
            @click="handleTestConnection(row)"
          >
            连通性测试
          </el-button>
          <el-button
            v-hasPermi="'mail:mailbox:manage'"
            link
            type="success"
            :disabled="!row.isEnabled"
            @click="handleSyncNow(row)"
          >
            立即同步
          </el-button>
        </template>
      </N1Table>
    </el-card>

    <template v-else-if="activeTab === 'route'">
      <el-card class="table-card">
        <h4 class="sub-title">
          站点收件路由映射（一箱多站别名）
        </h4>
        <N1Table
          persist-key="MailRouting:routes"
          :columns="routeColumns"
          :data="routes"
          :loading="routeLoading"
        >
          <template #routeType="{ row }">
            {{ getRouteTypeLabel(row.routeType) }}
          </template>
          <template #isEnabled="{ row }">
            <el-tag :type="row.isEnabled ? 'success' : 'info'" size="small">
              {{ row.isEnabled ? '启用' : '停用' }}
            </el-tag>
          </template>
          <template #action="{ row }">
            <el-button
              v-hasPermi="'mail:route:manage'"
              link
              type="danger"
              @click="handleDeleteRoute(row)"
            >
              解绑
            </el-button>
          </template>
        </N1Table>
      </el-card>

      <el-card class="table-card">
        <h4 class="sub-title">
          站点品牌发信身份（From / Reply-To）
        </h4>
        <N1Table
          persist-key="MailRouting:identities"
          :columns="identityColumns"
          :data="senderIdentities"
          :loading="routeLoading"
        >
          <template #isDefault="{ row }">
            <el-tag :type="row.isDefault ? 'success' : 'info'" size="small">
              {{ row.isDefault ? '默认身份' : '备选' }}
            </el-tag>
          </template>
        </N1Table>
      </el-card>
    </template>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="MailRouting:unassigned"
        :columns="unassignedColumns"
        :data="unassignedList"
        :loading="unassignedLoading"
      >
        <template #queueType="{ row }">
          <el-tag :type="row.queueType === 'CLIENT_SENT_CONFIRM' ? 'info' : 'warning'" size="small">
            {{ row.queueType === 'CLIENT_SENT_CONFIRM' ? 'Client Sent 待归档' : '入站歧义待归站' }}
          </el-tag>
        </template>
        <template #status="{ row }">
          <el-tag :type="getUnassignedStatusMeta(row.status).tagType" size="small">
            {{ getUnassignedStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-if="row.status === 0"
            v-hasPermi="'mail:message:triage'"
            link
            type="primary"
            @click="openUnassignedDialog(row)"
          >
            认领归站
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="unassignedTotal"
        :current-page="unassignedQuery.pageNo"
        :page-size="unassignedQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleUnassignedPageChange"
        @size-change="handleUnassignedSizeChange"
      />
    </el-card>

    <MailboxSaveDialog ref="mailboxDialogRef" @saved="loadMailboxes" />
    <MailRouteBatchBindDialog
      ref="batchBindDialogRef"
      :mailboxes="mailboxes"
      :sites="sites"
      @saved="loadRoutesAndIdentities"
    />
    <MailSenderIdentityDialog
      ref="senderIdentityDialogRef"
      :sites="sites"
      :mailboxes="mailboxes"
      @saved="loadRoutesAndIdentities"
    />
    <MailUnassignedResolveDialog
      ref="unassignedDialogRef"
      :sites="sites"
      :users="users"
      @resolved="loadUnassigned"
    />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type {
  MailMailboxVO,
  MailRouteRuleVO,
  MailSenderIdentityVO,
} from '@/api/mail/mailbox'
import {
  deleteMailRouteApi,
  getMailRoutesApi,
  getMailboxesApi,
  getMailboxHealthMeta,
  getRouteTypeLabel,
  getSenderIdentitiesApi,
  syncMailboxNowApi,
  testMailboxConnectionApi,
} from '@/api/mail/mailbox'
import type { MailUnassignedVO } from '@/api/mail/thread'
import {
  getUnassignedMailPageApi,
  getUnassignedStatusMeta,
} from '@/api/mail/thread'
import type { UserVO } from '@/api/system/user'
import { getUserPage } from '@/api/system/user'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import MailboxSaveDialog from '@/views/mail/routing/components/MailboxSaveDialog.vue'
import MailRouteBatchBindDialog from '@/views/mail/routing/components/MailRouteBatchBindDialog.vue'
import MailSenderIdentityDialog from '@/views/mail/routing/components/MailSenderIdentityDialog.vue'
import MailUnassignedResolveDialog from '@/views/mail/routing/components/MailUnassignedResolveDialog.vue'

defineOptions({ name: 'MailRouting' })

const activeTab = ref<'mailbox' | 'route' | 'unassigned'>('mailbox')

const sites = ref<CmsSiteVO[]>([])
const users = ref<UserVO[]>([])

const mailboxColumns: N1TableColumn[] = [
  { field: 'name', title: '邮箱名称', minWidth: 140 },
  { field: 'emailAddress', title: '邮箱地址', minWidth: 180 },
  { field: 'imapHost', title: 'IMAP 主机', minWidth: 160 },
  { field: 'smtpHost', title: 'SMTP 主机', minWidth: 160 },
  { field: 'healthStatus', title: '健康状态', width: 110, slot: 'healthStatus' },
  { field: 'consecutiveErrors', title: '连续失败', width: 90, align: 'right' },
  { field: 'lastSyncedAt', title: '最近同步', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'lastError', title: '诊断异常', minWidth: 180 },
  { field: 'isEnabled', title: '状态', width: 80, slot: 'isEnabled' },
  { field: 'action', title: '操作', width: 220, fixed: 'right', slot: 'action' },
]

const routeColumns: N1TableColumn[] = [
  { field: 'siteName', title: '归属站点', minWidth: 140 },
  { field: 'mailboxEmail', title: '物理邮箱', minWidth: 180 },
  { field: 'recipientAddress', title: '可信收件地址/别名', minWidth: 200 },
  { field: 'routeType', title: '路由类型', width: 110, slot: 'routeType' },
  { field: 'defaultOwnerName', title: '默认责任人', width: 120 },
  { field: 'isEnabled', title: '状态', width: 80, slot: 'isEnabled' },
  { field: 'action', title: '操作', width: 100, fixed: 'right', slot: 'action' },
]

const identityColumns: N1TableColumn[] = [
  { field: 'siteName', title: '站点', minWidth: 140 },
  { field: 'displayName', title: '品牌显示名', minWidth: 150 },
  { field: 'fromEmail', title: 'From 地址', minWidth: 180 },
  { field: 'replyToEmail', title: 'Reply-To 地址', minWidth: 180 },
  { field: 'mailboxEmail', title: '物理发信箱', minWidth: 180 },
  { field: 'isDefault', title: '默认身份', width: 100, slot: 'isDefault' },
]

const unassignedColumns: N1TableColumn[] = [
  { field: 'queueType', title: '待办来源', width: 150, slot: 'queueType' },
  { field: 'mailboxEmail', title: '接收/所属邮箱', minWidth: 170 },
  { field: 'fromAddress', title: '发件人', minWidth: 160 },
  { field: 'subject', title: '邮件主题', minWidth: 220 },
  { field: 'reason', title: '歧义/归档原因', minWidth: 200 },
  { field: 'status', title: '状态', width: 110, slot: 'status' },
  { field: 'createTime', title: '进入队列时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 110, fixed: 'right', slot: 'action' },
]

const mailboxLoading = ref(false)
const mailboxKeyword = ref('')
const mailboxes = ref<MailMailboxVO[]>([])

const routeLoading = ref(false)
const routeSiteId = ref<string | undefined>(undefined)
const routes = ref<MailRouteRuleVO[]>([])
const senderIdentities = ref<MailSenderIdentityVO[]>([])

const unassignedLoading = ref(false)
const unassignedList = ref<MailUnassignedVO[]>([])
const unassignedTotal = ref(0)
const unassignedQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  status: 0 as number | undefined,
})

const mailboxDialogRef = ref<InstanceType<typeof MailboxSaveDialog>>()
const batchBindDialogRef = ref<InstanceType<typeof MailRouteBatchBindDialog>>()
const senderIdentityDialogRef = ref<InstanceType<typeof MailSenderIdentityDialog>>()
const unassignedDialogRef = ref<InstanceType<typeof MailUnassignedResolveDialog>>()

onMounted(() => {
  loadBaseOptions()
  loadMailboxes()
})

async function loadBaseOptions(): Promise<void> {
  const [siteRes, userRes] = await Promise.all([
    getSitePageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    getUserPage({ pageNo: 1, pageSize: 100, status: true }).catch(() => ({ list: [], total: 0 })),
  ])
  sites.value = siteRes.list
  users.value = userRes.list
}

async function loadMailboxes(): Promise<void> {
  mailboxLoading.value = true
  try {
    mailboxes.value = await getMailboxesApi({
      keyword: mailboxKeyword.value.trim() || undefined,
    })
  }
  finally {
    mailboxLoading.value = false
  }
}

async function loadRoutesAndIdentities(): Promise<void> {
  routeLoading.value = true
  try {
    const [routeData, identityData] = await Promise.all([
      getMailRoutesApi({ siteId: routeSiteId.value || undefined }),
      getSenderIdentitiesApi({ siteId: routeSiteId.value || undefined }),
    ])
    routes.value = routeData
    senderIdentities.value = identityData
  }
  finally {
    routeLoading.value = false
  }
}

async function loadUnassigned(): Promise<void> {
  unassignedLoading.value = true
  try {
    const page = await getUnassignedMailPageApi({
      pageNo: unassignedQuery.pageNo,
      pageSize: unassignedQuery.pageSize,
      status: unassignedQuery.status,
    })
    unassignedList.value = page.list
    unassignedTotal.value = page.total
  }
  finally {
    unassignedLoading.value = false
  }
}

function handleTabChange(name: string | number): void {
  if (name === 'route') {
    loadRoutesAndIdentities()
  }
  else if (name === 'unassigned') {
    loadUnassigned()
  }
}

function openMailboxDialog(row?: MailMailboxVO): void {
  mailboxDialogRef.value?.open(row)
}

async function handleTestConnection(row: MailMailboxVO): Promise<void> {
  const result = await testMailboxConnectionApi(row.id)
  if (result.imapOk && result.smtpOk) {
    ElMessage.success(`连通性测试通过：${result.imapMessage}`)
  }
  else {
    ElMessage.error(`连通性异常：IMAP(${result.imapMessage}) / SMTP(${result.smtpMessage})`)
  }
  await loadMailboxes()
}

async function handleSyncNow(row: MailMailboxVO): Promise<void> {
  await syncMailboxNowApi(row.id)
  ElMessage.success(`已触发 ${row.emailAddress} 增量同步`)
  await loadMailboxes()
}

function openBatchBindDialog(): void {
  batchBindDialogRef.value?.open()
}

function openSenderIdentityDialog(): void {
  senderIdentityDialogRef.value?.open()
}

async function handleDeleteRoute(row: MailRouteRuleVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    `确定解绑收件路由「${row.recipientAddress}」吗？`,
    '解绑确认',
    { type: 'warning' },
  )
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await deleteMailRouteApi(row.id)
  ElMessage.success('已解绑站点路由')
  await loadRoutesAndIdentities()
}

function handleUnassignedQuery(): void {
  unassignedQuery.pageNo = 1
  loadUnassigned()
}

function handleUnassignedReset(): void {
  unassignedQuery.status = 0
  handleUnassignedQuery()
}

function handleUnassignedPageChange(page: number): void {
  unassignedQuery.pageNo = page
  loadUnassigned()
}

function handleUnassignedSizeChange(size: number): void {
  unassignedQuery.pageSize = size
  unassignedQuery.pageNo = 1
  loadUnassigned()
}

function openUnassignedDialog(row: MailUnassignedVO): void {
  unassignedDialogRef.value?.open(row)
}
</script>

<style scoped>
.sub-title {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}
</style>
