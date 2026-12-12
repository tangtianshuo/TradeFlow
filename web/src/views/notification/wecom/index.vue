<!--
  作者: Void
  创建: 2026-12-11

  描述: 消息通知（Notification）企业微信自建应用配置、员工 UserID 映射、测试发送与最近失败诊断日志页
-->
<template>
  <div class="page-container">
    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="自建应用配置与测试" name="config">
          <div v-if="configData" class="config-status-bar">
            <span>渠道健康状态：</span>
            <el-tag :type="getWecomHealthMeta(configData.healthStatus).tagType" size="small">
              {{ getWecomHealthMeta(configData.healthStatus).label }}
            </el-tag>
            <span v-if="configData.lastError" class="error-hint">
              最近报错：{{ configData.lastError }}
            </span>
          </div>
        </el-tab-pane>

        <el-tab-pane label="员工 UserID 映射" name="userMap">
          <el-form class="search-bar" inline :model="userMapQuery" @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="userMapQuery.keyword"
                placeholder="用户名 / 昵称 / UserID"
                clearable
                @keyup.enter="handleUserMapQuery"
              />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleUserMapQuery">
                查询
              </el-button>
              <el-button @click="handleUserMapReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="外部推送诊断日志" name="logs">
          <el-form class="search-bar" inline :model="logQuery" @submit.prevent>
            <el-form-item label="投递状态">
              <el-select
                v-model="logQuery.status"
                placeholder="全部状态"
                clearable
                style="width: 150px"
                @change="handleLogQuery"
              >
                <el-option
                  v-for="item in DELIVERY_LOG_STATUS_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="事件类型">
              <el-select
                v-model="logQuery.eventType"
                placeholder="全部事件"
                clearable
                style="width: 170px"
                @change="handleLogQuery"
              >
                <el-option
                  v-for="item in NOTIFICATION_EVENT_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleLogQuery">
                查询
              </el-button>
              <el-button @click="handleLogReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'config'" class="table-card">
      <div class="config-layout">
        <div class="config-panel">
          <h3 class="section-title">
            企业微信自建应用配置
          </h3>
          <el-form
            ref="configFormRef"
            :model="configForm"
            :rules="configRules"
            label-width="140px"
          >
            <el-form-item label="渠道名称" prop="name">
              <el-input v-model="configForm.name" placeholder="例如：TradeFlow 销售提醒应用" />
            </el-form-item>
            <el-form-item label="CorpID" prop="corpId">
              <el-input v-model="configForm.corpId" placeholder="企业微信 CorpID" />
            </el-form-item>
            <el-form-item label="AgentId" prop="agentId">
              <el-input v-model="configForm.agentId" placeholder="自建应用 AgentId" />
            </el-form-item>
            <el-form-item label="应用 Secret">
              <el-input
                v-model="configForm.secret"
                type="password"
                show-password
                :placeholder="configData?.hasSecret ? `已配置 (${configData.secretMasked || '******'})，留空不修改` : '请输入应用 Secret（加密存储不回显）'"
              />
            </el-form-item>
            <el-form-item label="后台深链基地址" prop="adminBaseUrl">
              <el-input
                v-model="configForm.adminBaseUrl"
                placeholder="例如：https://admin.example.com"
              />
            </el-form-item>
            <el-form-item label="应用可见范围说明">
              <el-input
                v-model="configForm.visibleScopeNote"
                placeholder="例如：外贸销售部、跟单组"
              />
            </el-form-item>
            <el-form-item label="启用推送">
              <el-switch v-model="configForm.isEnabled" />
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'notification:channel:manage'"
                type="primary"
                :loading="savingConfig"
                @click="handleSaveConfig"
              >
                保存企微配置
              </el-button>
            </el-form-item>
          </el-form>
        </div>

        <div class="config-panel">
          <h3 class="section-title">
            发送测试卡片与 IP 白名单诊断
          </h3>
          <el-alert
            type="info"
            :closable="false"
            show-icon
            title="安全脱敏约定"
            description="企微推送仅包含受理编号、事项与后台鉴权深链，绝不外发客户邮箱、电话或报价明细。若测试报 IP 白名单或可见范围错误，将记录在诊断日志。"
            class="section-alert"
          />
          <el-form label-width="110px">
            <el-form-item label="测试接收人">
              <el-select
                v-model="testForm.userId"
                placeholder="请选择已映射企微 UserID 的员工"
                filterable
                style="width: 100%"
              >
                <el-option
                  v-for="item in mappedUserOptions"
                  :key="item.userId"
                  :label="`${item.nickname} (${item.wecomUserId})`"
                  :value="item.userId"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="测试附言">
              <el-input
                v-model="testForm.message"
                placeholder="可选，默认发送连通性验证测试卡片"
              />
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'notification:channel:manage'"
                type="success"
                :loading="testingSend"
                @click="handleTestSend"
              >
                发送测试消息
              </el-button>
            </el-form-item>
          </el-form>

          <el-alert
            v-if="lastTestResult"
            :type="lastTestResult.success ? 'success' : 'error'"
            :closable="false"
            show-icon
            :title="lastTestResult.success ? '测试发送成功' : `测试发送失败 (errcode=${lastTestResult.errcode})`"
            :description="lastTestResult.troubleshootingHint || lastTestResult.errmsg"
          />
        </div>
      </div>
    </el-card>

    <el-card v-else-if="activeTab === 'userMap'" class="table-card">
      <N1Table
        persist-key="NotificationWecom:userMaps"
        :columns="userMapColumns"
        :data="userMapList"
        :loading="userMapLoading"
      >
        <template #verifyStatus="{ row }">
          <el-tag :type="getWecomVerifyStatusMeta(row.verifyStatus).tagType" size="small">
            {{ getWecomVerifyStatusMeta(row.verifyStatus).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'notification:channel:manage'"
            link
            type="primary"
            @click="openUserMapDialog(row)"
          >
            维护 UserID
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="userMapTotal"
        :current-page="userMapQuery.pageNo"
        :page-size="userMapQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleUserMapPageChange"
        @size-change="handleUserMapSizeChange"
      />
    </el-card>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="NotificationWecom:logs"
        :columns="logColumns"
        :data="logList"
        :loading="logLoading"
      >
        <template #eventType="{ row }">
          <el-tag :type="getNotificationEventMeta(row.eventType).tagType" size="small">
            {{ getNotificationEventMeta(row.eventType).label }}
          </el-tag>
        </template>
        <template #status="{ row }">
          <el-tag :type="getDeliveryLogStatusMeta(row.status).tagType" size="small">
            {{ getDeliveryLogStatusMeta(row.status).label }}
          </el-tag>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="logTotal"
        :current-page="logQuery.pageNo"
        :page-size="logQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleLogPageChange"
        @size-change="handleLogSizeChange"
      />
    </el-card>

    <WecomUserMapDialog ref="userMapDialogRef" @saved="handleUserMapSaved" />
  </div>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'

import { NOTIFICATION_EVENT_OPTIONS, getNotificationEventMeta } from '@/api/notification/inapp'
import type {
  DeliveryLogStatus,
  NotificationDeliveryLogVO,
  WecomConfigVO,
  WecomTestSendResult,
  WecomUserMapVO,
} from '@/api/notification/wecom'
import {
  DELIVERY_LOG_STATUS_OPTIONS,
  getDeliveryLogStatusMeta,
  getDeliveryLogsApi,
  getWecomConfigApi,
  getWecomHealthMeta,
  getWecomUserMapsApi,
  getWecomVerifyStatusMeta,
  isValidAdminBaseUrl,
  saveWecomConfigApi,
  testWecomSendApi,
} from '@/api/notification/wecom'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import WecomUserMapDialog from '@/views/notification/wecom/components/WecomUserMapDialog.vue'

defineOptions({ name: 'NotificationWecom' })

const activeTab = ref<'config' | 'userMap' | 'logs'>('config')

const configFormRef = ref<FormInstance>()
const configData = ref<WecomConfigVO | null>(null)
const savingConfig = ref(false)
const testingSend = ref(false)
const lastTestResult = ref<WecomTestSendResult | null>(null)

const configForm = reactive({
  name: '',
  corpId: '',
  agentId: '',
  secret: '',
  adminBaseUrl: '',
  visibleScopeNote: '',
  isEnabled: true,
})

const configRules: FormRules = {
  name: [{ required: true, message: '请输入渠道名称', trigger: 'blur' }],
  corpId: [{ required: true, message: '请输入 CorpID', trigger: 'blur' }],
  agentId: [{ required: true, message: '请输入 AgentId', trigger: 'blur' }],
  adminBaseUrl: [
    {
      required: true,
      validator: (_rule, val: string, cb) => {
        if (!isValidAdminBaseUrl(val ?? '')) {
          cb(new Error('请输入合法的 http/https 后台域名'))
          return
        }
        cb()
      },
      trigger: 'blur',
    },
  ],
}

const testForm = reactive({
  userId: '',
  message: '',
})

const userMapColumns: N1TableColumn[] = [
  { field: 'username', title: '系统账号', minWidth: 130 },
  { field: 'nickname', title: '员工姓名', minWidth: 130 },
  { field: 'wecomUserId', title: '企业微信 UserID', minWidth: 160 },
  { field: 'verifyStatus', title: '验证状态', width: 150, slot: 'verifyStatus' },
  { field: 'lastVerifiedAt', title: '最近验证时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 130, fixed: 'right', slot: 'action' },
]

const logColumns: N1TableColumn[] = [
  { field: 'eventType', title: '事件类型', width: 145, slot: 'eventType' },
  { field: 'recipientName', title: '接收人', minWidth: 120 },
  { field: 'wecomUserId', title: '企微 UserID', minWidth: 130 },
  { field: 'status', title: '推送状态', width: 120, slot: 'status' },
  { field: 'errorCode', title: '企微错误码', width: 110 },
  { field: 'errorMessage', title: '诊断与跳过原因', minWidth: 240 },
  { field: 'sentAt', title: '送达时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'createTime', title: '入队时间', minWidth: 165, formatter: dateTimeFormatter },
]

const userMapLoading = ref(false)
const userMapList = ref<WecomUserMapVO[]>([])
const userMapTotal = ref(0)
const userMapQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
})
const userMapDialogRef = ref<InstanceType<typeof WecomUserMapDialog>>()

const logLoading = ref(false)
const logList = ref<NotificationDeliveryLogVO[]>([])
const logTotal = ref(0)
const logQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  status: undefined as DeliveryLogStatus | undefined,
  eventType: undefined as string | undefined,
})

