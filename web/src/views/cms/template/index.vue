<!--
  作者: Void
  创建: 2026-12-11

  描述: 站群管理（CMS）模板与产品集合管理页：模板维护、影响范围预览与同步、产品集合配置
-->
<template>
  <div class="page-container">
    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="站点模板" name="template">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="templateKeyword"
                placeholder="模板编码 / 名称"
                clearable
                @keyup.enter="loadTemplates"
              />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="loadTemplates">
                查询
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'cms:template:create'"
                type="primary"
                @click="openCreateTemplate"
              >
                新增模板
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="产品集合" name="collection">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="collectionKeyword"
                placeholder="集合编码 / 名称"
                clearable
                @keyup.enter="loadCollections"
              />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="loadCollections">
                查询
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'cms:collection:create'"
                type="primary"
                @click="openCreateCollection"
              >
                新增产品集合
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'template'" class="table-card">
      <N1Table
        persist-key="CmsTemplate:templates"
        :columns="templateColumns"
        :data="templates"
        :loading="templateLoading"
      >
        <template #version="{ row }">
          <el-tag size="small" type="primary">
            v{{ row.templateVersion }}
          </el-tag>
        </template>
        <template #status="{ row }">
          <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small">
            {{ row.status === 1 ? '启用' : '停用' }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'cms:template:update'"
            link
            type="primary"
            @click="openEditTemplate(row)"
          >
            编辑
          </el-button>
          <el-button
            v-hasPermi="'cms:template:update'"
            link
            type="warning"
            @click="openSyncTemplate(row)"
          >
            影响预览与同步
          </el-button>
        </template>
      </N1Table>
    </el-card>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="CmsTemplate:collections"
        :columns="collectionColumns"
        :data="collections"
        :loading="collectionLoading"
      >
        <template #selectionMode="{ row }">
          <el-tag :type="row.selectionMode === CMS_COLLECTION_MODE.STATIC ? 'primary' : 'warning'" size="small">
            {{ row.selectionMode === CMS_COLLECTION_MODE.STATIC ? '静态选品' : '规则筛选' }}
          </el-tag>
        </template>
        <template #status="{ row }">
          <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small">
            {{ row.status === 1 ? '启用' : '停用' }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'cms:collection:update'"
            link
            type="primary"
            @click="openEditCollection(row)"
          >
            编辑
          </el-button>
        </template>
      </N1Table>
    </el-card>

    <TemplateSaveDialog ref="templateSaveRef" @saved="loadTemplates" />
    <TemplateSyncDialog ref="templateSyncRef" @synced="loadTemplates" />
    <CollectionSaveDialog ref="collectionSaveRef" @saved="loadCollections" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import type { CmsCollectionVO, CmsTemplateVO } from '@/api/cms/template'
import {
  CMS_COLLECTION_MODE,
  getCollectionListApi,
  getTemplateListApi,
} from '@/api/cms/template'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import CollectionSaveDialog from '@/views/cms/template/components/CollectionSaveDialog.vue'
import TemplateSaveDialog from '@/views/cms/template/components/TemplateSaveDialog.vue'
import TemplateSyncDialog from '@/views/cms/template/components/TemplateSyncDialog.vue'

defineOptions({ name: 'CmsTemplate' })

const templateColumns: N1TableColumn[] = [
  { field: 'code', title: '模板编码', minWidth: 150 },
  { field: 'name', title: '模板名称', minWidth: 170 },
  { field: 'templateVersion', title: '版本', width: 85, slot: 'version' },
  { field: 'description', title: '适用说明', minWidth: 220 },
  { field: 'status', title: '状态', width: 85, slot: 'status' },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 190, fixed: 'right', slot: 'action' },
]

const collectionColumns: N1TableColumn[] = [
  { field: 'code', title: '集合编码', minWidth: 150 },
  { field: 'name', title: '集合名称', minWidth: 180 },
  { field: 'selectionMode', title: '选品模式', width: 110, slot: 'selectionMode' },
  { field: 'status', title: '状态', width: 85, slot: 'status' },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 110, fixed: 'right', slot: 'action' },
]

const activeTab = ref<'template' | 'collection'>('template')
const templateLoading = ref(false)
const templateKeyword = ref('')
const templates = ref<CmsTemplateVO[]>([])

const collectionLoading = ref(false)
const collectionKeyword = ref('')
const collections = ref<CmsCollectionVO[]>([])

const templateSaveRef = ref<InstanceType<typeof TemplateSaveDialog>>()
const templateSyncRef = ref<InstanceType<typeof TemplateSyncDialog>>()
const collectionSaveRef = ref<InstanceType<typeof CollectionSaveDialog>>()

onMounted(() => {
  loadTemplates()
})

function handleTabChange(tab: string | number): void {
  if (tab === 'collection' && collections.value.length === 0) {
    loadCollections()
  }
}

async function loadTemplates(): Promise<void> {
  templateLoading.value = true
  try {
    const res = await getTemplateListApi({
      keyword: templateKeyword.value.trim() || undefined,
    })
    templates.value = Array.isArray(res) ? res : res.list
  }
  finally {
    templateLoading.value = false
  }
}

async function loadCollections(): Promise<void> {
  collectionLoading.value = true
  try {
    const res = await getCollectionListApi({
      keyword: collectionKeyword.value.trim() || undefined,
    })
    collections.value = Array.isArray(res) ? res : res.list
  }
  finally {
    collectionLoading.value = false
  }
}

function openCreateTemplate(): void {
  templateSaveRef.value?.open()
}

function openEditTemplate(tpl: CmsTemplateVO): void {
  templateSaveRef.value?.open(tpl)
}

function openSyncTemplate(tpl: CmsTemplateVO): void {
  templateSyncRef.value?.open(tpl)
}

function openCreateCollection(): void {
  collectionSaveRef.value?.open()
}

function openEditCollection(col: CmsCollectionVO): void {
  collectionSaveRef.value?.open(col)
}
</script>
