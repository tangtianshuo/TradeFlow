<template>
  <div class="cpv">
    <el-cascader
      v-model="codes"
      :options="options"
      :props="config"
      :show-all-levels="false"
      collapse-tags
      collapse-tags-tooltip
      clearable
      filterable
      aria-label="品类"
      placeholder="逐级选择品类或搜索名称 / CPV"
      :teleported="!fullscreen"
      :before-filter="prepareSearch"
      :filter-method="matches"
      popper-class="cpv-cascade"
      @expand-change="revealChildren"
      @visible-change="onVisible"
    >
      <template #header>
        <div ref="hint" class="cascade-hint">
          <span>点击名称展开下级，勾选任意层级 · 已选 {{ codes.length }}/20</span>
          <div v-if="overflow" class="cascade-nav" @mousedown.prevent>
            <button type="button" aria-label="向左查看上级" :disabled="!canBack" @click="move(-1)">
              ‹
            </button>
            <button type="button" aria-label="向右查看下级" :disabled="!canForward" @click="move(1)">
              ›
            </button>
          </div>
        </div>
      </template>
      <template #default="{ data }">
        <div class="cascade-row" :title="data.title">
          <div class="cascade-name">
            <span>{{ data.name }}</span>
            <small>{{ data.value }}</small>
          </div>
          <span class="cascade-count">{{ count(data.value) }}</span>
        </div>
      </template>
      <template #suggestion-item="{ item }">
        <div class="cascade-row" :title="item.data.title">
          <div class="cascade-name">
            <span>{{ item.checked ? '✓ ' : '' }}{{ item.label }}</span>
            <small>{{ item.data.en }}</small>
          </div>
          <span class="cascade-count">{{ count(item.value) }}</span>
        </div>
      </template>
    </el-cascader>
    <el-button plain type="primary" @click="openLibrary">
      品类库
    </el-button>
    <el-radio-group v-model="match" aria-label="品类范围">
      <el-radio-button value="tree">
        包含下级
      </el-radio-button>
      <el-radio-button value="exact">
        精确匹配
      </el-radio-button>
    </el-radio-group>
    <el-dialog
      v-model="library"
      destroy-on-close
      title="CPV 品类库"
      width="min(1120px, 96vw)"
      top="5vh"
      :append-to-body="!fullscreen"
    >
      <el-input v-model="search" clearable placeholder="输入中文、英文或编码，如 灭火器 / fire extinguishers / 35111300" />
      <div class="trail">
        <el-button link type="primary" @click="browse()">
          全部品类（{{ tree.map.size.toLocaleString() }}）
        </el-button>
        <template v-for="item in trail" :key="item.code">
          › <el-button link @click="browse(item)">
            {{ name(item) }}
          </el-button>
        </template>
        <span v-if="search">· 匹配 {{ list.length }} 项</span>
      </div>
      <p>点击名称展开下级。国家数和最近采购日期含下级，均按当前筛选统计。未收录中文译名的条目保留英文原名。</p>
      <el-table
        :data="pageRows"
        height="48vh"
        stripe
        empty-text="没有匹配品类，可尝试其他关键词"
        row-key="code"
        :tree-props="{ children: 'unused' }"
      >
        <el-table-column label="CPV 编码" width="106" prop="code" />
        <el-table-column label="中文名称 / English" min-width="210">
          <template #default="{ row }">
            <button v-if="row.children.length" class="branch" @click="browse(row)">
              {{ row.zh || row.en }} ›
            </button>
            <strong v-else>{{ row.zh || row.en }}</strong>
            <div v-if="row.zh">
              {{ row.en }}
            </div>
            <small v-if="search">{{ row.path }}</small>
          </template>
        </el-table-column>
        <el-table-column prop="direct" label="本级" width="74" align="right" />
        <el-table-column prop="total" label="含下级" width="86" align="right" />
        <el-table-column label="国家数" width="76" align="right">
          <template #default="{ row }">
            {{ row.countries.size }}
          </template>
        </el-table-column>
        <el-table-column label="最近采购" width="114">
          <template #default="{ row }">
            {{ row.latest || '—' }}
          </template>
        </el-table-column>
        <el-table-column width="72" fixed="right">
          <template #default="{ row }">
            <el-button link :type="draft.includes(row.code) ? 'danger' : 'primary'" :disabled="draft.length >= 20 && !draft.includes(row.code)" @click="toggle(row.code)">
              {{ draft.includes(row.code) ? '移除' : '选用' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="bottom">
        <el-pagination
          v-model:current-page="page"
          size="small"
          layout="prev,pager,next"
          :page-size="40"
          :total="list.length"
          :pager-count="5"
        />
        <el-button link @click="draft = []">
          清空
        </el-button>
        <el-button type="primary" @click="codes = [...draft]; library = false">
          应用已选（{{ draft.length }}/20）
        </el-button>
      </div>
    </el-dialog>
  </div>
</template>
<script setup lang="ts">
import type { CascaderOption, CascaderProps } from 'element-plus'
import { computed, markRaw, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { findCpv, type CpvNode, type buildCpvTree } from '@/api/growth/board-cpv'

const props = defineProps<{ tree: ReturnType<typeof buildCpvTree>, fullscreen: boolean }>()
const codes = defineModel<string[]>('codes', { required: true })
const match = defineModel<'tree' | 'exact'>('match', { required: true })
const exact = computed(() => match.value === 'exact')
const name = (item: CpvNode) => item.zh || item.en || item.code
// 目录结构只随字典变化。刷新统计时保持展开路径，避免重建数千个级联节点。
const catalog = computed(() => props.tree.entries)
const options = computed(() => {
  const nodes = new Map<string, CascaderOption>()
  const roots: CascaderOption[] = []
  for (const item of catalog.value) {
    const text = item.zh || item.en || item.code
    nodes.set(item.code, {
      value: item.code, label: item.code + ' · ' + text, name: text, en: item.en,
      title: [item.code, item.zh, item.en].filter(Boolean).join(' · '),
    })
  }
  for (const item of catalog.value) {
    const node = nodes.get(item.code)!
    const parentNode = item.parent && nodes.get(item.parent)
    if (parentNode) {
      parentNode.children ??= []
      parentNode.children.push(node)
    } else roots.push(node)
  }
  return markRaw(roots)
})
const config: CascaderProps = {
  multiple: true,
  checkStrictly: true,
  emitPath: false,
  checkOnClickLeaf: true,
  disabled: data => codes.value.length >= 20 && !codes.value.includes(String(data.value)),
}
function count(code: unknown) {
  const node = props.tree.map.get(String(code))
  return (exact.value ? node?.direct : node?.total)?.toLocaleString()
}
let results = new Set<string>()
function prepareSearch(input: string) {
  const key = input.trim().normalize('NFKC').toLowerCase()
  const found = findCpv(props.tree, input)
  // 级联面板按目录顺序展示。完整名称只列出同名节点及匹配的下级，避免配件挤在主类前。
  const named = found.filter(item => key && (item.zh === key || item.en.toLowerCase() === key))
  const relevant = named.length
    ? found.filter(item => named.some(root => item === root || item.path.startsWith(root.path + ' › ')))
    : found
  results = new Set(relevant.slice(0, 100).map(item => item.code))
  return true
}
const matches = (node: { value: unknown }) => results.has(String(node.value))
const hint = ref<HTMLElement>()
// 列数由弹层宽度决定。只平移菜单列，避免组件恢复焦点时将整个面板滚回首列。
const offset = ref(0)
const last = ref(0)
const overflow = computed(() => last.value > 0)
const canBack = computed(() => offset.value > 0)
const canForward = computed(() => offset.value < last.value)
let panel: HTMLElement | null = null
function move(direction: number) {
  offset.value = Math.max(0, Math.min(last.value, offset.value + direction))
  panel?.style.setProperty('--cpv-offset', String(offset.value))
}
async function revealChildren() {
  await nextTick()
  if (!panel) return
  const width = panel.firstElementChild?.getBoundingClientRect().width
  if (!width) return
  last.value = Math.max(0, panel.children.length - Math.round(panel.clientWidth / width))
  move(last.value)
}
function detach() {
  window.removeEventListener('resize', revealChildren)
  panel = null
}
async function onVisible(open: boolean) {
  detach()
  if (!open) return
  await nextTick()
  panel = hint.value?.closest('.cpv-cascade')?.querySelector<HTMLElement>('.el-cascader-panel') ?? null
  window.addEventListener('resize', revealChildren)
  void revealChildren()
}
onBeforeUnmount(detach)
const library = ref(false)
const draft = ref<string[]>([])
const search = ref('')
const parent = ref('')
const page = ref(1)
const trail = computed(() => {
  const path: CpvNode[] = []
  let item = props.tree.map.get(parent.value)
  while (item) {
    path.unshift(item)
    item = props.tree.map.get(item.parent ?? '')
  }
  return path
})
const list = computed(() => search.value ? findCpv(props.tree, search.value) : props.tree.map.get(parent.value)?.children ?? props.tree.roots)
const pageRows = computed(() => list.value.slice((page.value - 1) * 40, page.value * 40))
watch(search, () => { page.value = 1 })
function browse(node?: CpvNode) {
  search.value = ''
  parent.value = node?.code ?? ''
  page.value = 1
}
function openLibrary() {
  browse()
  draft.value = [...codes.value]
  library.value = true
}
function toggle(code: string) {
  draft.value = draft.value.includes(code) ? draft.value.filter(c => c !== code) : [...draft.value, code]
}
</script>
<style scoped>
.cpv :deep(.el-cascader .el-tag) {
  --el-tag-bg-color: var(--n1-board-accent-bg);
  --el-tag-border-color: var(--n1-board-border);
  --el-tag-text-color: var(--n1-board-text-1);
  color: var(--n1-board-text-1);
}
.cpv :deep(.el-tag .el-tag__close) { color:var(--n1-board-text-2); }

.cpv, .trail, .bottom { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.cpv { flex:1 1 455px; min-width:0; }
.cpv > .el-cascader { flex:1 1 235px; min-width:0; }
.trail, .bottom { margin-top:12px; }
.bottom .el-pagination { margin-right:auto; }
.branch { padding:0; border:0; background:none; font:inherit; font-weight:600; color:var(--el-color-primary); cursor:pointer; }
small { color:var(--el-text-color-secondary); }
</style>

<style>
.cpv-cascade.el-popper {
  --cpv-width: min(264px, calc((100vw - 32px) / 2));
  --cpv-columns: 2;
  --el-bg-color-overlay: var(--n1-board-panel);
  --el-text-color-regular: var(--n1-board-text-1);
  --el-text-color-placeholder: var(--n1-board-text-2);
  --el-border-color-light: var(--n1-board-border);
  --el-border-color-lighter: var(--n1-board-border);
  --el-fill-color-light: var(--n1-board-fill);
  --el-color-primary: var(--n1-board-accent);
  max-width: calc(100vw - 24px);
}
@media (min-width: 830px) { .cpv-cascade.el-popper { --cpv-columns: 3; } }
@media (min-width: 1100px) { .cpv-cascade.el-popper { --cpv-columns: 4; } }
@media (min-width: 1620px) { .cpv-cascade.el-popper { --cpv-columns: 6; } }
.cpv-cascade .el-cascader-panel {
  max-width: calc(var(--cpv-width) * var(--cpv-columns));
  overflow: clip;
}
.cpv-cascade .el-cascader-menu { flex: 0 0 var(--cpv-width); min-width: 0; transform: translateX(calc(-100% * var(--cpv-offset, 0))); }
.cpv-cascade .el-cascader-node, .cpv-cascade .el-cascader__suggestion-item { height: 46px; padding-inline: 12px; }
.cpv-cascade .el-cascader-node__label { min-width: 0; padding-right: 14px; }
.cpv-cascade .el-cascader__suggestion-panel { width: min(430px, calc(100vw - 26px)) !important; }
.cpv-cascade .cascade-nav { display: flex; gap: 6px; }
.cpv-cascade .cascade-nav button {
  background: var(--n1-board-fill); color: var(--n1-board-text-1); border: 1px solid var(--n1-board-border);
  border-radius: 4px; width: 28px; line-height: 22px; font-size: 18px; cursor: pointer;
}
.cpv-cascade .cascade-nav button:disabled { opacity: .4; cursor: default; }
.cpv-cascade .cascade-hint { display:flex; align-items:center; justify-content:space-between; gap:10px; font-size: 12px; color: var(--n1-board-text-2); padding: 6px; }
.cpv-cascade .cascade-row { display: flex; gap: 8px; align-items: center; width: 100%; min-width: 0; line-height: 1.45; }
.cpv-cascade .cascade-name { flex: 1; min-width: 0; }
.cpv-cascade .cascade-name > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cpv-cascade .cascade-name small { color: var(--n1-board-text-2); font-size: 11px; font-weight: normal; }
.cpv-cascade .cascade-count { font-size: 12px; color: var(--n1-board-accent); }
</style>
