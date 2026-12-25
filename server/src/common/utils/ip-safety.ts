/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: IP 地址网段安全分类工具：供远程媒体拉取、域名 TLS 探测防 SSRF 与可信反向代理解析共享复用
 */
import { isIPv4, isIPv6 } from 'node:net'

/** 校验 IPv4 是否为内网、环回、链路本地、云元数据或保留网段 */
export function isForbiddenIpv4(ip: string): boolean {
  const parts = ip.split('.').map(part => Number(part))
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255))
    return true

  const [a, b] = parts
  if (a === 0)
    return true
  if (a === 10)
    return true
  if (a === 100 && b >= 64 && b <= 127)
    return true
  if (a === 127)
    return true
  if (a === 169 && b === 254)
    return true
  if (a === 172 && b >= 16 && b <= 31)
    return true
  if (a === 192 && b === 168)
    return true
  if (a >= 224)
    return true

  return false
}

/** 将 IPv6 字符串展开为 8 个 16 位整数；非法格式返回 null */
export function parseIpv6Groups(rawIp: string): number[] | null {
  const zoneIndex = rawIp.indexOf('%')
  const ip = zoneIndex >= 0 ? rawIp.slice(0, zoneIndex) : rawIp
  if (!isIPv6(ip))
    return null

  const halves = ip.split('::')
  if (halves.length > 2)
    return null

  const parseSegmentList = (segmentStr: string): number[] | null => {
    if (!segmentStr)
      return []
    const tokens = segmentStr.split(':')
    const result: number[] = []
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (token.includes('.')) {
        if (i !== tokens.length - 1 || !isIPv4(token))
          return null
        const octets = token.split('.').map(Number)
        result.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3])
      }
      else {
        const num = Number.parseInt(token, 16)
        if (!Number.isInteger(num) || num < 0 || num > 0xffff)
          return null
        result.push(num)
      }
    }
    return result
  }

  const head = parseSegmentList(halves[0])
  if (!head)
    return null

  if (halves.length === 1)
    return head.length === 8 ? head : null

  const tail = parseSegmentList(halves[1])
  if (!tail)
    return null

  const missing = 8 - head.length - tail.length
  if (missing < 1)
    return null

  return [...head, ...new Array<number>(missing).fill(0), ...tail]
}

/** 校验 IP 地址（IPv4/IPv6/IPv4-mapped IPv6）是否属于 SSRF 禁止访问范围 */
export function isForbiddenIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '')
  if (isIPv4(ip))
    return isForbiddenIpv4(ip)

  const groups = parseIpv6Groups(ip)
  if (!groups)
    return true

  // 未指定地址 :: 与环回地址 ::1
  const allZeroPrefix = groups.slice(0, 7).every(g => g === 0)
  if (allZeroPrefix && (groups[7] === 0 || groups[7] === 1))
    return true

  // IPv4-mapped IPv6 (::ffff:a.b.c.d)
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
    return isForbiddenIpv4(ipv4)
  }

  // 链路本地 fe80::/10
  if ((groups[0] & 0xffc0) === 0xfe80)
    return true

  // 唯一本地私有地址 fc00::/7
  if ((groups[0] & 0xfe00) === 0xfc00)
    return true

  // 组播 ff00::/8
  if ((groups[0] & 0xff00) === 0xff00)
    return true

  return false
}
