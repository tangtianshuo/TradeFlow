<!--
  作者: Void
  创建: 2026-12-25

  描述: 产品主档（SPU）多图图集与 PDF 规格书管理弹窗：支持直接上传新图片/PDF、从素材库勾选、设为主图及上下排序
-->
<template>
  <el-dialog
    v-model="visible"
    :title="`产品图集与规格书 — ${product?.spuCode ?? ''}`"
    width="780px"
    :close-on-click-modal="false"
  >
    <div v-loading="loading">
      <el-tabs v-model="activeTab">
        <el-tab-pane :label="`产品多图图集 (${galleryList.length})`" name="gallery">
          <div class="media-bar">
            <el-upload
              multiple
              :show-file-list="false"
              accept=".jpg,.jpeg,.png,.webp,.gif,.svg"
              :http-request="handleInlineImageUpload"
            >
              <el-button type="primary" :loading="uploading">
                直接上传图片并加入图集
              </el-button>
            </el-upload>
            <el-select
              v-model="pickImageId"
              filterable
              clearable
              placeholder="或从中央公开素材库选择已有图片..."
              style="width: 300px"
              @change="appendPickedImage"
            >
              <el-option
                v-for="item in availableImageAssets"
                :key="item.id"
                :label="item.originalFilename || item.storageKey"
                :value="item.id"
              />
            </el-select>
          </div>

          <el-empty v-if="galleryList.length === 0" description="暂无产品图片，上传后首张自动作为产品主图" />

          <div v-else class="gallery-grid">
            <div
              v-for="(item, idx) in galleryList"
              :key="item.id"
              class="gallery-card"
            >
              <div class="gallery-card__img-wrap">
                <img
                  :src="getMediaAssetPublicUrl(item) ?? ''"
                  :alt="item.originalFilename ?? ''"
                  class="gallery-card__img"
                >
                <el-tag v-if="idx === 0" size="small" type="success" class="gallery-card__badge">
                  主图 / 封面
                </el-tag>
              </div>
              <div class="gallery-card__name" :title="item.originalFilename ?? item.storageKey">
                {{ item.originalFilename || item.storageKey }}
              </div>
              <div class="gallery-card__actions">
                <el-button
                  v-if="idx > 0"
                  link
                  size="small"
                  type="primary"
                  @click="setAsCover(idx)"
                >
                  设为主图
                </el-button>
                <el-button
                  :disabled="idx === 0"
                  link
                  size="small"
                  @click="moveItem(galleryList, idx, -1)"
                >
                  前移
                </el-button>
                <el-button
                  :disabled="idx === galleryList.length - 1"
                  link
                  size="small"
                  @click="moveItem(galleryList, idx, 1)"
                >
                  后移
                </el-button>
                <el-button
                  link
                  size="small"
                  type="danger"
                  @click="removeItem(galleryList, idx)"
                >
                  移除
                </el-button>
              </div>
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane :label="`PDF 规格书 / 认证文档 (${docList.length})`" name="document">
          <div class="media-bar">
            <el-upload
              multiple
              :show-file-list="false"
              accept=".pdf"
              :http-request="handleInlinePdfUpload"
            >
              <el-button type="primary" :loading="uploading">
                直接上传 PDF 文档
              </el-button>
            </el-upload>
            <el-select
              v-model="pickDocId"
              filterable
              clearable
              placeholder="或从中央公开素材库选择已有 PDF..."
              style="width: 300px"
              @change="appendPickedDoc"
            >
              <el-option
                v-for="item in availablePdfAssets"
                :key="item.id"
                :label="item.originalFilename || item.storageKey"
                :value="item.id"
              />
            </el-select>
          </div>

          <el-table :data="docList" border size="small" empty-text="暂无绑定 PDF 规格书">
            <el-table-column prop="originalFilename" label="文档名称" min-width="240" show-overflow-tooltip />
            <el-table-column label="大小" width="100">
              <template #default="{ row }">
                {{ formatMediaFileSize(row.fileSize) }}
              </template>
            </el-table-column>
            <el-table-column label="操作" width="180">
              <template #default="{ $index }">
                <el-button
                  :disabled="$index === 0"
                  link
                  size="small"
                  @click="moveItem(docList, $index, -1)"
                >
                  上移
                </el-button>
                <el-button
                  :disabled="$index === docList.length - 1"
                  link
                  size="small"
                  @click="moveItem(docList, $index, 1)"
                >
                  下移
                </el-button>
                <el-button
                  link
                  size="small"
                  type="danger"
                  @click="removeItem(docList, $index)"
                >
                  移除
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="saving" @click="handleSave">
        保存图集与文档
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type UploadRequestOptions } from 'element-plus'
import { computed, ref } from 'vue'

import type { PimMediaAssetVO } from '@/api/pim/media-asset'
import {
  bindEntityMediaApi,
  formatMediaFileSize,
  getMediaAssetPageApi,
  getMediaAssetPublicUrl,
  listEntityMediaApi,
  uploadMediaAssetApi,
} from '@/api/pim/media-asset'
import type { PimProductVO } from '@/api/pim/product'

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const loading = ref(false)
const uploading = ref(false)
const saving = ref(false)
const activeTab = ref<'gallery' | 'document'>('gallery')
const product = ref<PimProductVO | null>(null)

