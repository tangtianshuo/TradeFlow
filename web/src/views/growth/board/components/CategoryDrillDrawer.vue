<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板品类 / 买方钻取抽屉（§7.6：≤20 条实时明细直通平台检索；跟随应用主题定位「工作面」，
  与恒暗展示面两面分离；品类组无法一次全量检索——按聚合期代表原码检索并显式标注；底部许可署名区）
-->
<template>
  <el-drawer
    :model-value="modelValue"
    size="880px"
    destroy-on-close
    :title="title"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="drill">
      <p class="drill__scope">
        <template v-if="categoryCode">
          按分类码 {{ categoryCode }} 检索{{ scope ? ' · ' + scope.dateFrom + ' 至 ' + scope.dateTo : '（该品类组代表码）' }}
        </template>
        <template v-else-if="scope">
          {{ scope.dateFrom }} 至 {{ scope.dateTo }} · {{ keyword ? "标题或买方关键词，跨品类" : "当前来源" }}
        </template>
        <template v-else>
          按关键词「{{ keyword }}」检索（不区分字段）
        </template>
        <template v-if="!scope">
          · 近 12 月共 {{ snapshotTotal == null ? '—' : snapshotTotal.toLocaleString('en-US') }} 条
        </template> · 显示最新 {{ rows.length }} 条
      </p>
      <ul v-if="notices.length" class="drill__notices">
        <li v-for="n in notices" :key="n">
          {{ n }}
        </li>
      </ul>

      <div v-loading="loading" class="drill__body">
        <BoardEmpty v-if="failed" text="动态明细暂不可用，快照图表不受影响">
          <el-button size="small" @click="fetch">
            重试
          </el-button>
        </BoardEmpty>
        <BoardEmpty v-else-if="!loading && rows.length === 0" text="该维度下最新窗口无明细记录" />
        <N1Table
          v-else
          :columns="columns"
          :data="rows"
          :loading="loading"
          persist-key="GrowthBoard:drill"
        >
          <template #market="{ row }">
            <span class="drill__country">{{ countryOf(row.sourceCode) }}</span>
          </template>
          <template #category="{ row }">
            <span v-if="row.mainCode" :title="`${row.mainScheme} ${row.mainCode}`">
              {{ categoryLabel(row.mainScheme ?? '', row.mainCode.slice(0, 2)) }}
            </span>
            <span v-else>—</span>
          </template>
          <template #title="{ row }">
            <el-tooltip placement="top" :content="`${row.title || '—'}（ocid: ${row.ocid}）`">
              <span class="drill__title">{{ row.title || '—' }}</span>
            </el-tooltip>
          </template>
          <template #amount="{ row }">
            {{ money(row.currency, row.amount) }}
          </template>
          <template #stage="{ row }">
            <el-tag size="small" type="info" effect="plain">
              {{ row.stage || '—' }}
            </el-tag>
          </template>
          <template #action="{ row }">
            <el-tooltip
              v-if="!row.sourceUrl"
              placement="top"
              :content="`无原文链接 · ocid 末段 ${ocidTail(row.ocid)} · 数据集 ${row.sourceLabel || '—'}`"
            >
              <span>—</span>
            </el-tooltip>
            <a
              v-else
              :href="row.sourceUrl"
              target="_blank"
              rel="noopener"
              class="drill__link"
              title="查看原文"
              @click.stop
            >
              <el-icon><Link /></el-icon>
            </a>
          </template>
        </N1Table>
      </div>
    </div>

    <template #footer>
      <div class="drill__footer">
        <div class="drill__license">
          <p class="drill__attribution">
            {{ attribution || '署名信息缺失' }}
          </p>
          <p v-for="l in license" :key="l.name" class="drill__license-item">
            {{ l.name }}<template v-if="l.publisher">
              · {{ l.publisher }}
            </template>
          </p>
          <p v-if="snapshotVersion" class="drill__version">
            快照版本 {{ snapshotVersion }}
          </p>
        </div>
        <el-button type="primary" @click="goProspect">
          去获客中心
        </el-button>
      </div>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
import { Link } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import type { BoardDrillItemVO, BoardLicenseVO } from '@/api/growth/board'
import { BOARD_SOURCE_LABELS, categoryLabel, formatBoardMoney, formatBoardTime, getBoardDrillApi } from '@/api/growth/board'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'


import BoardEmpty from './BoardEmpty.vue'

defineOptions({ name: 'CategoryDrillDrawer' })

