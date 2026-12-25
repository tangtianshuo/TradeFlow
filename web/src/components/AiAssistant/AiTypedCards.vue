<!--
  作者: Void
  创建: 2026-12-25

  描述: AI 结构化业务卡片组：渲染文件解析摘要卡、站群运维健康卡、30 分钟草稿预览联检卡、Outbox 队列诊断卡、商品与动态规格卡
-->
<template>
  <div class="ai-typed-cards">
    <template v-for="(card, idx) in cards" :key="`${card.kind}-${idx}`">
      <!-- 1. 文件解析摘要卡 -->
      <section v-if="card.kind === 'file_parse'" class="typed-card">
        <header class="card-head">
          <div class="head-title-group">
            <span class="file-kind-icon" :data-kind="card.fileKind">
              <svg
                v-if="card.fileKind === 'spreadsheet'"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              >
                <rect
                  x="3"
                  y="3"
                  width="18"
                  height="18"
                  rx="2"
                />
                <path d="M3 9h18M3 15h18M9 3v18" />
              </svg>
              <svg
                v-else-if="card.fileKind === 'pdf'"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              >
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <path d="M14 2v6h6M8 13h8M8 17h5" />
              </svg>
              <svg
                v-else-if="card.fileKind === 'image'"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              >
                <rect
                  x="3"
                  y="3"
                  width="18"
                  height="18"
                  rx="2"
                />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="M21 15l-5-5L5 21" />
              </svg>
              <svg
                v-else
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              >
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <path d="M14 2v6h6M9 15h6M9 11h3" />
              </svg>
            </span>
            <div class="file-title-meta">
              <span class="card-title">{{ card.fileName }}</span>
              <div class="meta-pills">
                <span class="pill pill-primary">{{ fileKindLabel(card.fileKind) }}</span>
                <span class="pill">{{ formatBytes(card.size) }}</span>
                <span v-if="card.rowCount !== undefined" class="pill">{{ card.rowCount }} 行</span>
                <span v-if="card.columns?.length" class="pill">{{ card.columns.length }} 列</span>
                <span v-if="card.pageCount !== undefined" class="pill">{{ card.pageCount }} 页</span>
              </div>
            </div>
          </div>
        </header>

        <p v-if="card.summary" class="card-desc">
          {{ card.summary }}
        </p>

        <!-- 图片缩略预览 -->
        <div v-if="card.fileKind === 'image' && card.previewDataUrl" class="image-preview-box">
          <img :src="card.previewDataUrl" :alt="card.fileName" class="image-preview">
        </div>

        <!-- 表格前 5 行紧凑预览 -->
        <div
          v-else-if="card.columns?.length && card.previewRows?.length"
          class="mini-table-wrap"
        >
          <table class="mini-table">
            <thead>
              <tr>
                <th v-for="col in card.columns.slice(0, 6)" :key="col">
                  {{ col }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, rIdx) in card.previewRows.slice(0, 5)" :key="rIdx">
                <td v-for="col in card.columns.slice(0, 6)" :key="col">
                  {{ row[col] ?? '-' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 文档/PDF 文本摘录 -->
        <pre v-else-if="card.excerpt" class="excerpt-box">{{ card.excerpt }}</pre>

        <footer v-if="interactive" class="card-foot">
          <button
            type="button"
            class="card-btn card-btn-primary"
            @click="emitFileDispatch(card)"
          >
            一键派单按此文件处理
          </button>
        </footer>
      </section>

      <!-- 2. 站群运维健康卡 -->
      <section v-else-if="card.kind === 'site_ops'" class="typed-card">
        <header class="card-head">
          <div class="head-title-group">
            <span class="type-tag">站群运维</span>
            <span class="card-title">独立站健康巡检</span>
          </div>
          <button
            type="button"
            class="link-btn"
            @click="goRoute('/cms/site')"
          >
            打开站群管理 ↗
          </button>
        </header>

        <div class="kpi-grid">
          <div class="kpi-cell">
            <span class="kpi-label">总站点数</span>
            <span class="kpi-val">{{ card.summary.totalSites }}</span>
          </div>
          <div class="kpi-cell">
            <span class="kpi-label">启用中</span>
            <span class="kpi-val is-ok">{{ card.summary.activeSites }}</span>
          </div>
          <div class="kpi-cell">
            <span class="kpi-label">DNS 告警</span>
            <span class="kpi-val" :class="{ 'is-warn': card.summary.dnsAbnormalSites > 0 }">
              {{ card.summary.dnsAbnormalSites }}
            </span>
          </div>
          <div class="kpi-cell">
            <span class="kpi-label">TLS 告警</span>
            <span class="kpi-val" :class="{ 'is-warn': card.summary.tlsAlertSites > 0 }">
              {{ card.summary.tlsAlertSites }}
            </span>
          </div>
        </div>

        <div class="site-list">
          <div v-for="site in card.sites" :key="site.code" class="site-row">
            <div class="site-row-main">
              <span class="site-name">{{ site.name }}</span>
              <code class="mono-code">{{ site.code }}</code>
              <span class="site-host">{{ site.primaryHost || '未绑定主域名' }}</span>
            </div>
            <div class="site-row-badges">
              <span class="status-badge" :class="site.hasDnsAlert ? 'badge-warn' : 'badge-ok'">
                {{ site.hasDnsAlert ? 'DNS 告警' : 'DNS 正常' }}
              </span>
              <span class="status-badge" :class="site.hasTlsAlert ? 'badge-warn' : 'badge-ok'">
                {{ site.hasTlsAlert ? 'TLS 告警' : 'TLS 正常' }}
              </span>
              <span class="site-pub-time">
                {{ site.publishedAt ? `发布于 ${formatDateTime(site.publishedAt)}` : '未发布' }}
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- 3. 发布联检与 30 分钟草稿预览卡 -->
      <section v-else-if="card.kind === 'site_preview'" class="typed-card">
        <header class="card-head">
          <div class="head-title-group">
            <span class="type-tag">发布联检</span>
            <span class="card-title">{{ card.siteName || card.siteCode }}</span>
            <code class="mono-code">{{ card.siteCode }}</code>
          </div>
          <span
            class="status-badge"
            :class="card.passed && card.blockingCount === 0 ? 'badge-ok' : 'badge-danger'"
          >
            {{ card.passed && card.blockingCount === 0 ? '联检通过' : `存在阻断 (${card.blockingCount})` }}
          </span>
        </header>

        <div class="meta-pills">
          <span v-if="card.primaryHost" class="pill">域名：{{ card.primaryHost }}</span>
          <span class="pill" :class="{ 'pill-danger': card.blockingCount > 0 }">
            阻断项 {{ card.blockingCount }}
          </span>
          <span class="pill" :class="{ 'pill-warn': card.warningCount > 0 }">
            告警项 {{ card.warningCount }}
          </span>
        </div>

        <div v-if="card.blockingFailures.length" class="issue-list">
          <div
            v-for="(item, bIdx) in card.blockingFailures"
            :key="`block-${item.key ?? bIdx}`"
            class="issue-item is-danger"
          >
            <span class="issue-dot" />
            <div class="issue-text">
              <strong>{{ item.title || item.key || '阻断项' }}</strong>
              <span v-if="item.detail">：{{ item.detail }}</span>
            </div>
          </div>
        </div>

        <div v-if="card.warnings.length" class="issue-list">
          <div
            v-for="(item, wIdx) in card.warnings"
            :key="`warn-${item.key ?? wIdx}`"
            class="issue-item is-warn"
          >
            <span class="issue-dot" />
            <div class="issue-text">
              <strong>{{ item.title || item.key || '告警项' }}</strong>
              <span v-if="item.detail">：{{ item.detail }}</span>
            </div>
          </div>
        </div>

        <div v-if="card.previewUrl" class="preview-highlight-bar">
          <div class="preview-expire">
            <span class="preview-dot" />
            <span>
              受控草稿预览已就绪
              <template v-if="card.previewExpiresAt">
                （有效期至 {{ formatDateTime(card.previewExpiresAt) }}）
              </template>
            </span>
          </div>
          <div class="preview-actions">
            <button
              type="button"
              class="card-btn card-btn-primary"
              @click="openPreviewUrl(card.previewUrl)"
            >
              打开 30 分钟草稿预览 ↗
            </button>
            <button
              type="button"
              class="card-btn"
              @click="copyPreviewUrl(card.previewUrl)"
            >
              复制预览链接
            </button>
          </div>
        </div>
      </section>

      <!-- 4. Outbox 异步队列诊断卡 -->
      <section v-else-if="card.kind === 'outbox_health'" class="typed-card">
        <header class="card-head">
          <div class="head-title-group">
            <span class="type-tag">队列诊断</span>
            <span class="card-title">Outbox 异步任务队列</span>
          </div>
          <button
            type="button"
            class="link-btn"
            @click="goRoute('/system/outbox')"
          >
            查看队列监控 ↗
          </button>
        </header>

        <div class="meta-pills">
          <span
            v-for="[statusKey, count] in Object.entries(card.statusSummary)"
            :key="statusKey"
            class="pill"
            :class="outboxPillClass(statusKey, count)"
          >
            {{ outboxStatusLabel(statusKey) }} · {{ count }}
          </span>
        </div>

        <div v-if="card.abnormalTasks.length === 0" class="healthy-strip">
          当前队列运行平稳，无异常或死信积压任务。
        </div>
        <div v-else class="abnormal-list">
          <div v-for="task in card.abnormalTasks" :key="task.id" class="abnormal-row">
            <div class="abnormal-head">
              <code class="mono-code">{{ task.taskType }}</code>
              <span class="status-badge badge-danger">{{ outboxStatusLabel(task.status) }}</span>
              <span class="abnormal-attempts">重试 {{ task.attempts }}</span>
            </div>
            <div v-if="task.lastError" class="abnormal-err">
              {{ task.lastError }}
            </div>
          </div>
        </div>
      </section>

      <!-- 5. 商品与动态规格卡 -->
      <section v-else-if="card.kind === 'product_spec'" class="typed-card">
        <header class="card-head">
          <div class="head-title-group">
            <span class="type-tag">商品中心</span>
            <span class="card-title">商品与动态技术规格（{{ card.products.length }}）</span>
          </div>
          <button
            type="button"
            class="link-btn"
            @click="goRoute('/pim/product')"
          >
            去商品工作台 ↗
          </button>
        </header>

        <div class="product-list">
          <div
            v-for="prod in card.products"
            :key="prod.id || prod.spuCode"
            class="product-item"
          >
            <div class="product-top">
              <div class="product-names">
                <code class="mono-code">{{ prod.spuCode }}</code>
                <span class="product-title">{{ prod.nameZh || prod.nameEn || prod.spuCode }}</span>
              </div>
              <button
                v-if="interactive"
                type="button"
                class="card-btn card-btn-small"
                @click="emitProductDispatch(prod)"
              >
                派单维护规格
              </button>
            </div>
            <div v-if="prod.nameZh && prod.nameEn" class="product-en">
              {{ prod.nameEn }}
            </div>

            <div class="meta-pills">
              <span v-if="prod.brandName" class="pill">品牌：{{ prod.brandName }}</span>
              <span v-if="prod.material" class="pill">材质：{{ prod.material }}</span>
              <span v-if="prod.skuCount !== undefined" class="pill">{{ prod.skuCount }} 个 SKU</span>
              <span
                v-for="site in prod.publishedSites ?? []"
                :key="site"
                class="pill pill-primary"
              >
                已上架 {{ site }}
              </span>
            </div>

            <div v-if="prod.topParameters?.length" class="param-tags">
              <span
                v-for="(param, pIdx) in prod.topParameters"
                :key="`${param.label}-${pIdx}`"
                class="param-tag"
              >
                <span class="param-key">{{ param.label }}:</span>
                <span class="param-val">{{ param.value }}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- 6. 新 AI 员工与专属技能铸造完成卡 -->
      <section v-else-if="card.kind === 'worker_created'" class="typed-card worker-created-card">
        <header class="card-head">
          <div class="head-title-group">
            <span class="type-tag">{{ card.action === 'updated' ? '员工已迭代更新' : '新 AI 员工已就绪' }}</span>
            <span class="card-title">{{ card.worker.name }}</span>
          </div>
          <button
            type="button"
            class="link-btn"
            @click="goRoute('/ai/worker')"
          >
            查看员工管理 ↗
          </button>
        </header>

        <div class="worker-hero">
          <span class="worker-avatar">{{ card.worker.name.slice(0, 1) || 'AI' }}</span>
          <div class="worker-hero-main">
            <div class="meta-pills">
              <span v-if="card.worker.username" class="pill">@{{ card.worker.username }}</span>
              <span class="pill pill-primary">{{ card.worker.modelName }}</span>
              <span class="pill">已授 {{ card.worker.grantedPermissionCount }} 项权限</span>
              <span v-if="card.worker.enableCodeExec" class="pill pill-primary">代码沙箱</span>
              <span v-if="card.worker.enableTaskOrchestration" class="pill pill-primary">长程编排</span>
              <span v-if="card.worker.monthlyBudget" class="pill">月预算 ¥{{ card.worker.monthlyBudget }}</span>
            </div>
            <p v-if="card.worker.roleDesc" class="card-desc">
              {{ card.worker.roleDesc }}
            </p>
          </div>
        </div>

        <div v-if="card.skills.length" class="mounted-skills-box">
          <div class="mounted-skills-head">
            已装载专属技能（{{ card.skills.length }} 项）
          </div>
          <div
            v-for="sk in card.skills"
            :key="sk.id || sk.name"
            class="mounted-skill-item"
          >
            <div class="mounted-skill-top">
              <span class="mounted-skill-title">{{ sk.title }}</span>
              <code class="mounted-skill-code">{{ sk.name }}</code>
              <span class="pill" :class="{ 'pill-primary': sk.isNew }">
                {{ sk.isNew ? '新生成' : '复用' }}
              </span>
            </div>
            <div v-if="sk.description" class="mounted-skill-desc">
              {{ sk.description }}
            </div>
            <div v-if="sk.tools.length" class="param-tags">
              <span
                v-for="t in sk.tools"
                :key="t"
                class="param-tag"
              >
                <span class="param-val">{{ t }}</span>
              </span>
            </div>
          </div>
        </div>

        <footer v-if="interactive" class="card-foot">
          <button
            type="button"
            class="card-btn card-btn-primary"
            @click="emit('openWorker', card.worker.id)"
          >
            立即与新员工对话 →
          </button>
        </footer>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { useRouter } from 'vue-router'

import type { AiAttachmentKind, AiTypedCard } from '@/api/ai/chat'

withDefaults(
  defineProps<{
    cards: AiTypedCard[]
    interactive?: boolean
  }>(),
  {
    interactive: true,
  },
)

const emit = defineEmits<{
  dispatch: [payload: { title: string, goal: string, attachmentIds?: string[] }]
  navigate: [path: string]
  openWorker: [workerId: string]
}>()

const router = useRouter()

function fileKindLabel(kind: AiAttachmentKind): string {
  switch (kind) {
    case 'spreadsheet':
      return '表格数据'
    case 'pdf':
      return 'PDF 文档'
    case 'image':
      return '产品图片'
    default:
      return '规格文档'
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0)
    return '0 B'
  if (bytes < 1024)
    return `${bytes} B`
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatDateTime(value: string | number | null): string {
  if (value === null || value === undefined || value === '')
    return '-'
  const date = typeof value === 'number' ? new Date(value) : new Date(value)
  if (Number.isNaN(date.getTime()))
    return String(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function outboxStatusLabel(raw: string): string {
  const key = raw.toUpperCase()
  const map: Record<string, string> = {
    PENDING: '待执行',
    PROCESSING: '执行中',
    RUNNING: '执行中',
    SUCCESS: '已成功',
    COMPLETED: '已完成',
    DONE: '已完成',
    FAILED: '失败重试',
    ERROR: '失败',
    DEAD: '死信',
    DEAD_LETTER: '死信',
  }
  return map[key] ?? raw
}

function outboxPillClass(raw: string, count: number): string {
  if (count <= 0)
    return ''
  const key = raw.toUpperCase()
  if (key.includes('DEAD') || key.includes('FAIL') || key.includes('ERR'))
    return 'pill-danger'
  if (key.includes('PEND') || key.includes('RUN') || key.includes('PROCESS'))
    return 'pill-primary'
  return ''
}

function goRoute(path: string): void {
  void router.push(path)
  emit('navigate', path)
}

function openPreviewUrl(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer')
}

async function copyPreviewUrl(url: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url)
    }
    else {
      const input = document.createElement('textarea')
      input.value = url
      document.body.appendChild(input)
      input.select()
      document.execCommand('copy')
      document.body.removeChild(input)
    }
    ElMessage.success('30 分钟草稿预览链接已复制')
  }
  catch {
    ElMessage.warning('复制失败，请手动点击打开预览链接')
  }
}

function emitFileDispatch(card: Extract<AiTypedCard, { kind: 'file_parse' }>): void {
  emit('dispatch', {
    title: `按附件处理：${card.fileName}`,
    goal: `请读取并依据已上传附件《${card.fileName}》（${card.summary}）完成商品规格建档、数据整理或站点内容更新处理。`,
    attachmentIds: [card.attachmentId],
  })
}

function emitProductDispatch(prod: Extract<AiTypedCard, { kind: 'product_spec' }>['products'][number]): void {
  const titleName = prod.nameZh || prod.nameEn || prod.spuCode
  emit('dispatch', {
    title: `维护商品规格：${prod.spuCode}`,
    goal: `请核查并维护商品 ${prod.spuCode}（${titleName}）的动态技术参数、SKU 规格与目标独立站上架配置。`,
  })
}
</script>

<style scoped>
.ai-typed-cards {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 8px;
}

.typed-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-card-border);
  border-radius: var(--n1-radius);
  box-shadow: var(--n1-card-shadow);
  color: var(--n1-text-1);
}

