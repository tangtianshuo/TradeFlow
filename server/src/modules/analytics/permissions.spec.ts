import { describe, expect, it } from '@jest/globals'

import { ANALYTICS_MODULE_NAME, ANALYTICS_PERMISSION_CODES, ANALYTICS_PERMISSIONS } from './permissions'
import { PermissionRegistry } from '../system/permissions'

describe('analytics 模块权限点注册表', () => {
  it('应包含全部 4 个权限点且不得存在重复权限串', () => {
    const codes = ANALYTICS_PERMISSIONS.map(point => point.code)
    expect(codes.length).toBe(4)
    expect(new Set(codes).size).toBe(4)
    expect(Object.keys(ANALYTICS_PERMISSION_CODES).length).toBe(4)
  })

  it('清单权限串应全部为三段冒号小写形态且首段为 analytics', () => {
    for (const point of ANALYTICS_PERMISSIONS) {
      expect(point.code).toMatch(/^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*){2}$/)
      expect(point.code.startsWith(`${ANALYTICS_MODULE_NAME}:`)).toBe(true)
    }
  })

  it('接入注册表应校验通过并完整注册 4 个 analytics 权限点', () => {
    const registry = new PermissionRegistry()
    const beforeCount = registry.allCodes().length
    registry.registerModule({ module: ANALYTICS_MODULE_NAME, points: ANALYTICS_PERMISSIONS })
    expect(registry.allCodes().length).toBe(beforeCount + 4)
    expect(registry.contains(ANALYTICS_PERMISSION_CODES.DASHBOARD_QUERY)).toBe(true)
    expect(registry.contains(ANALYTICS_PERMISSION_CODES.DASHBOARD_DRILLDOWN)).toBe(true)
    expect(registry.contains(ANALYTICS_PERMISSION_CODES.PROFIT_QUERY)).toBe(true)
    expect(registry.contains(ANALYTICS_PERMISSION_CODES.SNAPSHOT_REBUILD)).toBe(true)
  })
})
