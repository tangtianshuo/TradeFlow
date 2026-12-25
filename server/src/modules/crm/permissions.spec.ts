import { describe, expect, it } from '@jest/globals'

import { CRM_MODULE_NAME, CRM_PERMISSIONS, CRM_PERMISSION_CODES } from './permissions'
import { PermissionRegistry } from '../system/permissions'

describe('crm 模块权限点注册表', () => {
  it('应包含全部 22 个权限点且不得存在重复权限串', () => {
    const codes = CRM_PERMISSIONS.map(point => point.code)
    expect(codes.length).toBe(22)
    expect(new Set(codes).size).toBe(22)
    expect(Object.keys(CRM_PERMISSION_CODES).length).toBe(22)
  })

  it('清单权限串应全部为三段冒号小写形态且首段为 crm', () => {
    for (const point of CRM_PERMISSIONS) {
      expect(point.code).toMatch(/^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*){2}$/)
      expect(point.code.startsWith(`${CRM_MODULE_NAME}:`)).toBe(true)
    }
  })

  it('接入注册表应校验通过并完整注册 22 个 crm 权限点（含售后、推荐与历史导入权限）', () => {
    const registry = new PermissionRegistry()
    const beforeCount = registry.allCodes().length
    registry.registerModule({ module: CRM_MODULE_NAME, points: CRM_PERMISSIONS })
    expect(registry.allCodes().length).toBe(beforeCount + 22)
    expect(registry.contains(CRM_PERMISSION_CODES.ACCOUNT_QUERY)).toBe(true)
    expect(registry.contains(CRM_PERMISSION_CODES.INQUIRY_CLAIM)).toBe(true)
    expect(registry.contains(CRM_PERMISSION_CODES.INQUIRY_IMPORT)).toBe(true)
    expect(registry.contains(CRM_PERMISSION_CODES.OPPORTUNITY_REOPEN)).toBe(true)
    expect(registry.contains(CRM_PERMISSION_CODES.HANDOVER_EXECUTE)).toBe(true)
    expect(registry.contains(CRM_PERMISSION_CODES.AFTER_SALES_UPDATE)).toBe(true)
    expect(registry.contains(CRM_PERMISSION_CODES.RECOMMENDATION_RULE_MANAGE)).toBe(true)
  })
})