const mappedUserOptions = computed(() =>
  userMapList.value.filter(item => Boolean(item.wecomUserId)),
)

onMounted(() => {
  loadConfig()
  loadUserMaps()
})

async function loadConfig(): Promise<void> {
  try {
    const data = await getWecomConfigApi()
    configData.value = data
    configForm.name = data.name ?? ''
    configForm.corpId = data.corpId ?? ''
    configForm.agentId = data.agentId ?? ''
    configForm.secret = ''
    configForm.adminBaseUrl = data.adminBaseUrl ?? ''
    configForm.visibleScopeNote = data.visibleScopeNote ?? ''
    configForm.isEnabled = data.isEnabled ?? true
  }
  catch {
    configData.value = null
  }
}

async function handleSaveConfig(): Promise<void> {
  const valid = await configFormRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  savingConfig.value = true
  try {
    const saved = await saveWecomConfigApi({
      name: configForm.name.trim(),
      corpId: configForm.corpId.trim(),
      agentId: configForm.agentId.trim(),
      secret: configForm.secret.trim() || undefined,
      adminBaseUrl: configForm.adminBaseUrl.trim(),
      visibleScopeNote: configForm.visibleScopeNote.trim() || undefined,
      isEnabled: configForm.isEnabled,
    })
    configData.value = saved
    configForm.secret = ''
    ElMessage.success('企业微信渠道配置已保存')
  }
  finally {
    savingConfig.value = false
  }
}

