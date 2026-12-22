import { describe, expect, it } from '@jest/globals'

import { GROWTH_MODULE_NAME, GROWTH_PERMISSIONS, GROWTH_PERMISSION_CODES } from './permissions'
import { PermissionRegistry } from '../system/permissions'

describe('growth 模块权限点注册表', () => {
  it('应包含全部 25 个权限点且不得存在重复权限串', () => {
    const codes = GROWTH_PERMISSIONS.map(point => point.code)
    expect(codes.length).toBe(25)
    expect(new Set(codes).size).toBe(25)
    expect(Object.keys(GROWTH_PERMISSION_CODES).length).toBe(25)
  })

  it('清单权限串应全部为三段冒号小写形态且首段为 growth', () => {
    for (const point of GROWTH_PERMISSIONS) {
      expect(point.code).toMatch(/^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*){2}$/)
      expect(point.code.startsWith(`${GROWTH_MODULE_NAME}:`)).toBe(true)
    }
  })

  it('接入注册表应校验通过并完整注册 25 个 growth 权限点', () => {
    const registry = new PermissionRegistry()
    const beforeCount = registry.allCodes().length
    registry.registerModule({ module: GROWTH_MODULE_NAME, points: GROWTH_PERMISSIONS })
    expect(registry.allCodes().length).toBe(beforeCount + 25)
    expect(registry.contains(GROWTH_PERMISSION_CODES.PROSPECT_SETTINGS)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.PROSPECT_HUNTER)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.PROSPECT_ACCEPT)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.PROSPECT_QUERY)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.PROSPECT_RUN)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.PROSPECT_IMPORT)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.PROSPECT_REVIEW)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.CAMPAIGN_QUERY)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.AI_APPLY)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.GSC_SYNC)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.GSC_TODO_UPDATE)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.BOARD_QUERY)).toBe(true)
    expect(registry.contains(GROWTH_PERMISSION_CODES.BOARD_SYNC)).toBe(true)
  })
})
