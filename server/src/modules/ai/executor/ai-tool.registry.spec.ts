import { describe, expect, it, jest } from '@jest/globals'

import { AiToolRegistry } from './ai-tool.registry'
import { ORDER_PERMISSION_CODES } from '../../order/permissions'
import { DATA_SCOPE_SELF } from '../../system/system.constants'

describe('员工工具权限', () => {
  it('空授权只能汇报，执行前重新检查授权、站点和负责人', async () => {
    const codes = new Set<string>()
    const workers = { executionAccess: () => Promise.resolve({ worker: { ownerUserId: 'owner' }, codes }) }
    const scope = { getScopeContext: () => Promise.resolve({
      hasValidScope: true, userId: 'owner', effectiveScope: DATA_SCOPE_SELF, hasExplicitSiteRestriction: true, allowedSiteIds: ['site-a'],
    }) }
    const qb = { alias: 'order', andWhere: jest.fn(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getMany: jest.fn(() => Promise.resolve([])) }
    const registry = new AiToolRegistry({ createQueryBuilder: () => qb } as never, {} as never, {} as never, {} as never, workers as never, scope as never)
    expect((await registry.authorized('w')).map(t => t.spec.name)).toEqual(['report_result'])
    codes.add(ORDER_PERMISSION_CODES.ORDER_QUERY)
    const tool = (await registry.authorized('w')).find(t => t.spec.name === 'query_orders')!
    const ctx = { taskId: 't', workerId: 'w', bizRef: null }
    await tool.execute({}, ctx)
    expect(qb.andWhere).toHaveBeenCalledWith(expect.any(String), { allowedSites: ['site-a'] })
    expect(qb.andWhere).toHaveBeenCalledWith(expect.any(String), { scopeUserId: 'owner' })
    codes.clear()
    await expect(tool.execute({}, ctx)).rejects.toThrow('工具授权已失效')
    expect(qb.getMany).toHaveBeenCalledTimes(1)
  })
})
