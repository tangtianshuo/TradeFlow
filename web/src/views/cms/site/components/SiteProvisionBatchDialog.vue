<!--
  作者: Void
  创建: 2026-12-11

  描述: 幂等批量建站与失败续跑弹窗：支持 clientBatchKey 幂等建站及对失败子项修正编码/域名后仅重试失败项
-->
<template>
  <el-dialog
    v-model="visible"
    title="幂等批量建站"
    width="820px"
    :close-on-click-modal="false"
    @closed="resetState"
  >
    <div v-if="!batchResult" class="provision-form-wrap">
      <el-form label-width="110px">
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="幂等批次键">
              <el-input v-model="form.clientBatchKey" placeholder="相同 key 自动幂等返回" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="绑定模板" required>
              <el-select v-model="form.templateId" placeholder="选择站点模板" style="width: 100%">
                <el-option
                  v-for="tpl in templates"
                  :key="tpl.id"
                  :label="`${tpl.name} (v${tpl.templateVersion})`"
                  :value="tpl.id"
                />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="默认产品集合">
              <el-select
                v-model="form.collectionId"
                clearable
                placeholder="可选产品集合"
                style="width: 100%"
              >
                <el-option
                  v-for="col in collections"
                  :key="col.id"
                  :label="col.name"
                  :value="col.id"
                />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="启用语种">
              <el-select
                v-model="form.locales"
                multiple
                style="width: 100%"
              >
                <el-option label="English (en)" value="en" />
                <el-option label="简体中文 (zh-CN)" value="zh-CN" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>

      <div class="sites-header">
        <span>待建站点清单（{{ form.sites.length }} 站）</span>
        <el-button size="small" type="primary" @click="addSiteRow">
          添加站点行
        </el-button>
      </div>

      <div class="sites-rows">
        <div
          v-for="(row, index) in form.sites"
          :key="index"
          class="site-input-row"
        >
          <el-input v-model="row.siteCode" placeholder="站点编码 (如 brand-us)" />
          <el-input v-model="row.siteName" placeholder="站点名称 (如 Brand US)" />
          <el-input v-model="row.primaryHost" placeholder="主域 (如 www.brand-us.com)" />
          <el-button
            link
            type="danger"
            :disabled="form.sites.length <= 1"
            @click="removeSiteRow(index)"
          >
            移除
          </el-button>
        </div>
      </div>
    </div>

    <div v-else class="provision-result-wrap">
      <div class="batch-summary">
        <el-tag :type="getProvisionBatchStatusMeta(batchResult.status).tagType">
          {{ getProvisionBatchStatusMeta(batchResult.status).label }}
        </el-tag>
        <span>批次键：{{ batchResult.clientBatchKey }}</span>
        <span>成功：{{ batchResult.successCount }} / {{ batchResult.totalCount }}</span>
        <span>失败：{{ batchResult.failedCount }}</span>
      </div>

      <N1Table
        persist-key="CmsSite:provisionItems"
        :columns="resultColumns"
        :data="batchResult.items"
      >
        <template #siteCode="{ row }">
          <el-input
            v-if="row.status === CMS_PROVISION_ITEM_STATUS.FAILED"
            v-model="retryEdits[row.id].siteCode"
            size="small"
          />
          <span v-else>{{ row.siteCode }}</span>
        </template>
        <template #primaryHost="{ row }">
          <el-input
            v-if="row.status === CMS_PROVISION_ITEM_STATUS.FAILED"
            v-model="retryEdits[row.id].primaryHost"
            size="small"
          />
          <span v-else>{{ row.primaryHost }}</span>
        </template>
        <template #status="{ row }">
          <el-tag :type="getProvisionItemStatusMeta(row.status).tagType" size="small">
            {{ getProvisionItemStatusMeta(row.status).label }}
          </el-tag>
        </template>
      </N1Table>
    </div>

    <template #footer>
      <template v-if="!batchResult">
        <el-button @click="visible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmitBatch">
          开始批量建站
        </el-button>
      </template>
      <template v-else>
        <el-button @click="visible = false">
          关闭
        </el-button>
        <el-button
          v-if="batchResult.failedCount > 0"
          type="warning"
          :loading="retrying"
          @click="handleRetryFailed"
        >
          修正并仅重试失败项 ({{ batchResult.failedCount }})
        </el-button>
      </template>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsProvisionBatchVO, CmsProvisionSiteInput } from '@/api/cms/site'