.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.head-title-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.type-tag {
  flex: none;
  padding: 2px 7px;
  border-radius: var(--n1-radius-small);
  font-size: 11px;
  font-weight: 600;
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.card-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
  word-break: break-all;
}

.card-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--n1-text-2);
}

.file-kind-icon {
  flex: none;
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--n1-radius-small);
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.file-kind-icon svg {
  width: 18px;
  height: 18px;
}

.file-title-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.meta-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: var(--n1-radius-small);
  font-size: 11px;
  color: var(--n1-text-2);
  background: var(--n1-table-header-bg);
  border: 1px solid var(--n1-divider);
}

.pill-primary {
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
  border-color: transparent;
}

.pill-warn {
  color: var(--el-color-warning);
  border-color: var(--el-color-warning);
}

.pill-danger {
  color: var(--el-color-danger);
  border-color: var(--el-color-danger);
}

.link-btn {
  flex: none;
  padding: 3px 8px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: transparent;
  color: var(--n1-color-primary);
  font-size: 12px;
  cursor: pointer;
  transition: background 0.16s ease;
}

.link-btn:hover {
  background: var(--n1-fill-hover);
}

/* 图片与表格预览 */
.image-preview-box {
  display: flex;
  justify-content: flex-start;
  padding: 6px;
  background: var(--n1-canvas);
  border: 1px solid var(--n1-divider);
  border-radius: var(--n1-radius-small);
}

