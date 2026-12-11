/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 多独立站 Host 解析工具：从请求头提取并规范化站点域名，剥离端口并校验合法性
 */

const VALID_HOST_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/

/**
 * 规范化请求 Host（优先读取受控网关透传的 X-Forwarded-Host 首段，回退 Host）：
 * - 转小写、去首尾空白与端口后缀
 * - 非法域名字符返回 null，由上层按未知站点返回 404
 */
export function normalizeSiteHost(rawHost: string | undefined | null): string | null {
  if (!rawHost)
    return null

  const first = rawHost.split(',')[0]?.trim().toLowerCase() ?? ''
  if (!first)
    return null

  // 剥离端口号（不接受未括起的 IPv6 冒号形态）
  const hostWithoutPort = first.replace(/:\d+$/, '')
  if (!hostWithoutPort || hostWithoutPort.length > 253)
    return null

  if (!VALID_HOST_PATTERN.test(hostWithoutPort))
    return null

  return hostWithoutPort
}

/** 从标准化语言标签推导 P0 支持语种（仅 zh-CN / en） */
export function resolveSupportedLocale(rawLocale: string | undefined | null): 'zh-CN' | 'en' {
  if (!rawLocale)
    return 'en'
  const lower = rawLocale.trim().toLowerCase()
  return lower.startsWith('zh') ? 'zh-CN' : 'en'
}
