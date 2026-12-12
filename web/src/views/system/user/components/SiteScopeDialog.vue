<!--
  作者: Void
  创建: 2026-12-11

  描述: 用户站点范围分配弹窗：查看与维护用户授权站点 UUID 列表及默认工作站点（预留 Stage 1 站群列表加载能力）
-->
<template>
  <el-dialog
    v-model="visible"
    :title="`分配站点范围 - ${user?.nickname ?? ''}`"
    width="620px"
    :close-on-click-modal="false"
    @closed="resetState"
  >
    <div v-loading="loading" class="site-scope-body">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="当用户角色数据范围为「按授权站点」时生效；未分配站点将按最小权限原则拒绝访问（fail-closed）。"
      />

      <div class="site-add-row">
        <el-select
          v-if="siteOptions.length > 0"
          v-model="selectedSiteId"
          placeholder="选择需要授权的站点"
          filterable
          clearable
          class="site-add-input"
        >
          <el-option
            v-for="site in availableSiteOptions"
            :key="site.id"
            :label="site.domain ? `${site.name} (${site.domain})` : site.name"
            :value="site.id"
          />
        </el-select>
        <el-input
          v-else
          v-model="newSiteId"
          placeholder="输入站点 UUID（如 00000000-0000-4000-8000-000000000201）"
          clearable
          class="site-add-input"
          @keyup.enter="handleAddSite"
        />
        <el-button type="primary" @click="handleAddSite">
          添加站点
        </el-button>
      </div>

      <el-table :data="siteItems" border size="small" max-height="260">
        <el-table-column label="站点 ID (UUID)" min-width="260">
          <template #default="{ row }">
            <code class="site-id-code">{{ row.siteId }}</code>
          </template>
        </el-table-column>
        <el-table-column v-if="siteOptions.length > 0" label="站点名称" min-width="130">
          <template #default="{ row }">
            {{ resolveSiteName(row.siteId) }}
          </template>
        </el-table-column>
        <el-table-column label="默认工作站点" width="120" align="center">
          <template #default="{ row }">
            <el-radio
              :model-value="defaultSiteId"
              :value="row.siteId"
              @change="setDefaultSite(row.siteId)"
            >
              默认
            </el-radio>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80" align="center">
          <template #default="{ row }">
            <el-button link type="danger" @click="removeSite(row.siteId)">
              移除
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty description="暂未授权任何站点" :image-size="48" />
        </template>
      </el-table>

      <div class="default-meta-row">
        <span class="default-meta-text">
          当前默认站点：<code class="site-id-code">{{ defaultSiteId ?? '未设置' }}</code>
        </span>
        <el-button
          v-if="defaultSiteId"
          link
          type="info"
          @click="defaultSiteId = null"
        >
          清除默认
        </el-button>
      </div>

      <el-input
        v-model="remark"
        placeholder="授权备注或交接说明（可选，最多 200 字）"
        maxlength="200"
        clearable
      />
    </div>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确定
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'

import type { UserSiteScopeItem, UserSiteScopesVO, UserVO } from '@/api/system/user'
import { assignUserSiteScopesApi, getUserSiteScopesApi } from '@/api/system/user'

/** Stage 1 站群模块站点选项结构（预留接口对接） */
export interface SiteOption {
  id: string
  name: string
  domain?: string
}

const props = defineProps<{
  /** 可选站点列表加载器：Stage 1 站群接口就绪后传入即可切换为下拉选择 */
  loadSiteOptions?: () => Promise<SiteOption[]>
}>()

const emit = defineEmits<{ saved: [] }>()

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const visible = ref(false)
const loading = ref(false)
const submitting = ref(false)

const user = ref<UserVO | null>(null)
const siteOptions = ref<SiteOption[]>([])
const siteItems = ref<Array<{ siteId: string }>>([])
const defaultSiteId = ref<string | null>(null)
const newSiteId = ref('')
const selectedSiteId = ref('')
const remark = ref('')

const assignedIdSet = computed(() => new Set(siteItems.value.map(item => item.siteId)))

