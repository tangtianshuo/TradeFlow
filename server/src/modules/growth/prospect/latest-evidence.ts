/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 在权限和关键词过滤后折叠重复采集的同一条企业证据
 */
import type { Repository, SelectQueryBuilder } from 'typeorm'

import type { ProspectEvidence } from './prospect.entity'

/** 调用方先限定范围并使用 e（证据）、r（任务）别名。仅对允许返回的字段取最新版本。 */
export function latestEvidence(
  repo: Repository<ProspectEvidence>,
  query: SelectQueryBuilder<ProspectEvidence>,
  limit: number,
) {
  const [sql, params]: [string, unknown[]] = query
    .addSelect('e.createTime', 'time')
    .addSelect(`ROW_NUMBER() OVER (
      PARTITION BY e.prospectId, e.source, e.signal ->> 'role', e.signal ->> 'link', r.input ->> 'term'
      ORDER BY e.createTime DESC, e.id
    )`, 'occurrence')
    .addSelect('e.signal ->> \'published\'', 'publication')
    .getQueryAndParameters()
  return repo.query<Record<string, unknown>[]>(
    `SELECT * FROM (${sql}) AS scoped WHERE occurrence = 1
     ORDER BY time DESC, publication DESC NULLS LAST LIMIT $${params.length + 1}`,
    [...params, limit],
  )
}
