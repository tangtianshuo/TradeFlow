/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 限流注解：公开接口（独立站表单提交、认证入口等）按路由/自定义前缀 + 客户端 IP 滑动窗口限流
 */
import { SetMetadata } from '@nestjs/common'

/** 限流元数据键（Guard 读取，方法级优先于控制器级） */
export const RATE_LIMIT_METADATA = 'common:rate-limit'

/** 限流选项 */
export interface RateLimitOptions {
  /** 自定义限流维度前缀（如 'storefront:inquiry'），未指定时默认使用 `METHOD:path` */
  keyPrefix?: string
  /** 窗口内允许的最大请求数，未指定时读取全局配置 rateLimit.limit */
  limit?: number
  /** 滑动窗口长度（毫秒），未指定时读取全局配置 rateLimit.windowMs */
  windowMs?: number
  /** 限流维度策略：默认 'route-ip'（按路由/前缀 + IP），'ip' 为全局同 IP 共享配额 */
  keyBy?: 'route-ip' | 'ip'
}

/**
 * 挂载限流：控制器级（整控制器生效）或方法级（单个接口生效，优先于控制器级）。
 * 未挂载的接口零开销放行。
 */
export const RateLimit = (options: RateLimitOptions = {}): MethodDecorator & ClassDecorator =>
  SetMetadata(RATE_LIMIT_METADATA, options)
