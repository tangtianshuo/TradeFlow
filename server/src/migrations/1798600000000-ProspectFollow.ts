/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 建立业务回复索引并保留首封及二次信的独立状态
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

import { classify, replyText } from '../modules/growth/prospect/reply-analysis'

export class ProspectFollow1798600000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`ALTER TABLE growth_prospect_letter
 ADD COLUMN second_revision integer NOT NULL DEFAULT 0, ADD COLUMN second_encrypted text,
 ADD COLUMN second_anchor_id uuid, ADD COLUMN second_message_id uuid, ADD COLUMN second_days integer NOT NULL DEFAULT 3;
 CREATE TABLE growth_prospect_reply(
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), creator uuid, updater uuid,create_time timestamptz NOT NULL DEFAULT now(),
 update_time timestamptz NOT NULL DEFAULT now(),deleted_at timestamptz,
 letter_id uuid NOT NULL,intent text NOT NULL,source text NOT NULL,analysis text);
 CREATE INDEX ix_prospect_reply_letter ON growth_prospect_reply(letter_id,create_time);
 INSERT INTO growth_prospect_reply(id,letter_id,intent,source,create_time)
 SELECT r.id,l.id,'other','history',r.create_time
 FROM growth_prospect_letter l
 JOIN mail_message f ON f.id=l.message_id AND f.site_id=l.site_id AND f.deleted_at IS NULL AND f.delivery_status=2
 JOIN mail_thread t ON t.id=f.thread_id AND t.site_id=l.site_id AND t.account_id=l.account_id AND t.contact_id=l.contact_id AND t.deleted_at IS NULL
 JOIN mail_message r ON r.thread_id=f.thread_id AND r.site_id=l.site_id AND r.mailbox_id=f.mailbox_id
 WHERE l.deleted_at IS NULL AND r.deleted_at IS NULL AND r.direction=1 AND r.message_kind=0 AND r.create_time>f.create_time
 AND r.from_address=f.to_addresses->>0 AND r.routing_evidence->>'routeDecision'='UNIQUE'
 AND (r.routing_evidence->>'routeSiteId' IS NULL OR r.routing_evidence->>'routeSiteId'=l.site_id::text)
 ON CONFLICT DO NOTHING`)
    // 历史邮件只执行本地分析，不追溯调用模型、发信或改变客户偏好。
    let after = '00000000-0000-0000-0000-000000000000'
    for (;;) {
      const rows = (await db.query(
        `SELECT r.id,m.body_text AS "bodyText",m.body_html_sanitized AS "bodyHtmlSanitized" FROM growth_prospect_reply r
 JOIN mail_message m ON m.id=r.id WHERE r.id>$1 ORDER BY r.id LIMIT 100`,
        [after],
      )) as { id: string, bodyText: string | null, bodyHtmlSanitized: string | null }[]
      if (!rows.length) break
      for (const r of rows) {
        await db.query('UPDATE growth_prospect_reply SET intent=$1 WHERE id=$2', [
          classify(replyText(r)),
          r.id,
        ])
        after = r.id
      }
    }
  }

  async down(db: QueryRunner) {
    await db.query(`DROP TABLE growth_prospect_reply;
 ALTER TABLE growth_prospect_letter DROP COLUMN second_revision,DROP COLUMN second_encrypted,
 DROP COLUMN second_anchor_id,DROP COLUMN second_message_id,DROP COLUMN second_days`)
  }
}
