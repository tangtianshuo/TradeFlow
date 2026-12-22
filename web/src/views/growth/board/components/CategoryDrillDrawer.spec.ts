import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, expect, it, vi } from 'vitest'

import type { BoardDrillVO } from '@/api/growth/board'
import { getBoardDrillApi } from '@/api/growth/board'

import CategoryDrillDrawer from './CategoryDrillDrawer.vue'

vi.mock('@/api/growth/board', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/growth/board')>()
  return { ...actual, getBoardDrillApi: vi.fn() }
})

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

/** 抽屉内容 stub：N1Table 渲染买方名行，供数据归属断言 */
const N1TableStub = {
  props: ['columns', 'data'],
  template: '<div class="n1table-stub"><span v-for="r in data" :key="r.id" class="row-buyer">{{ r.buyerName }}</span></div>',
}

function mountDrawer() {
  return mount(CategoryDrillDrawer, {
    props: { modelValue: false, title: 'A 维度' },
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElDrawer: { template: '<div class="drawer-stub"><slot /><slot name="footer" /></div>' },
        N1Table: N1TableStub,
      },
    },
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

function drillVo(buyerName: string, snapshotTotal: number): BoardDrillVO {
  return {
    meta: { attribution: '署名', license: [], snapshotVersion: null },
    pagination: { cursor: null, hasMore: false, pageSize: 20 },
    snapshotTotal,
    list: [{
      id: `p-${buyerName}`,
      ocid: 'ocds-1',
      title: '标题',
      buyerName,
      stage: 'tender',
      processDate: 1766000000000,
      amount: null,
      currency: null,
      mainScheme: 'CPV',
      mainCode: '33190000',
      sourceCode: null,
      sourceLabel: null,
      sourceUrl: null,
    }],
    notices: [],
  }
}

it('慢维度响应后返回不覆盖新维度数据：序号守卫丢弃旧响应', async () => {
  const a = deferred<BoardDrillVO>()
  const b = deferred<BoardDrillVO>()
  vi.mocked(getBoardDrillApi)
    .mockReturnValueOnce(a.promise)
    .mockReturnValueOnce(b.promise)
  const wrapper = mountDrawer()

  // 打开维度 A（请求 A 慢）→ 关闭 → 打开维度 B（请求 B 先回）
  await wrapper.setProps({ modelValue: true })
  await flushPromises()
  await wrapper.setProps({ modelValue: false })
  await wrapper.setProps({ title: 'B 维度', modelValue: true })
  await flushPromises()

  b.resolve(drillVo('买方B', 222))
  await flushPromises()
  expect(wrapper.findAll('.row-buyer').map(node => node.text())).toEqual(['买方B'])
  expect(wrapper.get('.drill__scope').text()).toContain('222')

  // 请求 A 后返回：整体丢弃，不覆盖 B 维度的明细行与区头计数
  a.resolve(drillVo('买方A', 111))
  await flushPromises()
  expect(wrapper.findAll('.row-buyer').map(node => node.text())).toEqual(['买方B'])
  expect(wrapper.get('.drill__scope').text()).toContain('222')
  expect(wrapper.get('.drill__scope').text()).not.toContain('111')
})
