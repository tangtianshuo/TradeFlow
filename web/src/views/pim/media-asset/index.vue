<!--
  作者: Void
  创建: 2026-12-25

  描述: 商品中心-统一素材资产与公开授权管理页（支持拖拽直传图片/PDF至S3、缩略图预览、SHA-256幂等去重与公开链接复制）
-->
<template>
  <div class="n1-page">
    <el-card shadow="never" class="n1-card">
      <div class="n1-toolbar">
        <div class="n1-toolbar__left">
          <el-select
            v-model="query.siteId"
            clearable
            placeholder="全部授权站点 / 中央库"
            style="width: 240px"
            @change="handleFilterChange"
          >
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="`${site.name} (${site.code})`"
              :value="site.id"
            />
          </el-select>
          <el-select
            v-model="query.isPublic"
            clearable
            placeholder="公开授权状态"
            style="width: 150px"
            @change="handleFilterChange"
          >
            <el-option label="已公开授权" :value="true" />
            <el-option label="仅内部私有" :value="false" />
          </el-select>
          <el-button @click="loadAssets">
            刷新
          </el-button>
        </div>
        <div class="n1-toolbar__right">
          <el-button
            v-hasPermi="'pim:media:manage'"
            @click="manualDialogVisible = true"
          >
            手工登记存储键
          </el-button>
          <el-button
            v-hasPermi="'pim:media:manage'"
            type="primary"
            @click="openUploadDialog"
          >
            上传图片 / PDF
          </el-button>
        </div>
      </div>

      <el-table v-loading="loading" :data="assets" border style="width: 100%; margin-top: 16px">
        <el-table-column label="预览" width="88" align="center">
          <template #default="{ row }">
            <img
              v-if="row.isPublic && row.mimeType?.startsWith('image/')"
              :src="getMediaAssetPublicUrl(row) ?? ''"
              :alt="row.originalFilename ?? ''"
              class="asset-thumb"
            >
            <el-tag v-else-if="row.mimeType === 'application/pdf'" size="small" type="danger">
              PDF
            </el-tag>
            <el-tag v-else size="small" type="info">
              私有
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="originalFilename" label="文件名" min-width="200" show-overflow-tooltip />
        <el-table-column prop="mimeType" label="MIME" width="135" />
        <el-table-column label="大小" width="100">
          <template #default="{ row }">
            {{ formatMediaFileSize(row.fileSize) }}
          </template>
        </el-table-column>
        <el-table-column label="归属范围" width="150">
          <template #default="{ row }">
            <span v-if="row.siteId">{{ siteNameById.get(row.siteId) || row.siteId }}</span>
            <el-tag v-else size="small" type="info">
              企业中央共享
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="公开授权" width="110">
          <template #default="{ row }">
            <el-tag :type="row.isPublic ? 'success' : 'warning'">
              {{ row.isPublic ? '允许公开' : '内部私有' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="legacyPublicPath" label="旧站兼容路径" min-width="200" show-overflow-tooltip />
        <el-table-column prop="sha256" label="SHA-256" min-width="160" show-overflow-tooltip />
        <el-table-column label="操作" width="130" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="row.isPublic"
              link
              type="primary"
              @click="copyPublicUrl(row)"
            >
              复制公开地址
            </el-button>
            <span v-else class="muted-text">仅内部授权</span>
          </template>
        </el-table-column>
      </el-table>

      <div class="pagination-wrap">
        <el-pagination
          layout="total, sizes, prev, pager, next"
          :total="total"
          :current-page="query.pageNo"
          :page-size="query.pageSize"
          :page-sizes="[20, 50, 100]"
          @current-change="handlePageChange"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <!-- 浏览器批量拖拽直传弹窗 -->
    <el-dialog
      v-model="uploadDialogVisible"
      title="上传图片 / PDF 至对象存储"
      width="580px"
      :close-on-click-modal="false"
    >
      <el-form :model="uploadForm" label-width="110px">
        <el-form-item label="归属站点">
          <el-select v-model="uploadForm.siteId" clearable placeholder="留空表示企业中央公共库（全站可复用）" style="width: 100%">
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="`${site.name} (${site.code})`"
              :value="site.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="允许公开展示">
          <el-switch v-model="uploadForm.isPublic" />
          <span class="form-tip">开启后可用于独立站产品图集、分类配图与公开规格书下载</span>
        </el-form-item>
        <el-form-item label="英文 Alt 说明">
          <el-input v-model="uploadForm.altEn" placeholder="可选：图片 SEO 替代文本 (en)" />
        </el-form-item>
        <el-form-item label="选择文件" required>
          <el-upload
            drag
            multiple
            :auto-upload="false"
            accept=".jpg,.jpeg,.png,.webp,.gif,.svg,.pdf"
            :file-list="pendingFiles"
            :on-change="handleFileListChange"
            :on-remove="handleFileListChange"
            style="width: 100%"
          >
            <div class="upload-drop-hint">
              将图片（JPG / PNG / WebP / SVG）或 PDF 拖拽到此处，或 <em>点击选择文件</em>
            </div>
            <template #tip>
              <div class="el-upload__tip">
                单个文件不超过 20 MB，系统自动按 SHA-256 去重并同步至独立站边缘缓存。
              </div>
            </template>
          </el-upload>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="uploadDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="uploading" @click="handleBatchUpload">
          开始上传 ({{ pendingFiles.length }})
        </el-button>
      </template>
    </el-dialog>

    <!-- 高级手工登记弹窗 -->
    <el-dialog v-model="manualDialogVisible" title="手工登记已有存储键" width="560px" :close-on-click-modal="false">
      <el-form :model="form" label-width="110px">
        <el-form-item label="归属站点">
          <el-select v-model="form.siteId" clearable placeholder="留空表示企业中央公共库" style="width: 100%">
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="`${site.name} (${site.code})`"
              :value="site.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="存储键" required>
          <el-input v-model="form.storageKey" placeholder="public/... 或 private/..." />
        </el-form-item>
        <el-form-item label="SHA-256" required>
          <el-input v-model="form.sha256" maxlength="64" placeholder="64 位十六进制摘要" />
        </el-form-item>
        <el-form-item label="MIME 类型" required>
          <el-input v-model="form.mimeType" placeholder="image/jpeg 或 application/pdf" />
        </el-form-item>
        <el-form-item label="旧站公开路径">
          <el-input v-model="form.legacyPublicPath" placeholder="/api/media/file/xxx.jpg（可选）" />
        </el-form-item>
        <el-form-item label="允许公开展示">
          <el-switch v-model="form.isPublic" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="manualDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="saving" @click="handleCreate">
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ElMessage, type UploadFile, type UploadFiles, type UploadRawFile } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type { PimMediaAssetVO } from '@/api/pim/media-asset'
import {
  createMediaAssetApi,
  formatMediaFileSize,
  getMediaAssetPageApi,
  getMediaAssetPublicUrl,
  uploadMediaAssetApi,
} from '@/api/pim/media-asset'

defineOptions({ name: 'PimMediaAsset' })

const sites = ref<CmsSiteVO[]>([])
const assets = ref<PimMediaAssetVO[]>([])
const total = ref(0)
const loading = ref(false)
const manualDialogVisible = ref(false)
const uploadDialogVisible = ref(false)
const saving = ref(false)
const uploading = ref(false)
const pendingFiles = ref<UploadFile[]>([])

const siteNameById = computed(() => new Map(sites.value.map(s => [s.id, `${s.name} (${s.code})`])))

const query = reactive({
  pageNo: 1,
  pageSize: 20,
  siteId: undefined as string | undefined,
  isPublic: undefined as boolean | undefined,
})

const uploadForm = reactive({
  siteId: null as string | null,
  isPublic: true,
  altEn: '',
})

const form = reactive({
  siteId: null as string | null,
  storageKey: '',
  sha256: '',
  mimeType: 'image/jpeg',
  legacyPublicPath: '',
  isPublic: true,
})

async function loadAssets(): Promise<void> {
  loading.value = true
  try {
    const res = await getMediaAssetPageApi({
      pageNo: query.pageNo,
      pageSize: query.pageSize,
      siteId: query.siteId,
      isPublic: query.isPublic,
    })
    assets.value = res.list
    total.value = res.total
  }
  finally {
    loading.value = false
  }
}

function handleFilterChange(): void {
  query.pageNo = 1
  void loadAssets()
}

function handlePageChange(page: number): void {
  query.pageNo = page
  void loadAssets()
}

function handleSizeChange(size: number): void {
  query.pageSize = size
  query.pageNo = 1
  void loadAssets()
}

function openUploadDialog(): void {
  uploadForm.siteId = query.siteId ?? null
  uploadForm.isPublic = true
  uploadForm.altEn = ''
  pendingFiles.value = []
  uploadDialogVisible.value = true
}

function handleFileListChange(_file: UploadFile, fileList: UploadFiles): void {
  pendingFiles.value = fileList
}

async function handleBatchUpload(): Promise<void> {
  const rawFiles = pendingFiles.value
    .map(item => item.raw)
    .filter((f): f is UploadRawFile => Boolean(f))
  if (rawFiles.length === 0) {
    ElMessage.warning('请先选择至少一个图片或 PDF 文件')
    return
  }

  uploading.value = true
  try {
    let okCount = 0
    for (const raw of rawFiles) {
      await uploadMediaAssetApi(raw, {
        siteId: uploadForm.siteId,
        isPublic: uploadForm.isPublic,
        altEn: uploadForm.altEn,
      })
      okCount += 1
    }
    ElMessage.success(`成功上传并登记 ${okCount} 个素材文件`)
    uploadDialogVisible.value = false
    pendingFiles.value = []
    await loadAssets()
  }
  finally {
    uploading.value = false
  }
}

async function copyPublicUrl(row: PimMediaAssetVO): Promise<void> {
  const url = row.legacyPublicPath || getMediaAssetPublicUrl(row)
  if (!url) {
    return
  }
  await navigator.clipboard.writeText(url)
  ElMessage.success(`已复制公开路径：${url}`)
}

async function handleCreate(): Promise<void> {
  if (!form.storageKey.trim() || !form.sha256.trim()) {
    ElMessage.warning('请填写存储键与 SHA-256 摘要')
    return
  }
  saving.value = true
  try {
    await createMediaAssetApi({
      siteId: form.siteId,
      storageKey: form.storageKey.trim(),
      sha256: form.sha256.trim(),
      mimeType: form.mimeType.trim(),
      legacyPublicPath: form.legacyPublicPath.trim() || null,
      isPublic: form.isPublic,
    })
    ElMessage.success('素材资产已登记')
    manualDialogVisible.value = false
    form.storageKey = ''
    form.sha256 = ''
    form.legacyPublicPath = ''
    await loadAssets()
  }
  finally {
    saving.value = false
  }
}

onMounted(async () => {
  const res = await getSitePageApi({ pageNo: 1, pageSize: 100 })
  sites.value = res.list
  await loadAssets()
})
</script>

<style scoped>
.n1-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.n1-toolbar__left,
.n1-toolbar__right {
  display: flex;
  gap: 8px;
  align-items: center;
}

.asset-thumb {
  width: 48px;
  height: 48px;
  object-fit: cover;
  border-radius: 4px;
  border: 1px solid var(--el-border-color-lighter);
}

.pagination-wrap {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.form-tip {
  margin-left: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.upload-drop-hint {
  padding: 16px 0;
  color: var(--el-text-color-regular);
}

.upload-drop-hint em {
  color: var(--el-color-primary);
  font-style: normal;
}

.muted-text {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
</style>
