/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 代码沙箱客户端：经 HTTP 调 sandbox sidecar 逐字执行脚本（容器 + bubblewrap 双层隔离），
 * 未配置 AI_SANDBOX_TOKEN 视为沙箱未启用（run_script 工具自动摘除，阶段一行为零感知）
 */
import { Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { businessError } from '../../../../common/exceptions/business-error'
import type { AiScriptLanguage } from '../../ai.constants'
import { AiErrorCode } from '../../error-codes'

/** 沙箱执行结果（sidecar /execute 响应契约） */
export interface SandboxExecResult {
  exitCode: number
  stdout: string
  stderr: string
  durationMs: number
  truncated: boolean
}

/** 沙箱执行入参 */
export interface SandboxExecInput {
  script: string
  language: AiScriptLanguage
  timeoutMs: number
}

@Injectable()
export class AiSandboxClient {
  private readonly logger = new Logger(AiSandboxClient.name)

  constructor(private readonly config: ConfigService) {}

  /** 沙箱是否已启用（地址与令牌均就绪）；未启用时工具清单不注册 run_script */
  get enabled(): boolean {
    const sandbox = this.config.get<{ url: string, token: string }>('ai.sandbox')
    return Boolean(sandbox?.url && sandbox?.token)
  }

  /** 单次执行超时（毫秒），与 sidecar 侧钳制值同源 */
  get timeoutMs(): number {
    return this.config.get<number>('ai.sandbox.timeoutMs') ?? 30_000
  }

  /**
   * 在沙箱中执行脚本：逐字执行无模型参与；网络 / 协议异常统一映射为「沙箱不可用」业务错误，
   * 由工具层转译为模型可读的工具失败（不熔断任务，模型可改走纯查询路线）。
   */
  async execute(input: SandboxExecInput): Promise<SandboxExecResult> {
    const sandbox = this.config.get<{ url: string, token: string }>('ai.sandbox')
    if (!sandbox?.url || !sandbox?.token) {
      throw businessError(AiErrorCode.EXECUTOR_SANDBOX_UNAVAILABLE.message, {
        code: AiErrorCode.EXECUTOR_SANDBOX_UNAVAILABLE,
      })
    }
    // 客户端等待 = 脚本超时 + 进程收尾余量；sidecar 侧以 timeoutMs 强杀
    const signal = AbortSignal.timeout(input.timeoutMs + 5000)
    try {
      const response = await fetch(`${sandbox.url}/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${sandbox.token}`,
        },
        body: JSON.stringify({
          script: input.script,
          language: input.language,
          timeoutMs: input.timeoutMs,
        }),
        signal,
      })
      if (!response.ok) {
        throw new Error(`sidecar 响应 HTTP ${response.status}`)
      }
      const body = (await response.json()) as Partial<SandboxExecResult>
      if (typeof body.exitCode !== 'number' || typeof body.stdout !== 'string' || typeof body.stderr !== 'string') {
        throw new Error('sidecar 响应结构不合法')
      }
      return {
        exitCode: body.exitCode,
        stdout: body.stdout,
        stderr: body.stderr,
        durationMs: typeof body.durationMs === 'number' ? body.durationMs : 0,
        truncated: body.truncated === true,
      }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      this.logger.warn(`代码沙箱执行失败：${message}`)
      throw businessError(AiErrorCode.EXECUTOR_SANDBOX_UNAVAILABLE.message, {
        code: AiErrorCode.EXECUTOR_SANDBOX_UNAVAILABLE,
      })
    }
  }
}
