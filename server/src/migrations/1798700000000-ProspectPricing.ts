/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 关联开发信与正式报价组，隔离内部成本快照
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class ProspectPricing1798700000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`ALTER TABLE growth_prospect_letter ADD COLUMN quote_group_no varchar(36), ADD COLUMN pricing_encrypted text;
 CREATE UNIQUE INDEX uk_letter_quote_group ON growth_prospect_letter(quote_group_no) WHERE quote_group_no IS NOT NULL`)
  }

  async down(db: QueryRunner) {
    await db.query(
      'ALTER TABLE growth_prospect_letter DROP COLUMN quote_group_no, DROP COLUMN pricing_encrypted',
    )
  }
}
