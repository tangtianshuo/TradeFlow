<!--
  作者: Void
  创建: 2026-12-11

  描述: 页面区块编排与双语文案编辑器抽屉：支持增删区块、排序上移下移、覆写标记与 JSON 配置保存
-->
<template>
  <el-drawer
    v-model="visible"
    :title="`区块编排 — ${page?.slug ?? ''}`"
    size="820px"
  >
    <div class="blocks-drawer-body">
      <div class="blocks-toolbar">
        <div class="add-block-group">
          <el-select v-model="newBlockType" style="width: 240px">
            <el-option
              v-for="item in CMS_BLOCK_TYPE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
          <el-button type="primary" @click="addBlock">
            添加区块
          </el-button>
        </div>
        <el-button
          v-hasPermi="'cms:page:update'"
          type="success"
          :loading="saving"
          @click="handleSaveBlocks"
        >
          保存区块编排
        </el-button>
      </div>

      <el-empty v-if="editableBlocks.length === 0" description="暂无区块，请点击上方添加" />

      <div
        v-for="(block, index) in editableBlocks"
        :key="`${block.blockKey}-${index}`"
        class="block-card"
      >
        <div class="block-header">
          <div class="block-title-row">
            <el-tag size="small" type="primary">
              #{{ index + 1 }} {{ block.blockType }}
            </el-tag>
            <el-input
              v-model="block.blockKey"
              size="small"
              placeholder="blockKey"
              style="width: 170px"
            />
            <el-checkbox v-model="block.isVisible">
              展示
            </el-checkbox>
            <el-checkbox v-model="block.isOverridden">
              标记已站点覆写
            </el-checkbox>
          </div>
          <div class="block-actions">
            <el-button
              link
              size="small"
              :disabled="index === 0"
              @click="moveBlock(index, -1)"
            >
              上移
            </el-button>
            <el-button
              link
              size="small"
              :disabled="index === editableBlocks.length - 1"
              @click="moveBlock(index, 1)"
            >
              下移
            </el-button>
            <el-button
              link
              type="danger"
              size="small"
              @click="removeBlock(index)"
            >
              移除
            </el-button>
          </div>
        </div>

        <el-row :gutter="12">
          <el-col :span="12">
            <div class="field-label">
              英文文案 JSON (en)
            </div>
            <el-input
              v-model="block.contentEnText"
              type="textarea"
              :rows="4"
              placeholder="{&quot;headline&quot;:&quot;...&quot;,&quot;ctaText&quot;:&quot;Request Quote&quot;}"
            />
          </el-col>
          <el-col :span="12">
            <div class="field-label">
              中文文案 JSON (zh-CN)
            </div>
            <el-input
              v-model="block.contentZhText"
              type="textarea"
              :rows="4"
              placeholder="{&quot;headline&quot;:&quot;...&quot;,&quot;ctaText&quot;:&quot;立即询价&quot;}"
            />
          </el-col>
        </el-row>

        <div class="config-row">
          <div class="field-label">
            区块布局/集合配置 JSON (config)
          </div>
          <el-input
            v-model="block.configText"
            type="textarea"
            :rows="2"
            placeholder="{&quot;collectionId&quot;:&quot;...&quot;,&quot;columns&quot;:4}"
          />
        </div>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { ref } from 'vue'

import type { CmsPageBlockInputData, CmsPageVO } from '@/api/cms/page'
import { CMS_BLOCK_TYPE_OPTIONS, savePageBlocksApi } from '@/api/cms/page'

interface EditableBlock {
  blockKey: string
  blockType: string
  isOverridden: boolean
  isVisible: boolean
  extraContentI18n: Record<string, unknown>
  contentEnText: string
  contentZhText: string
  configText: string
}

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const saving = ref(false)
const newBlockType = ref('HERO')
const page = ref<CmsPageVO | null>(null)
const editableBlocks = ref<EditableBlock[]>([])

function open(targetPage: CmsPageVO): void {
  page.value = targetPage
  const rawBlocks = [...(targetPage.blocks ?? [])].sort((a, b) => a.sort - b.sort)
  editableBlocks.value = rawBlocks.map((b) => {
    const content = b.contentI18n ?? {}
    const extraContentI18n: Record<string, unknown> = {}
    for (const [locale, val] of Object.entries(content)) {
      if (locale !== 'en' && locale !== 'zh-CN') {
        extraContentI18n[locale] = val
      }
    }
    return {
      blockKey: b.blockKey,
      blockType: b.blockType,
      isOverridden: b.isOverridden,
      isVisible: b.isVisible,
      extraContentI18n,
      contentEnText: JSON.stringify(content.en ?? {}, null, 2),
      contentZhText: JSON.stringify(content['zh-CN'] ?? {}, null, 2),
      configText: JSON.stringify(b.config ?? {}, null, 2),
    }
  })
  visible.value = true
}

function addBlock(): void {
  const idx = editableBlocks.value.length + 1
  editableBlocks.value.push({
    blockKey: `${newBlockType.value.toLowerCase()}_${idx}`,
    blockType: newBlockType.value,
    isOverridden: true,
    isVisible: true,
    extraContentI18n: {},
    contentEnText: '{}',
    contentZhText: '{}',
    configText: '{}',
  })
}

function moveBlock(index: number, delta: -1 | 1): void {
  const target = index + delta
  if (target < 0 || target >= editableBlocks.value.length) {
    return
  }
  const copy = [...editableBlocks.value]
  const [item] = copy.splice(index, 1)
  copy.splice(target, 0, item)
  editableBlocks.value = copy
}

function removeBlock(index: number): void {
  editableBlocks.value.splice(index, 1)
}

async function handleSaveBlocks(): Promise<void> {
  if (!page.value) {
    return
  }
  const payload: CmsPageBlockInputData[] = []
  for (let i = 0; i < editableBlocks.value.length; i += 1) {
    const item = editableBlocks.value[i]
    if (!item.blockKey.trim()) {
      ElMessage.error(`第 ${i + 1} 个区块的 blockKey 不能为空`)
      return
    }
    try {
      const enContent = item.contentEnText.trim()
        ? (JSON.parse(item.contentEnText) as Record<string, unknown>)
        : {}
      const zhContent = item.contentZhText.trim()
        ? (JSON.parse(item.contentZhText) as Record<string, unknown>)
        : {}
      const config = item.configText.trim()
        ? (JSON.parse(item.configText) as Record<string, unknown>)
        : {}
      payload.push({
        blockKey: item.blockKey.trim(),
        blockType: item.blockType,
        config,
        contentI18n: {
          ...item.extraContentI18n,
          en: enContent,
          'zh-CN': zhContent,
        },
        sort: i + 1,
        isVisible: item.isVisible,
      })
    }
    catch {
      ElMessage.error(`第 ${i + 1} 个区块（${item.blockKey}）的 JSON 格式不合法`)
      return
    }
  }

  saving.value = true
  try {
    await savePageBlocksApi(page.value.id, payload)
    ElMessage.success('页面区块编排已保存')
    visible.value = false
    emit('saved')
  }
  finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.blocks-drawer-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.blocks-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.add-block-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.block-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.block-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.block-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.block-actions {
  display: flex;
  gap: 4px;
}

.field-label {
  font-size: 12px;
  color: var(--n1-text-2);
  margin-bottom: 4px;
}

.config-row {
  margin-top: 2px;
}
</style>
