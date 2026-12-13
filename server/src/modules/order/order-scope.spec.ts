import { describe, expect, it, jest } from '@jest/globals'
import type { SelectQueryBuilder } from 'typeorm'

import { applyOrderScope } from './order-scope'
import type { DataScopeContext } from '../system/scope/site-scope.service'
import { DATA_SCOPE_SELF, DATA_SCOPE_SITE, DATA_SCOPE_TEAM } from '../system/system.constants'
import type { OrderQuoteEntity } from './entities/order-quote.entity'

function query(overrides: Partial<DataScopeContext>, alias = 'q') {
  const qb = { alias, andWhere: jest.fn() }
  applyOrderScope(qb as unknown as SelectQueryBuilder<OrderQuoteEntity>, {
    userId: 'rep', isAllScope: false, hasValidScope: true, effectiveScope: DATA_SCOPE_SELF,
    allowedSiteIds: [], hasExplicitSiteRestriction: false, teamUserIds: ['rep'], ...overrides,
  })
  return qb.andWhere.mock.calls
}

describe('订单和报价列表在分页前按记录范围过滤', () => {
  it('本人有负责人优先、无负责人回退创建人，未授权站点的销售仍可见自己的记录', () => {
    expect(query({})).toEqual([['COALESCE(q.ownerId, q.creator) = :scopeUserId', { scopeUserId: 'rep' }]])
  })

  it('团队与显式站点取交集，空团队或未分配站点不得越权', () => {
    const ctx: Partial<DataScopeContext> = { effectiveScope: DATA_SCOPE_TEAM, hasExplicitSiteRestriction: true, allowedSiteIds: ['site'], teamUserIds: ['mgr', 'rep'] }
    expect(query(ctx, 'o')).toEqual([
      ['o.siteId IN (:...allowedSites)', { allowedSites: ['site'] }],
      ['COALESCE(o.ownerId, o.creator) IN (:...teamUserIds)', { teamUserIds: ['mgr', 'rep'] }],
    ])
    expect(query({ ...ctx, teamUserIds: [] })).toContainEqual(['1 = 0'])
    expect(query({ effectiveScope: DATA_SCOPE_SITE })).toEqual([['1 = 0']])
    expect(query({ hasValidScope: false })).toEqual([['1 = 0']])
    expect(query({ isAllScope: true })).toEqual([])
  })
})