async function handleTestSend(): Promise<void> {
  if (!testForm.userId) {
    ElMessage.warning('请先选择测试接收人')
    return
  }
  testingSend.value = true
  try {
    lastTestResult.value = await testWecomSendApi({
      userId: testForm.userId,
      message: testForm.message.trim() || undefined,
    })
    await loadConfig()
  }
  finally {
    testingSend.value = false
  }
}

async function loadUserMaps(): Promise<void> {
  userMapLoading.value = true
  try {
    const page = await getWecomUserMapsApi({
      pageNo: userMapQuery.pageNo,
      pageSize: userMapQuery.pageSize,
      keyword: userMapQuery.keyword.trim() || undefined,
    })
    userMapList.value = page.list
    userMapTotal.value = page.total
  }
  finally {
    userMapLoading.value = false
  }
}

async function loadLogs(): Promise<void> {
  logLoading.value = true
  try {
    const page = await getDeliveryLogsApi({
      pageNo: logQuery.pageNo,
      pageSize: logQuery.pageSize,
      status: logQuery.status,
      eventType: logQuery.eventType || undefined,
    })
    logList.value = page.list
    logTotal.value = page.total
  }
  finally {
    logLoading.value = false
  }
}

function handleTabChange(name: string | number): void {
  if (name === 'userMap') {
    loadUserMaps()
  }
  else if (name === 'logs') {
    loadLogs()
  }
}

function handleUserMapQuery(): void {
  userMapQuery.pageNo = 1
  loadUserMaps()
}

function handleUserMapReset(): void {
  userMapQuery.keyword = ''
  handleUserMapQuery()
}

function handleUserMapPageChange(page: number): void {
  userMapQuery.pageNo = page
  loadUserMaps()
}

function handleUserMapSizeChange(size: number): void {
  userMapQuery.pageSize = size
  userMapQuery.pageNo = 1
  loadUserMaps()
}

function openUserMapDialog(row: WecomUserMapVO): void {
  userMapDialogRef.value?.open(row)
}

function handleUserMapSaved(): void {
  loadUserMaps()
}

function handleLogQuery(): void {
  logQuery.pageNo = 1
  loadLogs()
}

function handleLogReset(): void {
  logQuery.status = undefined
  logQuery.eventType = undefined
  handleLogQuery()
}

function handleLogPageChange(page: number): void {
  logQuery.pageNo = page
  loadLogs()
}

function handleLogSizeChange(size: number): void {
  logQuery.pageSize = size
  logQuery.pageNo = 1
  loadLogs()
}
</script>

<style scoped>
.config-status-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--n1-text-2);
}

.error-hint {
  color: var(--el-color-danger);
}

.config-layout {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}

.config-panel {
  padding: 16px;
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
}

.section-title {
  margin: 0 0 14px;
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.section-alert {
  margin-bottom: 14px;
}
</style>
