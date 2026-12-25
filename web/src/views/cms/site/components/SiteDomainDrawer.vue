<!--
  作者: Void
  创建: 2026-12-11

  描述: 站点域名绑定与 DNS/TLS 探测抽屉：管理主域/别名域、触发状态探测并展示最近诊断错误
-->
<template>
  <el-drawer
    v-model="visible"
    :title="`域名与证书探测 — ${siteName}`"
    size="780px"
  >
    <div v-loading="loading" class="domain-drawer-body">
      <el-form inline class="add-domain-form" @submit.prevent>
        <el-form-item label="绑定域名">
          <el-input
            v-model="newHost"
            placeholder="如 www.brand.com（自动转小写去端口）"
            style="width: 260px"
          />
        </el-form-item>
        <el-form-item label="域名角色">
          <el-radio-group v-model="isPrimary">
            <el-radio :value="true">
              主域（每站唯一）
            </el-radio>
            <el-radio :value="false">
              别名域（301 跳转主域）
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'cms:domain:manage'"
            type="primary"
            :loading="adding"
            @click="handleAddDomain"
          >
            绑定域名
          </el-button>
        </el-form-item>
      </el-form>

      <N1Table
        persist-key="CmsSite:domains"
        :columns="columns"
        :data="domains"
        :loading="loading"
      >
        <template #isPrimary="{ row }">
          <el-tag :type="row.isPrimary ? 'primary' : 'info'" size="small">
            {{ row.isPrimary ? '主域' : '别名域' }}
          </el-tag>
        </template>
        <template #dnsStatus="{ row }">
          <el-tag :type="getCmsDnsStatusMeta(row.dnsStatus).tagType" size="small">
            {{ getCmsDnsStatusMeta(row.dnsStatus).label }}
          </el-tag>
        </template>
        <template #tlsStatus="{ row }">
          <el-tag :type="getCmsTlsStatusMeta(row.tlsStatus).tagType" size="small">
            {{ getCmsTlsStatusMeta(row.tlsStatus).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'cms:domain:manage'"
            link
            type="primary"
            @click="handleVerify(row)"
          >
            探测 DNS/TLS
          </el-button>
          <el-button
            v-hasPermi="'cms:domain:manage'"
            link
            type="danger"
            @click="handleDelete(row)"
          >
            解绑
          </el-button>
        </template>
      </N1Table>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { ref } from 'vue'

import type { CmsSiteDomainVO, CmsSiteVO } from '@/api/cms/site'
import {
  addSiteDomainApi,
  deleteSiteDomainApi,
  getCmsDnsStatusMeta,
  getCmsTlsStatusMeta,
  getSiteDetailApi,
  normalizeDomainHost,
  resolveSitePrimaryDomain,
  verifySiteDomainApi,
} from '@/api/cms/site'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

const emit = defineEmits<{ changed: [] }>()

const columns: N1TableColumn[] = [
  { field: 'host', title: '域名 Host', minWidth: 180 },
  { field: 'isPrimary', title: '类型', width: 90, slot: 'isPrimary' },
  { field: 'dnsStatus', title: 'DNS 状态', width: 100, slot: 'dnsStatus' },
  { field: 'tlsStatus', title: 'TLS 证书', width: 100, slot: 'tlsStatus' },
  { field: 'tlsExpiresAt', title: '证书到期', minWidth: 160, formatter: dateTimeFormatter },
  { field: 'lastCheckError', title: '诊断信息', minWidth: 150 },
  { field: 'action', title: '操作', width: 160, fixed: 'right', slot: 'action' },
]

const visible = ref(false)
const loading = ref(false)
const adding = ref(false)
const siteId = ref('')
const siteName = ref('')
const domains = ref<CmsSiteDomainVO[]>([])
const newHost = ref('')
const isPrimary = ref(false)

async function open(site: CmsSiteVO): Promise<void> {
  siteId.value = site.id
  siteName.value = site.name
  newHost.value = ''
  isPrimary.value = !resolveSitePrimaryDomain(site)
  visible.value = true
  await reload()
}

async function reload(): Promise<void> {
  if (!siteId.value) {
    return
  }
  loading.value = true
  try {
    const detail = await getSiteDetailApi(siteId.value)
    const primary = resolveSitePrimaryDomain(detail)
    domains.value = detail.domains?.length ? detail.domains : (primary ? [primary] : [])
    isPrimary.value = !primary
  }
  finally {
    loading.value = false
  }
}

async function handleAddDomain(): Promise<void> {
  const normalized = normalizeDomainHost(newHost.value)
  if (!normalized) {
    ElMessage.warning('请输入合法域名，如 www.brand.com')
    return
  }
  adding.value = true
  try {
    await addSiteDomainApi(siteId.value, {
      host: normalized,
      isPrimary: isPrimary.value,
    })
    ElMessage.success('域名绑定成功')
    newHost.value = ''
    await reload()
    emit('changed')
  }
  finally {
    adding.value = false
  }
}

async function handleVerify(domain: CmsSiteDomainVO): Promise<void> {
  loading.value = true
  try {
    await verifySiteDomainApi(siteId.value, domain.id)
    ElMessage.success(`已完成对 ${domain.host} 的 DNS 与 TLS 探测`)
    await reload()
    emit('changed')
  }
  finally {
    loading.value = false
  }
}

async function handleDelete(domain: CmsSiteDomainVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    `确定解绑域名「${domain.host}」吗？`,
    '解绑确认',
    { type: 'warning' },
  )
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await deleteSiteDomainApi(siteId.value, domain.id)
  ElMessage.success('域名已解绑')
  await reload()
  emit('changed')
}

defineExpose({ open })
</script>

<style scoped>
.domain-drawer-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.add-domain-form {
  padding: 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}
</style>