const galleryList = ref<PimMediaAssetVO[]>([])
const docList = ref<PimMediaAssetVO[]>([])
const libraryAssets = ref<PimMediaAssetVO[]>([])
const pickImageId = ref<string | undefined>()
const pickDocId = ref<string | undefined>()

const availableImageAssets = computed(() => {
  const chosen = new Set(galleryList.value.map(a => a.id))
  return libraryAssets.value.filter(a => a.isPublic && a.mimeType?.startsWith('image/') && !chosen.has(a.id))
})

const availablePdfAssets = computed(() => {
  const chosen = new Set(docList.value.map(a => a.id))
  return libraryAssets.value.filter(a => a.isPublic && a.mimeType === 'application/pdf' && !chosen.has(a.id))
})

async function open(row: PimProductVO): Promise<void> {
  product.value = row
  activeTab.value = 'gallery'
  pickImageId.value = undefined
  pickDocId.value = undefined
  visible.value = true
  loading.value = true
  try {
    const [gallery, docs, lib] = await Promise.all([
      listEntityMediaApi({ entityType: 'product', entityId: row.id, mediaRole: 'gallery' }),
      listEntityMediaApi({ entityType: 'product', entityId: row.id, mediaRole: 'document' }),
      getMediaAssetPageApi({ pageNo: 1, pageSize: 100, isPublic: true }),
    ])
    galleryList.value = gallery
    docList.value = docs
    libraryAssets.value = lib.list
  }
  finally {
    loading.value = false
  }
}

async function handleInlineImageUpload(options: UploadRequestOptions): Promise<void> {
  uploading.value = true
  try {
    const asset = await uploadMediaAssetApi(options.file, {
      siteId: null,
      isPublic: true,
      altEn: product.value?.nameI18n?.en || product.value?.spuCode,
    })
    if (!galleryList.value.some(item => item.id === asset.id)) {
      galleryList.value.push(asset)
    }
    if (!libraryAssets.value.some(item => item.id === asset.id)) {
      libraryAssets.value.unshift(asset)
    }
    ElMessage.success(`已上传：${asset.originalFilename || '图片'}`)
  }
  finally {
    uploading.value = false
  }
}

async function handleInlinePdfUpload(options: UploadRequestOptions): Promise<void> {
  uploading.value = true
  try {
    const asset = await uploadMediaAssetApi(options.file, {
      siteId: null,
      isPublic: true,
    })
    if (!docList.value.some(item => item.id === asset.id)) {
      docList.value.push(asset)
    }
    if (!libraryAssets.value.some(item => item.id === asset.id)) {
      libraryAssets.value.unshift(asset)
    }
    ElMessage.success(`已上传：${asset.originalFilename || 'PDF 文档'}`)
  }
  finally {
    uploading.value = false
  }
}

function appendPickedImage(id?: string): void {
  if (!id) {
    return
  }
  const target = libraryAssets.value.find(a => a.id === id)
  if (target && !galleryList.value.some(a => a.id === target.id)) {
    galleryList.value.push(target)
  }
  pickImageId.value = undefined
}

function appendPickedDoc(id?: string): void {
  if (!id) {
    return
  }
  const target = libraryAssets.value.find(a => a.id === id)
  if (target && !docList.value.some(a => a.id === target.id)) {
    docList.value.push(target)
  }
  pickDocId.value = undefined
}

function setAsCover(idx: number): void {
  if (idx <= 0 || idx >= galleryList.value.length) {
    return
  }
  const [picked] = galleryList.value.splice(idx, 1)
  if (picked) {
    galleryList.value.unshift(picked)
  }
}

function moveItem(list: PimMediaAssetVO[], idx: number, delta: number): void {
  const next = idx + delta
  if (next < 0 || next >= list.length) {
    return
  }
  const current = list[idx]
  const target = list[next]
  if (current && target) {
    list[idx] = target
    list[next] = current
  }
}

function removeItem(list: PimMediaAssetVO[], idx: number): void {
  list.splice(idx, 1)
}

async function handleSave(): Promise<void> {
  if (!product.value) {
    return
  }
  saving.value = true
  try {
    await Promise.all([
      bindEntityMediaApi({
        entityType: 'product',
        entityId: product.value.id,
        mediaRole: 'gallery',
        assetIds: galleryList.value.map(a => a.id),
      }),
      bindEntityMediaApi({
        entityType: 'product',
        entityId: product.value.id,
        mediaRole: 'document',
        assetIds: docList.value.map(a => a.id),
      }),
    ])
    ElMessage.success('产品图集与规格书已保存（重新发布对应站点后前台生效）')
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
.media-bar {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 16px;
}

.gallery-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.gallery-card {
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  padding: 8px;
  background: var(--el-fill-color-blank);
}

.gallery-card__img-wrap {
  position: relative;
  height: 132px;
  border-radius: 4px;
  overflow: hidden;
  background: var(--el-fill-color-lighter);
}

.gallery-card__img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.gallery-card__badge {
  position: absolute;
  top: 6px;
  left: 6px;
}

.gallery-card__name {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gallery-card__actions {
  margin-top: 4px;
  display: flex;
  justify-content: flex-end;
  gap: 4px;
}
</style>
