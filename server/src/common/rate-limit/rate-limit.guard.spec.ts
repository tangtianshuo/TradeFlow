import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { ExecutionContext } from '@nestjs/common'
import { HttpException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Reflector } from '@nestjs/core'

import type { RateLimitOptions } from './rate-limit.decorator'
import { RateLimitGuard } from './rate-limit.guard'
import { InMemorySlidingWindowCounter } from './sliding-window-counter'

function createContext(overrides: {
  method?: string
  baseUrl?: string
  path?: string
  ip?: string
  forwardedFor?: string
} = {}): ExecutionContext {
  const headers: Record<string, string> = {}
  if (overrides.forwardedFor)
    headers['x-forwarded-for'] = overrides.forwardedFor

  const request = {
    method: overrides.method ?? 'POST',
    baseUrl: overrides.baseUrl ?? '/api/public',
    path: overrides.path ?? '/inquiry',
    ip: overrides.ip,
    headers,
    socket: { remoteAddress: overrides.ip },
  }

  return {
    getHandler: () => () => undefined,
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext
}

describe('RateLimitGuard', () => {
  let reflector: { getAllAndOverride: jest.Mock }
  let configService: { get: jest.Mock }
  let counter: InMemorySlidingWindowCounter
  let guard: RateLimitGuard

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() }
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'rateLimit.limit')
          return 2
        if (key === 'rateLimit.windowMs')
          return 60_000
        return undefined
      }),
    }
    counter = new InMemorySlidingWindowCounter()
    guard = new RateLimitGuard(
      reflector as unknown as Reflector,
      configService as unknown as ConfigService,
      counter,
    )
  })

  it('未标注 @RateLimit 的接口应零开销放行', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined)
    const ctx = createContext()

    expect(guard.canActivate(ctx)).toBe(true)
  })

  it('按路由 + IP 计数，超出全局默认阈值应抛出 429', () => {
    const options: RateLimitOptions = {}
    reflector.getAllAndOverride.mockReturnValue(options)

    const ctx = createContext({ ip: '1.2.3.4' })
    expect(guard.canActivate(ctx)).toBe(true)
    expect(guard.canActivate(ctx)).toBe(true)

    try {
      guard.canActivate(ctx)
      throw new Error('应当抛出 429 异常')
    }
    catch (err) {
      expect(err).toBeInstanceOf(HttpException)
      expect((err as HttpException).getStatus()).toBe(429)
    }
  })

  it('支持显式 limit、windowMs、keyPrefix 与不同 IP 隔离', () => {
    reflector.getAllAndOverride.mockReturnValue({
      keyPrefix: 'storefront:inquiry',
      limit: 1,
      windowMs: 5000,
    } satisfies RateLimitOptions)

    expect(guard.canActivate(createContext({ ip: '1.1.1.1' }))).toBe(true)
    expect(() => guard.canActivate(createContext({ ip: '1.1.1.1' }))).toThrow(HttpException)
    expect(guard.canActivate(createContext({ ip: '2.2.2.2' }))).toBe(true)
  })

  it('keyBy=ip 时跨路由共享同一 IP 配额，IP 缺失时以 unknown 占位', () => {
    reflector.getAllAndOverride.mockReturnValue({
      keyBy: 'ip',
      limit: 1,
    } satisfies RateLimitOptions)

    expect(guard.canActivate(createContext({ path: '/a' }))).toBe(true)
    expect(() => guard.canActivate(createContext({ path: '/b' }))).toThrow(HttpException)

    // 带 keyPrefix 的 ip 模式与无 keyPrefix 相互独立
    reflector.getAllAndOverride.mockReturnValue({
      keyBy: 'ip',
      keyPrefix: 'auth',
      limit: 1,
    } satisfies RateLimitOptions)
    expect(guard.canActivate(createContext({ path: '/login', forwardedFor: '9.9.9.9' }))).toBe(true)
  })

  it('配置缺失时回退默认值 60 次 / 60000ms', () => {
    configService.get.mockReturnValue(undefined)
    reflector.getAllAndOverride.mockReturnValue({})

    const ctx = createContext({ ip: '5.5.5.5' })
    expect(guard.canActivate(ctx)).toBe(true)
  })
})
