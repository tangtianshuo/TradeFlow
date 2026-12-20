/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 补齐出站邮件标识并以自然月归集 AI 调用用量
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class RecordDeliveryAndAiUsage1797600000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`UPDATE mail_message SET rfc_message_id = btrim(routing_evidence ->> 'smtpMessageId')
      WHERE rfc_message_id IS NULL AND length(btrim(routing_evidence ->> 'smtpMessageId')) BETWEEN 1 AND 255`)
    await runner.query(`CREATE TABLE ai_monthly_usage (
      worker_id uuid NOT NULL, month_start date NOT NULL, tokens bigint NOT NULL DEFAULT 0,
      claim_id uuid, claim_until timestamptz, PRIMARY KEY (worker_id, month_start)
    )`)
    await runner.query(`INSERT INTO ai_monthly_usage (worker_id, month_start, tokens)
      SELECT worker_id, date_trunc('month', used_at AT TIME ZONE 'Asia/Shanghai')::date, SUM(tokens)
      FROM (
        SELECT worker_id, create_time AS used_at, token_input::bigint + token_output AS tokens FROM ai_tasks
        UNION ALL
        SELECT sender_id, create_time, token_input::bigint + token_output FROM ai_messages
        WHERE sender_type = 1 AND sender_id IS NOT NULL
      ) history GROUP BY 1, 2`)
  }

  async down(runner: QueryRunner) {
    // 邮件标识属于业务证据，回滚时保留。
    await runner.query('DROP TABLE ai_monthly_usage')
  }
}