import {
  CMS_PROVISION_ITEM_STATUS,
  createProvisionBatchApi,
  generateClientBatchKey,
  getProvisionBatchStatusMeta,
  getProvisionItemStatusMeta,
  normalizeDomainHost,
  retryProvisionBatchFailedApi,
} from '@/api/cms/site'
import type { CmsCollectionVO, CmsTemplateVO } from '@/api/cms/template'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'

defineProps<{
  templates: CmsTemplateVO[]
  collections: CmsCollectionVO[]
}>()

const emit = defineEmits<{ provisioned: [] }>()

const resultColumns: N1TableColumn[] = [
  { field: 'siteCode', title: '站点编码', minWidth: 160, slot: 'siteCode' },
  { field: 'primaryHost', title: '主域名', minWidth: 200, slot: 'primaryHost' },
  { field: 'status', title: '结果', width: 95, slot: 'status' },
  { field: 'errorMessage', title: '失败诊断（失败可直接在左侧改值续跑）', minWidth: 220 },
]

const visible = ref(false)
const submitting = ref(false)
const retrying = ref(false)
const batchResult = ref<CmsProvisionBatchVO | null>(null)
const retryEdits = reactive<Record<string, { siteCode: string; primaryHost: string }>>({})

const form = reactive({
  clientBatchKey: generateClientBatchKey(),
  templateId: '',
  collectionId: null as string | null,
  locales: ['en', 'zh-CN'] as string[],
  sites: [{ siteCode: '', siteName: '', primaryHost: '' }] as CmsProvisionSiteInput[],
})

function open(): void {
  batchResult.value = null
  form.clientBatchKey = generateClientBatchKey()
  visible.value = true
}

function resetState(): void {
  batchResult.value = null
  form.sites = [{ siteCode: '', siteName: '', primaryHost: '' }]
}

function addSiteRow(): void {
  form.sites.push({ siteCode: '', siteName: '', primaryHost: '' })
}

function removeSiteRow(index: number): void {
  form.sites.splice(index, 1)
}

function syncRetryEdits(batch: CmsProvisionBatchVO): void {
  for (const item of batch.items) {
    if (item.status === CMS_PROVISION_ITEM_STATUS.FAILED) {
      retryEdits[item.id] = {
        siteCode: item.siteCode,
        primaryHost: item.primaryHost,
      }
    }
  }
}

async function handleSubmitBatch(): Promise<void> {
  if (!form.templateId) {
    ElMessage.warning('请选择站点模板')
    return
  }
  const effectiveLocales = form.locales.length > 0 ? form.locales : ['en']
  const defaultLocale = effectiveLocales[0] || 'en'
  const cleanSites = form.sites
    .filter(s => s.siteCode.trim() && s.primaryHost.trim())
    .map(s => ({
      siteCode: s.siteCode.trim(),
      siteName: s.siteName?.trim() || s.siteCode.trim(),
      primaryHost: normalizeDomainHost(s.primaryHost),
      defaultLocale,
    }))
  if (cleanSites.length === 0) {
    ElMessage.warning('请至少填写 1 个完整的站点编码与主域名')
    return
  }
  submitting.value = true
  try {
    const result = await createProvisionBatchApi({
      clientBatchKey: form.clientBatchKey.trim() || generateClientBatchKey(),
      templateId: form.templateId,
      collectionId: form.collectionId,
      locales: effectiveLocales,
      sites: cleanSites,
    })
    batchResult.value = result
    syncRetryEdits(result)
    ElMessage.success(`批量建站完成：成功 ${result.successCount}，失败 ${result.failedCount}`)
    emit('provisioned')
  }
  finally {
    submitting.value = false
  }
}

async function handleRetryFailed(): Promise<void> {
  if (!batchResult.value) {
    return
  }
  const overrides = batchResult.value.items
    .filter(item => item.status === CMS_PROVISION_ITEM_STATUS.FAILED)
    .map(item => ({
      itemId: item.id,
      siteCode: retryEdits[item.id]?.siteCode?.trim(),
      primaryHost: normalizeDomainHost(retryEdits[item.id]?.primaryHost ?? item.primaryHost),
    }))
  retrying.value = true
  try {
    const updated = await retryProvisionBatchFailedApi(batchResult.value.id, { overrides })
    batchResult.value = updated
    syncRetryEdits(updated)
    ElMessage.success(`续跑完成：成功 ${updated.successCount}，剩余失败 ${updated.failedCount}`)
    emit('provisioned')
  }
  finally {
    retrying.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.sites-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.sites-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.site-input-row {
  display: grid;
  grid-template-columns: 1fr 1fr 1.2fr auto;
  gap: 8px;
  align-items: center;
}

.provision-result-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.batch-summary {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 13px;
  color: var(--n1-text-2);
}
</style>
