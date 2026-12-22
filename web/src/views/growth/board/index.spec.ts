import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElMessage } from 'element-plus'
import { afterEach, expect, it, vi } from 'vitest'

import { getBoardOverviewApi, triggerBoardSyncApi, type BoardOverviewVO } from '@/api/growth/board'

import GrowthBoard from './index.vue'

vi.mock('@/api/http', () => ({ isRequestCancel: () => false }))
vi.mock('@/api/growth/board', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/growth/board')>(),
  getBoardCategoriesApi: async () => [],
  getBoardOverviewApi: vi.fn(),
  triggerBoardSyncApi: vi.fn(),
  getBoardSyncStatusApi: async () => ({ configured: true, sources: [], attribution: '同步来源署名' }),
  getBoardDrillApi: async () => ({ list: Array.from({ length: 20 }, (_, id) => ({ id })), snapshotTotal: null }),
}))

enableAutoUnmount(afterEach)
afterEach(() => vi.resetAllMocks())

function openBoard() {
  return mount(GrowthBoard, {
    global: {
      plugins: [ElementPlus],
      directives: { hasPermi: () => {} },
      stubs: {
        CategoryDrillDrawer: true, N1Table: true, BoardKpi: true, BoardTrend: true,
        BoardHealth: true, BoardCategoryRank: true, BoardHeatmap: true, BoardBuyerTop: true, BoardCurrency: true,
      },
    },
  })
}

const overview = { meta: { sources: [], dataStatus: 'ok', attribution: '快照来源署名' } } as unknown as BoardOverviewVO

it('总览失败仍展示动态与署名，重试成功后恢复图卡', async () => {
  vi.mocked(getBoardOverviewApi).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(overview)
  const board = openBoard()
  await flushPromises()
  expect(board.text()).toContain('市场概览加载失败')
  expect(board.text()).toContain('同步来源署名')
  expect(board.get('.board-feed__total').text()).toBe('显示最新 20 条')
  expect(board.get('n1-table-stub').attributes('height')).toBe('358')
  await board.get('.board-summary-state button').trigger('click')
  await flushPromises()
  expect(board.find('.board-summary-state').exists()).toBe(false)
  expect(board.get('.board-charts').element.children).toHaveLength(6)
  expect(board.text()).toContain('快照来源署名')
})

it('刷新失败保留图卡并提示旧数据', async () => {
  vi.mocked(getBoardOverviewApi).mockResolvedValueOnce(overview).mockRejectedValueOnce(new Error())
  const board = openBoard()
  await flushPromises()
  await board.get('[title="手动刷新"]').trigger('click')
  await flushPromises()
  expect(board.get('[role="alert"]').text()).toContain('当前显示上次加载的数据')
  expect(board.find('.board-charts').exists()).toBe(true)
})

it('未生成快照时仍保留独立返回的采购明细', async () => {
  vi.mocked(getBoardOverviewApi).mockResolvedValueOnce({
    ...overview, meta: { ...overview.meta, dataStatus: 'never_synced' },
  })
  const board = openBoard()
  await flushPromises()
  expect(board.text()).toContain('暂无市场概览快照')
  expect(board.find('n1-table-stub').exists()).toBe(true)
  expect(board.find('.board-charts').exists()).toBe(false)
})

it('手动重试展示重新排队回执，不再提示当日重复', async () => {
  const success = vi.spyOn(ElMessage, 'success')
  vi.mocked(getBoardOverviewApi).mockResolvedValue(overview)
  vi.mocked(triggerBoardSyncApi).mockResolvedValueOnce({ tasks: [{
    taskId: 'old', sourceCode: 'ALL', syncKind: 'awards', idempotencyKey: 'day', deduplicated: false, state: 'retried',
  }] })
  const board = openBoard()
  await flushPromises()
  await board.get('[data-testid="sync-button"]').trigger('click')
  await flushPromises()
  expect(success).toHaveBeenCalledWith('失败任务已重新排队')
  success.mockRestore()
  ElMessage.closeAll()
})
