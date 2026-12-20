/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 按本人会话汇总最新报价、买家确认及各版本实际转单结果
 */
import type { DataSource } from 'typeorm'

import type { SitePageDto } from './prospect.dto'

export async function pricingReport(db: DataSource, user: string, q: SitePageDto, orders: boolean) {
  const [row] = await db.query<Record<string, unknown>[]>(
    `
WITH projects AS (
 SELECT l.id,p.name AS company,f.to_addresses->>0 AS recipient,r.intent,r.create_time AS "receivedAt",
 i.inquiry_no AS "inquiryNo",o.stage,o.lost_reason AS "lostReason",l.quote_group_no AS "quoteNo",
 v.version_no AS version,v.status,v.currency,v.total_amount::float AS amount,v.valid_until AS "validUntil",
 v.mail_message_id IS NOT NULL AND v.sent_at IS NULL AS queued,
 audit.sent AS "sentAt",audit.confirmed,audit."orderNo",audit."orderedAt"
 FROM growth_prospect_letter l
 JOIN growth_prospect p ON p.id=l.prospect_id AND p.site_id=$1 AND p.deleted_at IS NULL
 JOIN mail_message f ON f.id=l.message_id AND f.site_id=$1 AND f.delivery_status=2 AND f.deleted_at IS NULL
 JOIN mail_thread t ON t.id=f.thread_id AND t.owner_id=$2 AND t.site_id=$1 AND t.account_id=l.account_id AND t.contact_id=l.contact_id AND t.deleted_at IS NULL
 JOIN LATERAL (SELECT intent,create_time FROM growth_prospect_reply WHERE letter_id=l.id AND deleted_at IS NULL ORDER BY create_time DESC,id DESC LIMIT 1) r ON true
 LEFT JOIN crm_inquiry i ON i.site_id=$1 AND i.submission_key='prospect-rfq:'||l.id::text AND i.owner_id=$2 AND i.account_id=l.account_id AND i.contact_id=l.contact_id AND i.deleted_at IS NULL
 LEFT JOIN crm_opportunity o ON o.id=t.opportunity_id AND o.id=i.opportunity_id AND o.owner_id=$2 AND o.origin_site_id=$1 AND o.account_id=l.account_id AND o.deleted_at IS NULL
 LEFT JOIN LATERAL (SELECT * FROM order_quote WHERE site_id=$1 AND owner_id=$2 AND account_id=l.account_id AND opportunity_id=o.id AND quote_group_no=l.quote_group_no AND deleted_at IS NULL ORDER BY version_no DESC LIMIT 1) v ON true
 LEFT JOIN LATERAL (
 SELECT max(b.sent_at) sent,count(c.id)>0 confirmed,
 max(d.order_no) AS "orderNo",max(d.create_time) AS "orderedAt"
 FROM order_quote b LEFT JOIN order_buyer_confirmation c ON c.quote_id=b.id AND c.review_status IN (0,2) AND c.deleted_at IS NULL
 LEFT JOIN order_sales_order d ON $3::boolean AND d.source_quote_id=b.id AND d.owner_id=$2 AND d.site_id=$1 AND d.account_id=l.account_id AND d.opportunity_id=o.id AND d.order_status<>2 AND d.deleted_at IS NULL
 WHERE b.quote_group_no=l.quote_group_no AND b.site_id=$1 AND b.account_id=l.account_id AND b.owner_id=$2 AND b.opportunity_id=o.id AND b.deleted_at IS NULL
 ) audit ON true
 WHERE l.deleted_at IS NULL AND l.site_id=$1 AND l.operator_id=$2 AND (i.id IS NOT NULL OR r.intent='rfq')
)
SELECT count(*)::int total,count("inquiryNo")::int inquiries,count(version)::int drafts,count("sentAt")::int sent,
 count(*) FILTER (WHERE stage=4 AND "sentAt" IS NOT NULL)::int won,
 count(*) FILTER (WHERE "orderNo" IS NOT NULL AND "sentAt" IS NOT NULL)::int converted,
 coalesce((SELECT json_agg(x) FROM (SELECT * FROM projects ORDER BY "receivedAt" DESC,id LIMIT $4 OFFSET $5) x),'[]') AS list FROM projects
`,
    [q.siteId, user, orders, q.pageSize, (q.pageNo - 1) * q.pageSize],
  )
  return { ...row, orders }
}
