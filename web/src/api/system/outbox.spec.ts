import { describe, expect, it } from 'vitest'

import {
  OUTBOX_TASK_STATUS,
  canCancelOutboxTask,
  canReplayOutboxTask,
  getOutboxStatusMeta,
} from '@/api/system/outbox'
import { ROLE_DATA_SCOPE, getDataScopeMeta } from '@/api/system/role'

describe('Outbox 任务状态与操作边界', () => {
  it('仅 DEAD 与 UNKNOWN 允许重放', () => {
    expect(canReplayOutboxTask(OUTBOX_TASK_STATUS.DEAD)).toBe(true)
    expect(canReplayOutboxTask(OUTBOX_TASK_STATUS.UNKNOWN)).toBe(true)
    expect(canReplayOutboxTask(OUTBOX_TASK_STATUS.PENDING)).toBe(false)
    expect(canReplayOutboxTask(OUTBOX_TASK_STATUS.PROCESSING)).toBe(false)
    expect(canReplayOutboxTask(OUTBOX_TASK_STATUS.SUCCEEDED)).toBe(false)
    expect(canReplayOutboxTask(OUTBOX_TASK_STATUS.CANCELLED)).toBe(false)
  })

  it('仅 PENDING、UNKNOWN、DEAD 允许取消', () => {
    expect(canCancelOutboxTask(OUTBOX_TASK_STATUS.PENDING)).toBe(true)
    expect(canCancelOutboxTask(OUTBOX_TASK_STATUS.UNKNOWN)).toBe(true)
    expect(canCancelOutboxTask(OUTBOX_TASK_STATUS.DEAD)).toBe(true)
    expect(canCancelOutboxTask(OUTBOX_TASK_STATUS.PROCESSING)).toBe(false)
    expect(canCancelOutboxTask(OUTBOX_TASK_STATUS.SUCCEEDED)).toBe(false)
    expect(canCancelOutboxTask(OUTBOX_TASK_STATUS.CANCELLED)).toBe(false)
  })

  it('状态元数据应覆盖全部枚举与未知值兜底', () => {
    expect(getOutboxStatusMeta(OUTBOX_TASK_STATUS.UNKNOWN)).toEqual({
      label: '结果未知',
      tagType: 'warning',
    })
    expect(getOutboxStatusMeta(OUTBOX_TASK_STATUS.DEAD)).toEqual({
      label: '死信队列',
      tagType: 'danger',
    })
    expect(getOutboxStatusMeta(99)).toEqual({ label: '未知(99)', tagType: 'info' })
  })
})

describe('角色数据范围展示元数据', () => {
  it('应准确映射 0..3 四档范围及未知值兜底', () => {
    expect(getDataScopeMeta(ROLE_DATA_SCOPE.ALL).label).toBe('全部数据')
    expect(getDataScopeMeta(ROLE_DATA_SCOPE.SITE).label).toBe('按授权站点')
    expect(getDataScopeMeta(ROLE_DATA_SCOPE.TEAM).label).toBe('按团队')
    expect(getDataScopeMeta(ROLE_DATA_SCOPE.SELF).label).toBe('仅本人')
    expect(getDataScopeMeta(undefined)).toEqual({ label: '-', tagType: 'info' })
    expect(getDataScopeMeta(8)).toEqual({ label: '未知(8)', tagType: 'info' })
  })
})
