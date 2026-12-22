import type { MigrationInterface, QueryRunner } from 'typeorm'

import categories from './data/cpv-2008.json'

// NovaDataHub CPV 2008 目录与中文词典快照。只保留八位 CPV，短码在聚合时补零。
// 父级取已有的最长有效前缀，例如 35111320 → 35111300，避免同级兄弟被误并。
export class BoardCpv1799000000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE growth_cpv_category (
      code varchar(8) PRIMARY KEY, parent varchar(8) REFERENCES growth_cpv_category(code),
      zh text NOT NULL, en text NOT NULL
    )`)
    await db.query(`INSERT INTO growth_cpv_category SELECT item->>0,item->>1,item->>2,item->>3
      FROM jsonb_array_elements($1::jsonb) item`, [JSON.stringify(categories)])
    await db.query(`CREATE TABLE growth_board_category_stat (
      source_code varchar(64) NOT NULL, stat_month varchar(7) NOT NULL, code varchar(8) NOT NULL,
      process_count integer NOT NULL, qualifying_count integer NOT NULL, missing integer NOT NULL,
      amounts jsonb NOT NULL, latest date NOT NULL,
      PRIMARY KEY(source_code,stat_month,code)
    )`)
  }

  async down(db: QueryRunner) {
    await db.query('DROP TABLE growth_board_category_stat, growth_cpv_category')
  }
}
