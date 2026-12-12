import { describe, expect, it } from '@jest/globals'

import {
  NOTIFICATION_MODULE_NAME,
  NOTIFICATION_PERMISSIONS,
  NOTIFICATION_PERMISSION_CODES,
} from './permissions'
import { PermissionRegistry } from '../system/permissions'

describe('notification 模块权限点注册表', () => {
  it('应包含全部 2 个权限点且不得存在重复权限串', () => {
    const codes = NOTIFICATION_PERMISSIONS.map(point => point.code)
    expect(codes.length).toBe(2)
    expect(new Set(codes).size).toBe(2)
    expect(Object.keys(NOTIFICATION_PERMISSION_CODES).length).toBe(2)
  })

  it('清单权限串应全部为三段冒号小写形态且首段为 notification', () => {
    for (const point of NOTIFICATION_PERMISSIONS) {
      expect(point.code).toMatch(/^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*){2}$/)
      expect(point.code.startsWith(`${NOTIFICATION_MODULE_NAME}:`)).toBe(true)
    }
  })

  it('接入注册表应校验通过并完整注册 2 个 notification 权限点', () => {
    const registry = new PermissionRegistry()
    const beforeCount = registry.allCodes().length
    registry.registerModule({ module: NOTIFICATION_MODULE_NAME, points: NOTIFICATION_PERMISSIONS })
    expect(registry.allCodes().length).toBe(beforeCount + 2)
    expect(registry.contains(NOTIFICATION_PERMISSION_CODES.CHANNEL_QUERY)).toBe(true)
    expect(registry.contains(NOTIFICATION_PERMISSION_CODES.CHANNEL_MANAGE)).toBe(true)
  })
})
