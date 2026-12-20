/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 按企业首获日期去重的站点转化漏斗与同期供应商点数
 */
import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'

import { CRM_OPPORTUNITY_STAGE } from '../../crm/crm.constants'
import { MAIL_DELIVERY_STATUS } from '../../mail/mail.constants'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'
import type { MetricsQuery } from './follow.dto'
import { ProspectService } from './prospect.service'

@Injectable()
export class FollowMetrics {
  constructor(
    private readonly db: DataSource,
    private readonly prospects: ProspectService,
  ) {}

  async metrics(user: string, q: MetricsQuery) {
    await this.prospects.assertAccess(user, q.siteId, [P.PROSPECT_METRICS])
    const start = q.days === 'all' ? null : new Date(Date.now() - Number(q.days) * 86400000)
    const [result] = await this.db.query<Record<string, number>[]>(
      `
 WITH cohort AS (
 SELECT p.id,p.crm_account_id FROM growth_prospect p
 WHERE p.deleted_at IS NULL AND p.site_id=$1 AND ($2::timestamptz IS NULL OR p.create_time>=$2)
 ), sent AS (
 SELECT l.id,l.prospect_id,l.account_id,t.opportunity_id, s.id AS second_id,
 COALESCE((s.routing_evidence->>'acceptedAt')::timestamptz,s.update_time) AS second_at
 FROM growth_prospect_letter l
 JOIN mail_message f ON f.id=l.message_id AND f.site_id=$1 AND f.delivery_status=$3 AND f.deleted_at IS NULL
 JOIN mail_thread t ON t.id=f.thread_id AND t.site_id=$1 AND t.account_id=l.account_id AND t.deleted_at IS NULL
 LEFT JOIN mail_message s ON s.id=l.second_message_id AND s.site_id=$1 AND s.delivery_status=$3 AND s.deleted_at IS NULL
 WHERE l.site_id=$1 AND l.deleted_at IS NULL
 )
 SELECT count(DISTINCT c.id)::int AS discovered,
 count(DISTINCT c.id) FILTER(WHERE c.crm_account_id IS NOT NULL)::int AS joined,
 count(DISTINCT s.prospect_id)::int AS sent,
 count(DISTINCT c.id) FILTER(WHERE r.id IS NOT NULL)::int AS replied,
 count(DISTINCT c.id) FILTER(WHERE r.intent='rfq')::int AS rfq,
 count(DISTINCT c.id) FILTER(WHERE o.stage=$4)::int AS won,
 count(DISTINCT s.second_id)::int AS seconds,
 count(DISTINCT s.second_id) FILTER(WHERE r.create_time>=s.second_at)::int AS "afterSecond"
 FROM cohort c LEFT JOIN sent s ON s.prospect_id=c.id
 LEFT JOIN growth_prospect_reply r ON r.letter_id=s.id AND r.deleted_at IS NULL
 LEFT JOIN crm_opportunity o ON o.id=s.opportunity_id AND o.account_id=s.account_id AND o.origin_site_id=$1 AND o.deleted_at IS NULL
 `,
      [q.siteId, start, MAIL_DELIVERY_STATUS.SMTP_ACCEPTED, CRM_OPPORTUNITY_STAGE.WON],
    )
    const usage = await this.db.query<{ source: string, credits: number, unsettled: number }[]>(
      `
 SELECT source,COALESCE(sum(spent),0)::float/10 AS credits,COALESCE(sum(reserved) FILTER(WHERE spent IS NULL),0)::float/10 AS unsettled FROM (
 SELECT source,spent,reserved FROM growth_prospect_run WHERE site_id=$1 AND deleted_at IS NULL AND ($2::timestamptz IS NULL OR create_time>=$2)
 UNION ALL SELECT 'hunter',spent,reserved FROM growth_prospect_hunter_job WHERE site_id=$1 AND deleted_at IS NULL AND ($2::timestamptz IS NULL OR create_time>=$2)
 ) j GROUP BY source ORDER BY source`,
      [q.siteId, start],
    )
    return { ...result, usage }
  }
}
