import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'

import { InMemorySlidingWindowCounter, MAX_TRACKED_KEYS } from './sliding-window-counter'

describe('InMemorySlidingWindowCounter', () => {
  let counter: InMemorySlidingWindowCounter

  beforeEach(() => {
    counter = new InMemorySlidingWindowCounter()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('窗口内请求未达上限应放行，达到上限应拒绝', () => {
    expect(counter.tryAcquire('k1', 2, 1000)).toBe(true)
    expect(counter.tryAcquire('k1', 2, 1000)).toBe(true)
    expect(counter.tryAcquire('k1', 2, 1000)).toBe(false)
    expect(counter.tryAcquire('k2', 2, 1000)).toBe(true)
  })

  it('过期命中滑出窗口后应恢复放行（边界年龄仍计入）', () => {
    jest.useFakeTimers()
    jest.setSystemTime(10_000)

    expect(counter.tryAcquire('k1', 1, 1000)).toBe(true)
    // 恰好满 1000ms 时 windowStart = 10_000，ts >= windowStart 仍保留计数（从严方向）
    jest.setSystemTime(11_000)
    expect(counter.tryAcquire('k1', 1, 1000)).toBe(false)

    // 超过窗口后滑出
    jest.setSystemTime(11_001)
    expect(counter.tryAcquire('k1', 1, 1000)).toBe(true)
  })

  it('跟踪 key 超过上限时应驱逐最早写入的 key', () => {
    for (let i = 0; i <= MAX_TRACKED_KEYS; i++)
      counter.tryAcquire(`key-${i}`, 1, 60_000)

    // key-0 已被驱逐，再次请求应放行
    expect(counter.tryAcquire('key-0', 1, 60_000)).toBe(true)
  })
})
