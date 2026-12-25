/*
 * 作者: Harley-xk
 * 创建: 2026-09-28
 *
 * 描述: 客户端信息提取工具：登录 / 操作日志记录 IP 与 User-Agent 的统一出处
 */
import type { Request } from 'express'
import { isIP, isIPv4 } from 'node:net'

import { parseIpv6Groups } from './ip-safety'

/** 客户端信息（日志埋点的固定载荷） */
export interface ClientInfo {
  /** 客户端 IP（经代理时为真实客户端 IP，取不到为 null） */
  ip: string | null
  /** 浏览器 User-Agent */
  userAgent: string | null
}

function canonicalIpForCompare(rawIp: string): string {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, '')
  const lower = cleaned.toLowerCase()
  if (lower.startsWith('::ffff:')) {
    const tail = cleaned.slice(7)
    if (isIPv4(tail))
      return tail
  }
  return lower
}

function isLoopbackOrPrivateProxyIpv4(ip: string): boolean {
  const parts = ip.split('.').map(part => Number(part))
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255))
    return false
  const [a, b] = parts
  // 127.0.0.0/8 loopback, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
  if (a === 127 || a === 10)
    return true
  if (a === 172 && b >= 16 && b <= 31)
    return true
  if (a === 192 && b === 168)
    return true
  return false
}

function isLoopbackOrPrivateProxyIp(rawIp: string, trustedProxies: Set<string>): boolean {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, '')
  const canonical = canonicalIpForCompare(cleaned)
  if (trustedProxies.has(canonical))
    return true

  if (isIPv4(canonical))
    return isLoopbackOrPrivateProxyIpv4(canonical)

  const groups = parseIpv6Groups(cleaned)
  if (!groups)
    return false

  // ::1 loopback
  if (groups.slice(0, 7).every(g => g === 0) && groups[7] === 1)
    return true

  // ::ffff:a.b.c.d IPv4-mapped
  const isIpv4Mapped
    = groups[0] === 0
      && groups[1] === 0
      && groups[2] === 0
      && groups[3] === 0
      && groups[4] === 0
      && groups[5] === 0xffff
  if (isIpv4Mapped) {
    const ipv4 = [
      (groups[6] >> 8) & 0xff,
      groups[6] & 0xff,
      (groups[7] >> 8) & 0xff,
      groups[7] & 0xff,
    ].join('.')
    if (trustedProxies.has(ipv4))
      return true
    return isLoopbackOrPrivateProxyIpv4(ipv4)
  }

  // fc00::/7 (ULA) 与 fe80::/10 (link-local)
  if ((groups[0] & 0xfe00) === 0xfc00)
    return true
  if ((groups[0] & 0xffc0) === 0xfe80)
    return true

  return false
}

function loadTrustedProxySet(): Set<string> {
  const raw = process.env.TRUSTED_PROXY_IPS ?? ''
  if (!raw.trim())
    return new Set()
  const set = new Set<string>()
  for (const item of raw.split(',')) {
    const trimmed = item.trim()
    if (trimmed)
      set.add(canonicalIpForCompare(trimmed))
  }
  return set
}

/**
 * 从 X-Forwarded-For 头自右向左剥离环回、内网反向代理网段及 TRUSTED_PROXY_IPS（如边缘网关），
 * 取首个非受信任的公网客户端 IP（阻断客户端伪造 XFF 最左跳绕过限流）；
 * 若整条链路均为内网/受信任代理，则回退取 XFF 最左有效 IP，无有效 XFF 时回退 socket.remoteAddress。
 */
export function getClientIp(request: Request): string | null {
  const forwarded = request.headers['x-forwarded-for']
  const candidates = Array.isArray(forwarded)
    ? forwarded.join(',').split(',')
    : (forwarded?.split(',') ?? [])

  const validHops: string[] = []
  for (const candidate of candidates) {
    const raw = candidate.trim()
    if (raw === '' || raw.toLowerCase() === 'unknown')
      continue
    const stripped = raw.replace(/^\[|\]$/g, '')
    if (isIP(stripped) !== 0)
      validHops.push(stripped)
  }

  if (validHops.length > 0) {
    const trustedProxies = loadTrustedProxySet()
    for (let idx = validHops.length - 1; idx >= 0; idx -= 1) {
      const hop = validHops[idx]
      if (!isLoopbackOrPrivateProxyIp(hop, trustedProxies))
        return hop
    }
    return validHops[0]
  }

  return request.socket?.remoteAddress ?? null
}

/** 取 User-Agent 头（缺失返回 null） */
export function getClientUserAgent(request: Request): string | null {
  return request.headers['user-agent'] ?? null
}

/** 一次性提取客户端信息（IP + UA） */
export function getClientInfo(request: Request): ClientInfo {
  return { ip: getClientIp(request), userAgent: getClientUserAgent(request) }
}
