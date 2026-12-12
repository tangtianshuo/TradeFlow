/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 企微推送二次校验注册表：供 crm / order 等业务域按 bizType 注册实时校验回调，防止过时噪音推送
 */
import { Injectable } from '@nestjs/common'

export interface NotificationTargetVerifyContext {
  bizType: string
  bizId: string
  eventType: string
  recipientUserId: string
  payload: Record<string, unknown>
}

export interface NotificationTargetVerifyResult {
  shouldSend: boolean
  reason?: string
}

export type NotificationTargetVerifier = (
  ctx: NotificationTargetVerifyContext,
) => Promise<NotificationTargetVerifyResult> | NotificationTargetVerifyResult

@Injectable()
export class NotificationTargetVerifierRegistry {
  private readonly verifiers = new Map<string, NotificationTargetVerifier>()

  /** 注册指定业务类型的发送前二次校验回调（重复注册同一 bizType 时立即抛错 fail-fast） */
  register(bizType: string, verifier: NotificationTargetVerifier): void {
    const normalized = bizType.trim().toUpperCase()
    if (!normalized)
      throw new Error('通知目标校验器 bizType 不能为空')
    if (this.verifiers.has(normalized))
      throw new Error(`重复注册通知目标校验器：${normalized}`)
    this.verifiers.set(normalized, verifier)
  }

  /** 执行发送前二次校验；未注册对应 bizType 的校验器时默认放行 */
  async verify(ctx: NotificationTargetVerifyContext): Promise<NotificationTargetVerifyResult> {
    const normalized = ctx.bizType.trim().toUpperCase()
    const verifier = this.verifiers.get(normalized)
    if (!verifier)
      return { shouldSend: true }

    const result = await verifier(ctx)
    return {
      shouldSend: Boolean(result.shouldSend),
      reason: result.reason,
    }
  }

  has(bizType: string): boolean {
    return this.verifiers.has(bizType.trim().toUpperCase())
  }

  listBizTypes(): string[] {
    return [...this.verifiers.keys()]
  }
}
