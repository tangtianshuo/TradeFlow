import { describe, expect, it } from '@jest/globals'

import { PIM_MODULE_NAME, PIM_PERMISSIONS, PIM_PERMISSION_CODES } from './permissions'
import { PermissionRegistry } from '../system/permissions'

describe('pim 模块权限点注册表', () => {
  it('应包含全部 17 个权限点且不得存在重复权限串', () => {
    const codes = PIM_PERMISSIONS.map(point => point.code)
    expect(codes.length).toBe(17)
    expect(new Set(codes).size).toBe(17)
    expect(Object.keys(PIM_PERMISSION_CODES).length).toBe(17)
  })

  it('清单权限串应全部为三段冒号小写形态且首段为 pim', () => {
    for (const point of PIM_PERMISSIONS) {
      expect(point.code).toMatch(/^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*){2}$/)
      expect(point.code.startsWith(`${PIM_MODULE_NAME}:`)).toBe(true)
    }
  })

  it('接入注册表应校验通过并完整注册 17 个 pim 权限点', () => {
    const registry = new PermissionRegistry()
    const beforeCount = registry.allCodes().length
    registry.registerModule({ module: PIM_MODULE_NAME, points: PIM_PERMISSIONS })
    expect(registry.allCodes().length).toBe(beforeCount + 17)
    expect(registry.contains(PIM_PERMISSION_CODES.CATEGORY_QUERY)).toBe(true)
    expect(registry.contains(PIM_PERMISSION_CODES.IMPORT_EXECUTE)).toBe(true)
    expect(registry.contains(PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE)).toBe(true)
  })
})
