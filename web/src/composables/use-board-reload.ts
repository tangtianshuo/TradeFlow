/*
 * 作者: Void
 * 创建: 2026-12-21
 *
 * 描述: 获客看板全量重查状态机：首载期间筛选变更为待处理标记（完成即补查，radio 选中态与数据窗口不失配）、
 * 并发重查引用计数管理 refreshing 遮罩（先完成者不提前熄灭）、同步状态随每次重查刷新
 * （同步完成后「同步中」徽标与「立即同步」禁用即时解除，不必离开页面重进）
 */
import { ref } from 'vue'

/** 单次重查的加载器集合（overview + feed + 同步状态；各自内部处理异常，不会 reject） */
export interface BoardReloadLoaders {
  loadOverview: () => Promise<void>
  loadFeed: () => Promise<void>
  loadSyncStatus: () => Promise<void>
}

export function useBoardReload(loaders: BoardReloadLoaders) {
  const firstLoading = ref(true)
  const refreshing = ref(false)
  /** 首载期间发生的筛选变更：完成首载后补查一次（不静默丢弃） */
  let pendingReload = false
  /** 并发重查引用计数：全部完成才熄灭 refreshing 遮罩 */
  let refreshingCount = 0

  /** 全量重查（overview + feed + 同步状态；immediateFirst 仅首查通道语义，常规通道恒传 false 计入遮罩） */
  async function reload(immediateFirst = true): Promise<void> {
    if (firstLoading.value) {
      pendingReload = true
      return
    }
    if (!immediateFirst) {
      refreshingCount += 1
      refreshing.value = true
    }
    try {
      await Promise.all([loaders.loadOverview(), loaders.loadFeed(), loaders.loadSyncStatus()])
    }
    finally {
      if (!immediateFirst) {
        refreshingCount -= 1
        if (refreshingCount <= 0) {
          refreshingCount = 0
          refreshing.value = false
        }
      }
    }
  }

  /** 首载完成：解除 firstLoading，若有首载期间被合并的筛选变更立即补查 */
  async function finishFirstLoad(): Promise<void> {
    firstLoading.value = false
    if (pendingReload) {
      pendingReload = false
      await reload(false)
    }
  }

  return { firstLoading, refreshing, reload, finishFirstLoad }
}