.image-preview {
  max-width: 100%;
  max-height: 160px;
  object-fit: contain;
  border-radius: var(--n1-radius-small);
}

.mini-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
}

.mini-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.mini-table th,
.mini-table td {
  padding: 5px 8px;
  text-align: left;
  border-bottom: 1px solid var(--n1-divider);
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mini-table th {
  font-weight: 600;
  color: var(--n1-text-2);
  background: var(--n1-table-header-bg);
}

.mini-table tbody tr:nth-child(even) {
  background: var(--n1-table-stripe-bg);
}

.excerpt-box {
  margin: 0;
  padding: 8px 10px;
  max-height: 108px;
  overflow-y: auto;
  border-radius: var(--n1-radius-small);
  background: var(--n1-canvas);
  border: 1px solid var(--n1-divider);
  font-size: 12px;
  line-height: 1.55;
  color: var(--n1-text-2);
  white-space: pre-wrap;
  word-break: break-word;
}

/* 站群运维 KPI 网格 */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.kpi-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 9px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
  border: 1px solid var(--n1-divider);
}

.kpi-label {
  font-size: 11px;
  color: var(--n1-text-3);
}

.kpi-val {
  font-size: 16px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.kpi-val.is-ok {
  color: var(--el-color-success);
}

.kpi-val.is-warn {
  color: var(--el-color-warning);
}

.site-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.site-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-canvas);
  border: 1px solid var(--n1-divider);
}

