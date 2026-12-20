/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 报价和订单共用的记录级查询条件，与 SiteScopeService.assertRecordAccess 对齐
 */
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'

import type { DataScopeContext } from '../system/scope/site-scope.service'
import { DATA_SCOPE_SELF, DATA_SCOPE_SITE, DATA_SCOPE_TEAM } from '../system/system.constants'

export function applyOrderScope<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, scope: DataScopeContext, siteColumn = `${qb.alias}.siteId`): void {
  if (!scope.hasValidScope) {
    qb.andWhere('1 = 0')
    return
  }
  if (scope.isAllScope)
    return

  const alias = qb.alias
  if (scope.effectiveScope === DATA_SCOPE_SITE || scope.hasExplicitSiteRestriction) {
    if (scope.allowedSiteIds !== 'ALL') {
      if (!scope.allowedSiteIds.length) {
        qb.andWhere('1 = 0')
        return
      }
      qb.andWhere(`${siteColumn} IN (:...allowedSites)`, { allowedSites: scope.allowedSiteIds })
    }
  }
  if (scope.effectiveScope === DATA_SCOPE_SITE)
    return

  const owner = `COALESCE(${alias}.ownerId, ${alias}.creator)`
  if (scope.effectiveScope === DATA_SCOPE_SELF) {
    qb.andWhere(`${owner} = :scopeUserId`, { scopeUserId: scope.userId })
  }
  else if (scope.effectiveScope === DATA_SCOPE_TEAM && scope.teamUserIds !== 'ALL' && scope.teamUserIds.length) {
    qb.andWhere(`${owner} IN (:...teamUserIds)`, { teamUserIds: scope.teamUserIds })
  }
  else {
    qb.andWhere('1 = 0')
  }
}
