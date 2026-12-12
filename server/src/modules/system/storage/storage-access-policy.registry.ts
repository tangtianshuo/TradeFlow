/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 私有存储访问策略注册表：各业务模块按路径前缀注册归属校验器，未匹配前缀一律 fail-closed 拒绝
 */
import { Injectable } from '@nestjs/common'

import { businessError } from '../../../common/exceptions/business-error'
import { SystemErrorCode } from '../error-codes'

export interface StorageAccessCheckContext {
  userId: string
  key: string
  segments: string[]
}

export type StorageAccessPolicyVerify = (
  ctx: StorageAccessCheckContext,
) => Promise<boolean | void> | boolean | void

export interface StorageAccessPolicy {
  /** 路径前缀，格式为 `private/<module>/<domain>/`（可省略末尾 `/`） */
  readonly prefix: string
  /** 校验回调：返回 false 或抛出异常表示拒绝；返回 true 或 void 表示放行 */
  verify: StorageAccessPolicyVerify
}

@Injectable()
export class StorageAccessPolicyRegistry {
  private readonly policies = new Map<string, StorageAccessPolicyVerify>()

  /** 注册私有路径前缀策略（启动期校验前缀规范与唯一性，fail-fast） */
  register(policy: StorageAccessPolicy): void {
    const normalizedPrefix = this.normalizePrefix(policy.prefix)
    if (this.policies.has(normalizedPrefix))
      throw new Error(`重复注册存储访问策略：${normalizedPrefix}`)
    this.policies.set(normalizedPrefix, policy.verify)
  }

  /** 按最长前缀匹配校验器并执行归属校验；未命中或返回 false 一律 403 fail-closed */
  async authorize(userId: string, normalizedKey: string): Promise<void> {
    if (!normalizedKey.startsWith('private/')) {
      throw businessError(SystemErrorCode.STORAGE_ACCESS_DENIED.message, {
        status: 403,
        code: SystemErrorCode.STORAGE_ACCESS_DENIED,
      })
    }

    const matched = this.findMatchingPolicy(normalizedKey)
    if (!matched) {
      throw businessError(SystemErrorCode.STORAGE_ACCESS_DENIED.message, {
        status: 403,
        code: SystemErrorCode.STORAGE_ACCESS_DENIED,
      })
    }

    const result = await matched({
      userId,
      key: normalizedKey,
      segments: normalizedKey.split('/'),
    })
    if (result === false) {
      throw businessError(SystemErrorCode.STORAGE_ACCESS_DENIED.message, {
        status: 403,
        code: SystemErrorCode.STORAGE_ACCESS_DENIED,
      })
    }
  }

  listPrefixes(): string[] {
    return [...this.policies.keys()]
  }

  private findMatchingPolicy(normalizedKey: string): StorageAccessPolicyVerify | undefined {
    let bestPrefix = ''
    let bestVerify: StorageAccessPolicyVerify | undefined

    for (const [prefix, verify] of this.policies.entries()) {
      if (normalizedKey.startsWith(prefix) && prefix.length > bestPrefix.length) {
        bestPrefix = prefix
        bestVerify = verify
      }
    }

    return bestVerify
  }

  private normalizePrefix(rawPrefix: string): string {
    const trimmed = rawPrefix.replace(/^\/+/, '').replace(/\/+$/, '')
    const segments = trimmed.split('/')
    if (segments.length < 3 || segments[0] !== 'private')
      throw new Error(`存储策略前缀必须形如 private/<module>/<domain>：${rawPrefix}`)
    for (const segment of segments) {
      if (!segment || segment === '.' || segment === '..' || segment.includes('\\'))
        throw new Error(`存储策略前缀包含非法片段：${rawPrefix}`)
    }
    return `${segments.join('/')}/`
  }
}
