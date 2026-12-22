import { flushPromises, enableAutoUnmount, mount } from '@vue/test-utils'
import type { EChartsCoreOption } from 'echarts/core'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, watch } from 'vue'

import { echarts } from '@/views/growth/board/echarts-setup'

import { useBoardChart } from './use-board-chart'

vi.mock('@/views/growth/board/echarts-setup', () => ({
  echarts: { init: vi.fn() },
}))

/** mock 图表实例：getDom 记录归属节点，供 disposeStaleChart 校验实例归属 */
interface FakeChart {
  dom: HTMLElement
  getDom: () => HTMLElement
  setOption: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
  resize: ReturnType<typeof vi.fn>
}

const charts: FakeChart[] = []

/** 空态 v-if / 图表 v-else 分支的最小挂载壳（与五个图卡同构：props 深度 watch 触发 refresh） */
const Harness = defineComponent({
  props: {
    empty: { type: Boolean, default: false },
    version: { type: Number, default: 0 },
  },
  setup(props) {
    const { bindEl, refresh } = useBoardChart(() => ({ series: [], version: props.version }) as EChartsCoreOption)
    watch(() => props.version, () => refresh())
    return () => h('div', [
      props.empty
        ? h('div', { key: 'empty', class: 'empty' }, '空')
        : h('div', { key: 'chart', class: 'chart', ref: bindEl }),
    ])
  },
})

enableAutoUnmount(afterEach)

describe('获客看板图表挂载 composable', () => {
  beforeEach(() => {
    charts.length = 0
    vi.mocked(echarts.init).mockReset()
    vi.mocked(echarts.init).mockImplementation(((el: HTMLElement) => {
      const chart: FakeChart = {
        dom: el,
        getDom: () => el,
        setOption: vi.fn(),
        dispose: vi.fn(),
        resize: vi.fn(),
      }
      charts.push(chart)
      return chart
    }) as unknown as typeof echarts.init)
  })

  it('空态容器重挂后重建实例并渲染到新容器：旧实例 dispose，setOption 不落已脱离 DOM 的死节点', async () => {
    const wrapper = mount(Harness, { global: { plugins: [createPinia()] } })
    await flushPromises()
    expect(charts).toHaveLength(1)
    const first = charts[0]
    expect(first.setOption).toHaveBeenCalled()

    // 数据转空（如时间窗切到全零窗口）：图卡容器卸载，旧实例随即销毁
    await wrapper.setProps({ empty: true })
    await flushPromises()
    expect(first.dispose).toHaveBeenCalledTimes(1)

    // 数据恢复：新容器挂载，重建实例并渲染到新节点（而非向死实例 setOption 后永久空白）
    await wrapper.setProps({ empty: false })
    await flushPromises()
    expect(charts).toHaveLength(2)
    const second = charts[1]
    expect(second.dom).not.toBe(first.dom)
    expect(second.setOption).toHaveBeenCalled()
    expect(wrapper.find('.chart').exists()).toBe(true)
  })

  it('容器未变化时 refresh 复用既有实例：不重复 init、不销毁，setOption 正常重渲染', async () => {
    const wrapper = mount(Harness, { global: { plugins: [createPinia()] } })
    await flushPromises()
    const first = charts[0]
    const callsBefore = first.setOption.mock.calls.length

    // 数据更新（容器不变）：refresh 复用既有实例全量重渲染
    await wrapper.setProps({ version: 1 })
    await flushPromises()
    expect(charts).toHaveLength(1)
    expect(first.dispose).not.toHaveBeenCalled()
    expect(first.setOption.mock.calls.length).toBeGreaterThan(callsBefore)
  })
})