const availableSiteOptions = computed(() =>
  siteOptions.value.filter(site => !assignedIdSet.value.has(site.id)),
)

const siteNameMap = computed(() => new Map(siteOptions.value.map(site => [site.id, site.name])))

function resolveSiteName(siteId: string): string {
  return siteNameMap.value.get(siteId) ?? '-'
}

/** 归一化服务端返回值（兼容 siteIds+defaultSiteId 或 scopes 明细数组） */
function applyLoadedScopes(payload: UserSiteScopesVO | UserSiteScopeItem[]): void {
  if (Array.isArray(payload)) {
    siteItems.value = payload.map(item => ({ siteId: item.siteId }))
    defaultSiteId.value = payload.find(item => item.isDefault)?.siteId ?? null
    return
  }
  const ids = payload.siteIds ?? payload.scopes?.map(item => item.siteId) ?? []
  siteItems.value = ids.map(siteId => ({ siteId }))
  defaultSiteId.value = payload.defaultSiteId
    ?? payload.scopes?.find(item => item.isDefault)?.siteId
    ?? null
  remark.value = payload.remark ?? ''
}

/** 打开弹窗：回显当前用户的站点范围，并按需拉取站群列表 */
async function open(target: UserVO): Promise<void> {
  user.value = target
  visible.value = true
  loading.value = true
  resetEditableFields()
  try {
    const [scopesRes, loadedSites] = await Promise.all([
      getUserSiteScopesApi(target.id),
      props.loadSiteOptions ? props.loadSiteOptions().catch(() => [] as SiteOption[]) : Promise.resolve([] as SiteOption[]),
    ])
    siteOptions.value = loadedSites
    applyLoadedScopes(scopesRes)
  }
  finally {
    loading.value = false
  }
}

function resetEditableFields(): void {
  siteItems.value = []
  defaultSiteId.value = null
  newSiteId.value = ''
  selectedSiteId.value = ''
  remark.value = ''
}

function resetState(): void {
  user.value = null
  siteOptions.value = []
  resetEditableFields()
}

function handleAddSite(): void {
  const candidate = (siteOptions.value.length > 0 ? selectedSiteId.value : newSiteId.value).trim()
  if (!candidate) {
    ElMessage.warning('请输入或选择站点 ID')
    return
  }
  if (!UUID_PATTERN.test(candidate)) {
    ElMessage.warning('站点 ID 须为合法 UUID 格式')
    return
  }
  const normalized = candidate.toLowerCase()
  if (siteItems.value.some(item => item.siteId.toLowerCase() === normalized)) {
    ElMessage.warning('该站点已在授权列表中')
    return
  }
  siteItems.value.push({ siteId: candidate })
  newSiteId.value = ''
  selectedSiteId.value = ''
}

function setDefaultSite(siteId: string): void {
  defaultSiteId.value = siteId
}

function removeSite(siteId: string): void {
  siteItems.value = siteItems.value.filter(item => item.siteId !== siteId)
  if (defaultSiteId.value === siteId) {
    defaultSiteId.value = null
  }
}

async function handleSubmit(): Promise<void> {
  if (!user.value) {
    return
  }
  submitting.value = true
  try {
    const siteIds = siteItems.value.map(item => item.siteId)
    const validDefault = defaultSiteId.value && siteIds.includes(defaultSiteId.value)
      ? defaultSiteId.value
      : null
    await assignUserSiteScopesApi(user.value.id, {
      siteIds,
      defaultSiteId: validDefault,
      remark: remark.value.trim() || undefined,
    })
    ElMessage.success('分配站点范围成功')
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.site-scope-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.site-add-row {
  display: flex;
  gap: 8px;
}

.site-add-input {
  flex: 1;
}

.site-id-code {
  font-family: monospace;
  font-size: 12px;
  color: var(--n1-text-1);
}

.default-meta-row {
  align-items: center;
  display: flex;
  justify-content: space-between;
}

.default-meta-text {
  color: var(--n1-text-2);
  font-size: 12px;
}
</style>
