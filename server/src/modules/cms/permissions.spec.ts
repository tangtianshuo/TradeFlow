import { describe, expect, it } from '@jest/globals'

import { CMS_MODULE_NAME, CMS_PERMISSIONS, CMS_PERMISSION_CODES } from './permissions'
import { PermissionRegistry } from '../system/permissions'

describe('cms 模块权限点注册表', () => {
  it('应包含全部 16 个权限点且不得存在重复权限串', () => {
    const codes = CMS_PERMISSIONS.map(point => point.code)
    expect(codes.length).toBe(16)
    expect(new Set(codes).size).toBe(16)
    expect(Object.keys(CMS_PERMISSION_CODES).length).toBe(16)
  })

  it('清单权限串应全部为三段冒号小写形态且首段为 cms', () => {
    for (const point of CMS_PERMISSIONS) {
      expect(point.code).toMatch(/^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*){2}$/)
      expect(point.code.startsWith(`${CMS_MODULE_NAME}:`)).toBe(true)
    }
  })

  it('接入注册表应校验通过并完整注册 16 个 cms 权限点', () => {
    const registry = new PermissionRegistry()
    const beforeCount = registry.allCodes().length
    registry.registerModule({ module: CMS_MODULE_NAME, points: CMS_PERMISSIONS })
    expect(registry.allCodes().length).toBe(beforeCount + 16)
    expect(registry.contains(CMS_PERMISSION_CODES.TEMPLATE_QUERY)).toBe(true)
    expect(registry.contains(CMS_PERMISSION_CODES.DOMAIN_MANAGE)).toBe(true)
    expect(registry.contains(CMS_PERMISSION_CODES.SITE_PUBLISH)).toBe(true)
    expect(registry.contains(CMS_PERMISSION_CODES.PAGE_UPDATE)).toBe(true)
    expect(registry.contains(CMS_PERMISSION_CODES.CATEGORY_QUERY)).toBe(true)
    expect(registry.contains(CMS_PERMISSION_CODES.CATEGORY_MANAGE)).toBe(true)
  })
})
