/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 限流守卫：@RateLimit 挂载的接口按路由/前缀 + 客户端 IP 滑动窗口限流，超限抛出 HTTP 429
 */
import { HttpException, Inject, Injectable } from '@nestjs/common'
import type { CanActivate, ExecutionContext } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'

import { RATE_LIMIT_METADATA } from './rate-limit.decorator'
import type { RateLimitOptions } from './rate-limit.decorator'
import { RATE_LIMIT_COUNTER } from './sliding-window-counter'
import type { SlidingWindowCounter } from './sliding-window-counter'
import { getClientIp } from '../utils/client-info'

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
    @Inject(RATE_LIMIT_COUNTER) private readonly counter: SlidingWindowCounter,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_METADATA, [
      context.getHandler(),
      context.getClass(),
    ])
    if (!options)
      return true

    const request = context.switchToHttp().getRequest<Request>()
    const ip = getClientIp(request) ?? 'unknown'
    const limit = options.limit ?? this.configService.get<number>('rateLimit.limit') ?? 60
    const windowMs = options.windowMs ?? this.configService.get<number>('rateLimit.windowMs') ?? 60_000

    const key = this.buildKey(request, ip, options)
    if (!this.counter.tryAcquire(key, limit, windowMs))
      throw new HttpException('请求过于频繁，请稍后再试', 429)

    return true
  }

  private buildKey(request: Request, ip: string, options: RateLimitOptions): string {
    if (options.keyBy === 'ip')
      return options.keyPrefix ? `${options.keyPrefix}:ip:${ip}` : `ip:${ip}`

    const routeKey = options.keyPrefix ?? `${request.method}:${request.baseUrl}${request.path}`
    return `${routeKey}:${ip}`
  }
}