const props = defineProps<{
  modelValue: boolean
  /** 头部维度标签串（如「医疗设备（CPV 33）· 德国 · 近 12 月」） */
  title: string
  /** 买方名 / 标题词检索 */
  keyword?: string
  /** 品类组代表原码（聚合期 sampleCodes[0]） */
  scope?: { dateFrom: string, dateTo: string, sourceCode?: string, sources?: string[] }
  categoryCode?: string
  /** 去获客中心的预填词（缺省回退关键词） */
  prefill?: string
}>()

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const router = useRouter()

const loading = ref(false)
const failed = ref(false)
const rows = ref<BoardDrillItemVO[]>([])
const snapshotTotal = ref<number | null>(null)
const notices = ref<string[]>([])
const attribution = ref<string | null>(null)
const license = ref<BoardLicenseVO[]>([])
const snapshotVersion = ref<string | null>(null)

const columns: N1TableColumn[] = [
  { field: 'processDate', title: '时间', width: 88, formatter: ({ cellValue }) => formatBoardTime(cellValue) },
  { field: 'market', title: '市场', width: 64, slot: 'market' },
  { field: 'category', title: '品类', width: 150, slot: 'category', showOverflow: true },
  { field: 'title', title: '标题', minWidth: 220, slot: 'title' },
  { field: 'buyerName', title: '买方', width: 170, showOverflow: true },
  { field: 'amount', title: '金额', width: 100, slot: 'amount', align: 'right' },
  { field: 'stage', title: '阶段', width: 84, slot: 'stage' },
  { field: 'action', title: '原文', width: 60, slot: 'action', align: 'center' },
]

const money = formatBoardMoney
/** 市场列国别徽标（来源字段未过滤钻取时为 null，显示「—」不虚构） */
const countryOf = (sourceCode: string | null) =>
  (sourceCode ? BOARD_SOURCE_LABELS[sourceCode]?.countryLabel ?? sourceCode : '—')
const ocidTail = (ocid: string) => ocid.split(':').pop() ?? ocid

/** 请求序号守卫：组件常驻（destroy-on-close 只销抽屉内容 DOM），慢维度响应后返回不得覆盖新维度数据 */
let fetchSeq = 0

async function fetch(): Promise<void> {
  const seq = ++fetchSeq
  rows.value = []
  loading.value = true
  failed.value = false
  try {
    const scope = props.scope
    const sources = scope?.sources?.length ? scope.sources : [scope?.sourceCode]
    const pages = await Promise.all(sources.map(sourceCode => getBoardDrillApi({
      dateFrom: scope?.dateFrom,
      dateTo: scope?.dateTo,
      sourceCode,
      keyword: props.keyword || undefined,
      categoryCode: props.categoryCode || undefined,
      pageSize: 20,
    })))
    if (seq !== fetchSeq) return
    const data = pages[0]
    rows.value = pages.flatMap(page => page.list).sort((a, b) => (b.processDate ?? 0) - (a.processDate ?? 0)).slice(0, 20)
    snapshotTotal.value = data.snapshotTotal
    notices.value = data.notices
    attribution.value = data.meta.attribution
    license.value = data.meta.license
    snapshotVersion.value = data.meta.snapshotVersion
  } catch {
    if (seq !== fetchSeq) return
    failed.value = true
  }
  loading.value = false
}

// 每次打开重新拉取（实时直通端点；关闭不终止飞行请求，由序号守卫丢弃旧响应）
watch(() => props.modelValue, (open) => {
  if (open) {
    void fetch()
  }
})

/** 去获客中心：预填检索词（品类场景传代表原码，其余回退关键词） */
function goProspect(): void {
  const kw = props.prefill || props.keyword || props.categoryCode || ''
  if (!kw) {
    ElMessage.warning('该维度无可预填的检索词')
    return
  }
  emit('update:modelValue', false)
  void router.push({ name: 'GrowthProspect', query: { keyword: kw } })
}
</script>

<style scoped>
.drill {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
}
.drill__scope {
  margin: 0;
  font-size: 12px;
  color: var(--n1-text-2);
}
.drill__notices {
  margin: 0;
  padding: 8px 12px;
  list-style: none;
  border-radius: var(--n1-radius-small);
  background: var(--n1-fill-hover);
  font-size: 12px;
  color: var(--n1-text-3);
}
.drill__notices li + li {
  margin-top: 2px;
}
.drill__body {
  flex: 1;
  min-height: 0;
}
.drill__country {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--n1-fill-hover);
  color: var(--n1-text-2);
}
.drill__title {
  cursor: default;
}
.drill__link {
  color: var(--n1-color-primary);
}
.drill__footer {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}
.drill__license {
  min-width: 0;
  font-size: 12px;
  color: var(--n1-text-3);
}
.drill__attribution {
  margin: 0 0 4px;
  color: var(--n1-text-2);
  word-break: break-all;
}
.drill__license-item,
.drill__version {
  margin: 0;
}
</style>