.site-row-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.site-name {
  font-size: 13px;
  font-weight: 600;
}

.site-host {
  font-size: 12px;
  color: var(--n1-text-2);
}

.site-row-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.site-pub-time {
  margin-left: auto;
  font-size: 11px;
  color: var(--n1-text-3);
}

.mono-code {
  padding: 1px 6px;
  border-radius: var(--n1-radius-small);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: var(--n1-text-1);
  background: var(--n1-table-header-bg);
  border: 1px solid var(--n1-border);
}

.status-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: var(--n1-radius-small);
  font-size: 11px;
  font-weight: 600;
}

.badge-ok {
  color: var(--el-color-success);
  background: var(--n1-color-primary-bg-light);
}

.badge-warn {
  color: var(--el-color-warning);
  background: var(--n1-table-header-bg);
  border: 1px solid var(--el-color-warning);
}

.badge-danger {
  color: var(--el-color-danger);
  background: var(--n1-table-header-bg);
  border: 1px solid var(--el-color-danger);
}

/* 联检问题项与草稿预览条 */
.issue-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.issue-item {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 6px 9px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-canvas);
  font-size: 12px;
  line-height: 1.5;
}

.issue-dot {
  flex: none;
  width: 7px;
  height: 7px;
  margin-top: 5px;
  border-radius: 50%;
}

