/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板快照表建表：growth_board_stat 维度行制快照 + growth_board_sync_log 同步批次日志
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CreateGrowthBoard1798900000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    const base = `id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), creator uuid, create_time timestamptz NOT NULL DEFAULT now(),
 updater uuid, update_time timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz`
    await db.query(`CREATE TABLE growth_board_stat (${base},
 stat_month varchar(7) NOT NULL,
 dim_type varchar(24) NOT NULL,
 source_code varchar(64) NOT NULL,
 scheme varchar(32) NOT NULL DEFAULT '',
 dim_key varchar(300) NOT NULL DEFAULT '',
 dim_name varchar(300) NOT NULL DEFAULT '',
 currency varchar(3) NOT NULL DEFAULT '',
 process_count integer NOT NULL DEFAULT 0,
 qualifying_count integer NOT NULL DEFAULT 0,
 award_count integer NOT NULL DEFAULT 0,
 amount_total numeric(18,2) NOT NULL DEFAULT 0,
 amount_missing_count integer NOT NULL DEFAULT 0,
 amount_trimmed_count integer NOT NULL DEFAULT 0,
 amount_zero_neg_count integer NOT NULL DEFAULT 0,
 amount_micro_count integer NOT NULL DEFAULT 0,
 last_activity_month varchar(7) NOT NULL DEFAULT '',
 recent_3m_count integer NOT NULL DEFAULT 0,
 sample_codes jsonb,
 snapshot_window_start date NOT NULL,
 snapshot_window_end date NOT NULL,
 snapshot_computed_at timestamptz NOT NULL DEFAULT now(),
 snapshot_version varchar(64),
 CHECK (dim_type IN ('month','country_month','category_month','buyer','supplier','award_month')),
 CHECK (stat_month = 'ALL' OR stat_month ~ '^\\d{4}-\\d{2}$'),
 CHECK (currency = '' OR currency ~ '^[A-Z]{3}$'));
 CREATE UNIQUE INDEX uk_growth_board_stat ON growth_board_stat(source_code, dim_type, stat_month, dim_key, currency)
  WHERE deleted_at IS NULL;
 CREATE INDEX ix_growth_board_query ON growth_board_stat(dim_type, source_code, stat_month);
 CREATE TABLE growth_board_sync_log (${base},
 source_code varchar(64) NOT NULL,
 sync_kind varchar(16) NOT NULL,
 trigger_kind varchar(16) NOT NULL,
 window_start date NOT NULL,
 window_end date NOT NULL,
 status varchar(16) NOT NULL,
 fetched_pages integer NOT NULL DEFAULT 0,
 fetched_rows integer NOT NULL DEFAULT 0,
 aggregated_rows integer NOT NULL DEFAULT 0,
 date_missing_count integer NOT NULL DEFAULT 0,
 placeholder_supplier_count integer NOT NULL DEFAULT 0,
 trimmed_amount_count integer NOT NULL DEFAULT 0,
 zero_neg_amount_count integer NOT NULL DEFAULT 0,
 micro_amount_count integer NOT NULL DEFAULT 0,
 error_message text NOT NULL DEFAULT '',
 rate_limited_reset_at timestamptz,
 license_meta jsonb,
 attribution text,
 snapshot_version varchar(64),
 duration_ms integer,
 finished_at timestamptz,
 CHECK (sync_kind IN ('process','awards')),
 CHECK (trigger_kind IN ('cron','manual')),
 CHECK (status IN ('success','partial','failed')));
 CREATE INDEX ix_growth_board_sync_source ON growth_board_sync_log(source_code, sync_kind, create_time)`)
  }

  async down(db: QueryRunner) {
    await db.query('DROP TABLE growth_board_sync_log, growth_board_stat')
  }
}
