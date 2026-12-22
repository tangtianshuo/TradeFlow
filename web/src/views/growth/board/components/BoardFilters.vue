<template>
  <section class="filters" aria-label="采购筛选">
    <CpvPicker v-model:codes="codes" v-model:match="match" :tree="tree" :fullscreen="fullscreen" />
    <el-select
      v-model="country"
      class="market"
      filterable
      clearable
      default-first-option
      aria-label="国家"
      placeholder="全部国家 / Country"
      :teleported="!fullscreen"
      popper-class="board-popper"
      @change="sources = []"
    >
      <el-option v-for="market in markets" :key="market.code" :label="market.label" :value="market.code" />
    </el-select>
    <el-select
      v-model="sources"
      class="source"
      multiple
      collapse-tags
      collapse-tags-tooltip
      clearable
      aria-label="来源"
      placeholder="全部来源"
      :teleported="!fullscreen"
      popper-class="board-popper"
    >
      <el-option v-for="key in available" :key="key" :label="BOARD_SOURCE_LABELS[key].label" :value="key" />
    </el-select>
    <el-radio-group :model-value="range?.length ? 0 : months" aria-label="快捷月份">
      <el-radio-button v-for="n in presets" :key="n" :value="n" @click="months = n; range = null">
        近 {{ n }} 月
      </el-radio-button>
    </el-radio-group>
    <el-date-picker
      v-model="range"
      class="period"
      type="monthrange"
      value-format="YYYY-MM"
      format="YYYY-MM"
      start-placeholder="开始月份"
      end-placeholder="结束月份"
      range-separator="至"
      :disabled-date="disabledMonth"
      :teleported="!fullscreen"
    />
    <el-button link type="primary" @click="reset">
      重置
    </el-button>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { BOARD_SOURCE_LABELS, type BoardMetaVO } from '@/api/growth/board'
import type { buildCpvTree } from '@/api/growth/board-cpv'

import CpvPicker from './CpvPicker.vue'

const props = defineProps<{ tree: ReturnType<typeof buildCpvTree>, meta?: BoardMetaVO, fullscreen: boolean }>()
const codes = defineModel<string[]>('codes', { required: true })
const match = defineModel<'tree' | 'exact'>('match', { required: true })
const country = defineModel<string>('country')
const sources = defineModel<string[]>('sources', { required: true })
const months = defineModel<3 | 6 | 12>('months', { required: true })
const range = defineModel<string[] | null>('range')
const presets = [3, 6, 12] as const
const markets = [
  { code: 'GB', label: '英国 United Kingdom · GB / UK' },
  { code: 'DE', label: '德国 Germany · DE' },
]
const available = computed(() => Object.keys(BOARD_SOURCE_LABELS).filter(key =>
  markets.some(m => (!country.value || m.code === country.value) && m.code === BOARD_SOURCE_LABELS[key].countryLabel)))
function disabledMonth(date: Date) {
  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  return key < (props.meta?.availableFrom?.slice(0, 7) ?? '') || key > (props.meta?.availableTo?.slice(0, 7) ?? '9999-12')
}
function reset() {
  codes.value = []
  match.value = 'tree'
  country.value = undefined
  sources.value = []
  months.value = 12
  range.value = null
}
</script>

<style scoped>
.filters { display: flex; align-items: center; gap: 8px; min-width: 0; }
.filters { flex-wrap: wrap; gap: 10px; }

.market { flex: 1 1 195px; }
.source { flex: 1 1 156px; }
.filters :deep(.period) { flex: 1 1 230px; width: 230px; min-width: 0; }
.filters :deep(.el-radio-button__inner) { padding-inline: 10px; }
</style>
