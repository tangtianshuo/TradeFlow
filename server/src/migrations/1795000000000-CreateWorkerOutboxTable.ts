import { MigrationInterface, QueryRunner } from 'typeorm'

export class CreateWorkerOutboxTable1795000000000 implements MigrationInterface {
  name = 'CreateWorkerOutboxTable1795000000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "worker_outbox_tasks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "task_type" character varying(80) NOT NULL, "idempotency_key" character varying(160) NOT NULL, "connection_key" character varying(120), "is_outbound" boolean NOT NULL DEFAULT false, "payload" jsonb NOT NULL DEFAULT '{}'::jsonb, "status" smallint NOT NULL DEFAULT '0', "attempts" integer NOT NULL DEFAULT '0', "max_attempts" integer NOT NULL DEFAULT '5', "next_run_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "lease_owner" character varying(100), "lease_until" TIMESTAMP WITH TIME ZONE, "last_error" text, "result" jsonb, "resolved_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_worker_outbox_tasks" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_worker_outbox_idempotency_key" ON "worker_outbox_tasks" ("idempotency_key") WHERE deleted_at IS NULL`)
    await queryRunner.query(`CREATE INDEX "idx_worker_outbox_claim" ON "worker_outbox_tasks" ("status", "next_run_at")`)
    await queryRunner.query(`CREATE INDEX "idx_worker_outbox_conn" ON "worker_outbox_tasks" ("connection_key", "status")`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."idx_worker_outbox_conn"`)
    await queryRunner.query(`DROP INDEX "public"."idx_worker_outbox_claim"`)
    await queryRunner.query(`DROP INDEX "public"."uk_worker_outbox_idempotency_key"`)
    await queryRunner.query(`DROP TABLE "worker_outbox_tasks"`)
  }
}