.issue-item.is-danger .issue-dot {
  background: var(--el-color-danger);
}

.issue-item.is-warn .issue-dot {
  background: var(--el-color-warning);
}

.issue-text {
  color: var(--n1-text-2);
}

.issue-text strong {
  color: var(--n1-text-1);
}

.preview-highlight-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-color-primary-bg-light);
  border: 1px solid var(--n1-color-primary);
}

.preview-expire {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--n1-text-1);
}

.preview-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--n1-color-primary);
}

.preview-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

/* Outbox 队列 */
.healthy-strip {
  padding: 8px 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-color-primary-bg-light);
  font-size: 12px;
  color: var(--n1-color-primary);
}

.abnormal-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.abnormal-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-canvas);
  border: 1px solid var(--n1-divider);
}

.abnormal-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.abnormal-attempts {
  font-size: 11px;
  color: var(--n1-text-3);
}

.abnormal-err {
  font-size: 12px;
  color: var(--el-color-danger);
  word-break: break-word;
}

/* 商品规格列表 */
.product-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.product-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-canvas);
  border: 1px solid var(--n1-divider);
}

.product-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.product-names {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.product-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.product-en {
  font-size: 11px;
  color: var(--n1-text-3);
}

.param-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.param-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
  font-size: 11px;
}

