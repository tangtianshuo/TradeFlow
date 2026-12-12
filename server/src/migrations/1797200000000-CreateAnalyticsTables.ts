import { MigrationInterface, QueryRunner } from 'typeorm'

export class CreateAnalyticsTables1797200000000 implements MigrationInterface {
  name = 'CreateAnalyticsTables1797200000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "analytics_daily_snapshot" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "stat_date" date NOT NULL, "site_id" uuid NOT NULL, "owner_id" uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000', "source_channel" character varying(64) NOT NULL DEFAULT 'unknown', "inquiry_total_count" integer NOT NULL DEFAULT '0', "inquiry_valid_count" integer NOT NULL DEFAULT '0', "replied_count" integer NOT NULL DEFAULT '0', "quoted_opp_count" integer NOT NULL DEFAULT '0', "won_order_count" integer NOT NULL DEFAULT '0', "order_base_amount" numeric(18,2) NOT NULL DEFAULT '0', "delivered_base_amount" numeric(18,2) NOT NULL DEFAULT '0', "received_base_amount" numeric(18,2) NOT NULL DEFAULT '0', "cost_base_amount" numeric(18,2) NOT NULL DEFAULT '0', "repurchase_direct_count" integer NOT NULL DEFAULT '0', "repurchase_organic_count" integer NOT NULL DEFAULT '0', "snapshot_computed_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_analytics_daily_snapshot" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_analytics_snapshot_site_date" ON "analytics_daily_snapshot" ("site_id", "stat_date") `)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_analytics_daily_dim" ON "analytics_daily_snapshot" ("stat_date", "site_id", "owner_id", "source_channel") WHERE deleted_at IS NULL`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."uk_analytics_daily_dim"`)
    await queryRunner.query(`DROP INDEX "public"."idx_analytics_snapshot_site_date"`)
    await queryRunner.query(`DROP TABLE "analytics_daily_snapshot"`)
  }
}
