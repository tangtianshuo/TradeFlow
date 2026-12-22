import { describe, expect, it, vi } from 'vitest'

import { useBoardReload } from './use-board-reload'

function makeLoaders() {
  return {
    loadOverview: vi.fn(async () => {}),
    loadFeed: vi.fn(async () => {}),
    loadSyncStatus: vi.fn(async () => {}),
  }
}

describe('获客看板全量重查状态机', () => {
  it('首载期间的 reload 不丢弃：记为待处理，finishFirstLoad 后立即补查', async () => {
    const loaders = makeLoaders()
    const { firstLoading, refreshing, reload, finishFirstLoad } = useBoardReload(loaders)

    // 首载进行中筛选变更触发 reload：不执行查询、不进遮罩，只记待处理
    await reload(false)
    expect(loaders.loadOverview).not.toHaveBeenCalled()
    expect(refreshing.value).toBe(false)

    await finishFirstLoad()
    expect(firstLoading.value).toBe(false)
    expect(loaders.loadOverview).toHaveBeenCalledTimes(1)
    expect(refreshing.value).toBe(false)
  })

  it('重查并入同步状态查询：每次 reload 三通道齐查，同步完成后徽标可即时解除', async () => {
    const loaders = makeLoaders()
    const { reload, finishFirstLoad } = useBoardReload(loaders)
    await finishFirstLoad()

    await reload(false)
    expect(loaders.loadOverview).toHaveBeenCalledTimes(1)
    expect(loaders.loadFeed).toHaveBeenCalledTimes(1)
    expect(loaders.loadSyncStatus).toHaveBeenCalledTimes(1)
  })

  it('并发 reload 引用计数：先完成者不熄灭 refreshing 遮罩，全部完成才清除', async () => {
    let resolveA!: () => void
    const a = new Promise<void>(resolve => (resolveA = resolve))
    let resolveB!: () => void
    const b = new Promise<void>(resolve => (resolveB = resolve))
    const loaders = {
      loadOverview: vi.fn<() => Promise<void>>().mockImplementationOnce(() => a).mockImplementationOnce(() => b),
      loadFeed: vi.fn(async () => {}),
      loadSyncStatus: vi.fn(async () => {}),
    }
    const { refreshing, reload, finishFirstLoad } = useBoardReload(loaders)
    await finishFirstLoad()

    const first = reload(false)
    expect(refreshing.value).toBe(true)
    const second = reload(false)

    resolveA()
    await first
    // 慢请求（second）仍在飞行，遮罩不提前消失
    expect(refreshing.value).toBe(true)

    resolveB()
    await second
    expect(refreshing.value).toBe(false)
  })
})