.param-key {
  color: var(--n1-text-3);
}

.param-val {
  font-weight: 500;
  color: var(--n1-text-1);
}

/* 卡片底部与按钮 */
.card-foot {
  display: flex;
  justify-content: flex-end;
  padding-top: 2px;
}

.card-btn {
  padding: 5px 11px;
  border-radius: var(--n1-radius-small);
  border: 1px solid var(--n1-border);
  background: var(--n1-card-bg);
  color: var(--n1-text-1);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.16s ease;
}

.card-btn:hover {
  border-color: var(--n1-color-primary);
  color: var(--n1-color-primary);
}

.card-btn-primary {
  border-color: var(--n1-color-primary);
  background: var(--n1-color-primary);
  color: var(--el-color-white);
}

.card-btn-primary:hover {
  border-color: var(--n1-color-primary-hover);
  background: var(--n1-color-primary-hover);
  color: var(--el-color-white);
}

.card-btn-small {
  flex: none;
  padding: 3px 8px;
  font-size: 11px;
}

/* 新 AI 员工铸造卡 */
.worker-created-card {
  border-color: var(--n1-color-primary);
}

.worker-hero {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.worker-avatar {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--n1-color-primary);
  color: var(--el-color-white);
  font-size: 14px;
  font-weight: 600;
}

.worker-hero-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mounted-skills-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mounted-skills-head {
  font-size: 12px;
  font-weight: 600;
  color: var(--n1-text-2);
}

.mounted-skill-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-canvas);
  border: 1px solid var(--n1-divider);
}

.mounted-skill-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.mounted-skill-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.mounted-skill-code {
  font-size: 11px;
  color: var(--n1-text-3);
}

.mounted-skill-desc {
  font-size: 12px;
  color: var(--n1-text-2);
}
</style>
