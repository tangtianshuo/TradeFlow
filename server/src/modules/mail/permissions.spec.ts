import { describe, expect, it } from '@jest/globals'

import { MAIL_MODULE_NAME, MAIL_PERMISSION_CODES, MAIL_PERMISSIONS } from './permissions'
import { PermissionRegistry } from '../system/permissions'

describe('mail 模块权限点注册表', () => {
  it('应包含全部 12 个权限点且不得存在重复权限串', () => {
    const codes = MAIL_PERMISSIONS.map(point => point.code)
    expect(codes.length).toBe(12)
    expect(new Set(codes).size).toBe(12)
    expect(Object.keys(MAIL_PERMISSION_CODES).length).toBe(12)
  })

  it('清单权限串应全部为三段冒号小写形态且首段为 mail', () => {
    for (const point of MAIL_PERMISSIONS) {
      expect(point.code).toMatch(/^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*){2}$/)
      expect(point.code.startsWith(`${MAIL_MODULE_NAME}:`)).toBe(true)
    }
  })

  it('接入注册表应校验通过并完整注册 12 个 mail 权限点', () => {
    const registry = new PermissionRegistry()
    const beforeCount = registry.allCodes().length
    registry.registerModule({ module: MAIL_MODULE_NAME, points: MAIL_PERMISSIONS })
    expect(registry.allCodes().length).toBe(beforeCount + 12)
    expect(registry.contains(MAIL_PERMISSION_CODES.MAILBOX_QUERY)).toBe(true)
    expect(registry.contains(MAIL_PERMISSION_CODES.ROUTE_MANAGE)).toBe(true)
    expect(registry.contains(MAIL_PERMISSION_CODES.MESSAGE_TRIAGE)).toBe(true)
    expect(registry.contains(MAIL_PERMISSION_CODES.MESSAGE_RESOLVE_UNKNOWN)).toBe(true)
    expect(registry.contains(MAIL_PERMISSION_CODES.CAMPAIGN_SEND)).toBe(true)
    expect(registry.contains(MAIL_PERMISSION_CODES.SUPPRESSION_MANAGE)).toBe(true)
  })

  it('设计文档 §6.1 权限点应全部登记（防漏项契约）', () => {
    const expected = [
      'mail:mailbox:query',
      'mail:mailbox:manage',
      'mail:route:query',
      'mail:route:manage',
      'mail:message:query',
      'mail:message:send',
      'mail:message:triage',
      'mail:message:resolve-unknown',
      'mail:campaign:query',
      'mail:campaign:send',
      'mail:suppression:query',
      'mail:suppression:manage',
    ]
    const codes = MAIL_PERMISSIONS.map(point => point.code)
    for (const code of expected)
      expect(codes).toContain(code)
  })
})
