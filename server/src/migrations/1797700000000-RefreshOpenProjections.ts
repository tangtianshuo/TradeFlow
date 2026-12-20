/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 重建未结案订单交付投影，修复已无待处理收件人的历史群发批次
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class RefreshOpenProjections1797700000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`WITH actual AS (
      SELECT i.id, COALESCE(SUM(f.shipped_qty) FILTER (WHERE b.status = 3), 0) AS delivered
      FROM order_sales_order_item i
      JOIN order_sales_order o ON o.id = i.order_id AND o.order_status = 0 AND o.deleted_at IS NULL
      LEFT JOIN order_fulfillment_item f ON f.order_item_id = i.id AND f.deleted_at IS NULL
      LEFT JOIN order_fulfillment_batch b ON b.id = f.batch_id AND b.order_id = o.id AND b.deleted_at IS NULL
      WHERE i.deleted_at IS NULL GROUP BY i.id
    )
    UPDATE order_sales_order_item i SET delivered_qty = a.delivered
    FROM actual a WHERE i.id = a.id AND i.delivered_qty <> a.delivered`)
    await runner.query(`WITH progress AS (
      SELECT order_id, CASE WHEN bool_and(delivered_qty >= ordered_qty) THEN 2
        WHEN bool_or(delivered_qty > 0) THEN 1 ELSE 0 END AS state
      FROM order_sales_order_item WHERE deleted_at IS NULL GROUP BY order_id
    )
    UPDATE order_sales_order o SET fulfillment_status = p.state FROM progress p
    WHERE o.id = p.order_id AND o.order_status = 0 AND o.deleted_at IS NULL AND o.fulfillment_status <> p.state`)
    await runner.query(`UPDATE mail_campaign_send s SET status = 2
      WHERE s.status IN (0, 1) AND s.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM mail_campaign_recipient r WHERE r.send_id = s.id AND r.deleted_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM mail_campaign_recipient r WHERE r.send_id = s.id AND r.deleted_at IS NULL AND r.status IN (0, 1))`)
  }

  down(): Promise<void> {
    // 投影已从业务事实重建，降级时不恢复错误数量或重开已完成批次。
    return Promise.resolve()
  }
}
