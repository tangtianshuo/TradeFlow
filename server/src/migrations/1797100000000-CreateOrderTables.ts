import { MigrationInterface, QueryRunner } from 'typeorm'

export class CreateOrderTables1797100000000 implements MigrationInterface {
  name = 'CreateOrderTables1797100000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ===== 报价域 =====
    await queryRunner.query(`CREATE TABLE "order_quote" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "quote_group_no" character varying(36) NOT NULL, "version_no" integer NOT NULL, "opportunity_id" uuid NOT NULL, "site_id" uuid NOT NULL, "account_id" uuid, "owner_id" uuid, "incoterm" character varying(16) NOT NULL, "named_place" character varying(120) NOT NULL, "payment_terms" character varying(255) NOT NULL, "lead_time_days" integer NOT NULL, "valid_until" TIMESTAMP WITH TIME ZONE NOT NULL, "currency" character varying(8) NOT NULL, "freight_amount" numeric(14,2) DEFAULT '0', "sample_fee" numeric(14,2) DEFAULT '0', "total_amount" numeric(16,2) DEFAULT '0', "estimated_margin_rate" numeric(7,4), "status" smallint NOT NULL DEFAULT '0', "pdf_storage_key" character varying(300), "pdf_sha256" character varying(64), "mail_message_id" uuid, "sent_at" TIMESTAMP WITH TIME ZONE, "frozen_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_order_quote" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_order_quote_group_ver" ON "order_quote" ("quote_group_no", "version_no") WHERE deleted_at IS NULL`)
    await queryRunner.query(`CREATE INDEX "idx_order_quote_site_status" ON "order_quote" ("site_id", "status") `)
    await queryRunner.query(`CREATE INDEX "idx_order_quote_opportunity" ON "order_quote" ("opportunity_id") `)
    await queryRunner.query(`CREATE TABLE "order_quote_item" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "quote_id" uuid NOT NULL, "line_no" integer NOT NULL, "is_custom" boolean NOT NULL, "sku_id" uuid, "sku_version_id" uuid, "sku_code_snapshot" character varying(64), "item_name" character varying(200) NOT NULL, "spec_snapshot" jsonb, "unit" character varying(32) NOT NULL, "moq" integer NOT NULL DEFAULT '1', "quantity" numeric(14,4) NOT NULL, "unit_price" numeric(14,4) NOT NULL, "line_amount" numeric(16,2) DEFAULT '0', "tier_pricing" jsonb, "packing_note" character varying(255), CONSTRAINT "PK_order_quote_item" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_quote_item_quote" ON "order_quote_item" ("quote_id") `)
    await queryRunner.query(`CREATE INDEX "idx_order_quote_item_sku" ON "order_quote_item" ("sku_id") `)
    await queryRunner.query(`CREATE TABLE "order_quote_approval" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "quote_id" uuid NOT NULL, "trigger_reason" character varying(255) NOT NULL, "approver_id" uuid, "status" smallint NOT NULL DEFAULT '0', "comment" character varying(500), "decided_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_order_quote_approval" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_quote_approval_quote" ON "order_quote_approval" ("quote_id", "status") `)
    await queryRunner.query(`CREATE TABLE "order_buyer_confirmation" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "quote_id" uuid NOT NULL, "evidence_type" smallint NOT NULL DEFAULT '1', "mail_message_id" uuid, "evidence_storage_key" character varying(300), "requires_manager_review" boolean NOT NULL DEFAULT false, "reviewed_by" uuid, "review_status" smallint NOT NULL DEFAULT '0', "review_comment" character varying(500), "confirmed_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_order_buyer_confirmation" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_buyer_confirmation_quote" ON "order_buyer_confirmation" ("quote_id", "review_status") `)

    // ===== 订单与履约域 =====
    await queryRunner.query(`CREATE TABLE "order_sales_order" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "order_no" character varying(36) NOT NULL, "source_quote_id" uuid NOT NULL, "site_id" uuid NOT NULL, "opportunity_id" uuid NOT NULL, "account_id" uuid, "contact_id" uuid, "owner_id" uuid NOT NULL, "merchandiser_id" uuid, "finance_id" uuid, "currency" character varying(8) NOT NULL, "base_currency" character varying(8) NOT NULL, "fx_rate" numeric(16,6) DEFAULT '1', "rate_direction" character varying(24) NOT NULL, "fx_locked_at" TIMESTAMP WITH TIME ZONE, "total_amount" numeric(16,2) DEFAULT '0', "total_base_amount" numeric(16,2) DEFAULT '0', "paid_amount" numeric(16,2) DEFAULT '0', "refunded_amount" numeric(16,2) DEFAULT '0', "release_gate_mode" smallint NOT NULL DEFAULT '0', "fulfillment_status" smallint NOT NULL DEFAULT '0', "payment_status" smallint NOT NULL DEFAULT '0', "document_status" smallint NOT NULL DEFAULT '0', "order_status" smallint NOT NULL DEFAULT '0', "closed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_order_sales_order" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_order_sales_no" ON "order_sales_order" ("order_no") WHERE deleted_at IS NULL`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_order_sales_confirmed_quote" ON "order_sales_order" ("source_quote_id") WHERE deleted_at IS NULL`)
    await queryRunner.query(`CREATE INDEX "idx_order_sales_site_status" ON "order_sales_order" ("site_id", "order_status") `)
    await queryRunner.query(`CREATE INDEX "idx_order_sales_account" ON "order_sales_order" ("account_id") `)
    await queryRunner.query(`CREATE TABLE "order_sales_order_item" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "order_id" uuid NOT NULL, "quote_item_id" uuid NOT NULL, "is_custom" boolean NOT NULL, "sku_id" uuid, "sku_version_id" uuid, "sku_code_snapshot" character varying(64), "item_name" character varying(200) NOT NULL, "spec_snapshot" jsonb, "unit" character varying(32) NOT NULL, "ordered_qty" numeric(14,4) NOT NULL, "delivered_qty" numeric(14,4) DEFAULT '0', "unit_price" numeric(14,4) NOT NULL, "line_amount" numeric(16,2) DEFAULT '0', CONSTRAINT "PK_order_sales_order_item" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_sales_item_order" ON "order_sales_order_item" ("order_id") `)
    await queryRunner.query(`CREATE INDEX "idx_order_sales_item_quote_item" ON "order_sales_order_item" ("quote_item_id") `)
    await queryRunner.query(`CREATE TABLE "order_fulfillment_batch" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "order_id" uuid NOT NULL, "batch_no" integer NOT NULL, "planned_ship_date" date, "actual_ship_date" date, "delivered_at" TIMESTAMP WITH TIME ZONE, "carrier_name" character varying(100), "tracking_no" character varying(120), "status" smallint NOT NULL DEFAULT '0', "delivery_proof_key" character varying(300), "delay_reason" character varying(255), CONSTRAINT "PK_order_fulfillment_batch" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_order_fulfill_batch_no" ON "order_fulfillment_batch" ("order_id", "batch_no") WHERE deleted_at IS NULL`)
    await queryRunner.query(`CREATE INDEX "idx_order_fulfill_batch_status" ON "order_fulfillment_batch" ("order_id", "status") `)
    await queryRunner.query(`CREATE TABLE "order_fulfillment_item" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "batch_id" uuid NOT NULL, "order_item_id" uuid NOT NULL, "shipped_qty" numeric(14,4) NOT NULL, CONSTRAINT "PK_order_fulfillment_item" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_fulfill_item_batch" ON "order_fulfillment_item" ("batch_id") `)
    await queryRunner.query(`CREATE INDEX "idx_order_fulfill_item_order_item" ON "order_fulfillment_item" ("order_item_id") `)
    await queryRunner.query(`CREATE TABLE "order_document" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "order_id" uuid NOT NULL, "batch_id" uuid, "doc_type" smallint NOT NULL DEFAULT '1', "file_name" character varying(200) NOT NULL, "storage_key" character varying(300) NOT NULL, "release_status" smallint NOT NULL DEFAULT '0', "released_by" uuid, "released_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_order_document" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_document_order_type" ON "order_document" ("order_id", "doc_type") `)
    await queryRunner.query(`CREATE INDEX "idx_order_document_batch" ON "order_document" ("batch_id") `)

    // ===== 资金成本域 =====
    await queryRunner.query(`CREATE TABLE "order_receivable_plan" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "order_id" uuid NOT NULL, "phase_name" character varying(64) NOT NULL, "batch_id" uuid, "due_date" date NOT NULL, "currency" character varying(8) NOT NULL, "expected_amount" numeric(16,2) NOT NULL, "allocated_amount" numeric(16,2) DEFAULT '0', "status" smallint NOT NULL DEFAULT '0', CONSTRAINT "PK_order_receivable_plan" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_receivable_plan_order" ON "order_receivable_plan" ("order_id", "status") `)
    await queryRunner.query(`CREATE INDEX "idx_order_receivable_plan_batch" ON "order_receivable_plan" ("batch_id") `)
    await queryRunner.query(`CREATE TABLE "order_payment_receipt" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "order_id" uuid NOT NULL, "receipt_type" smallint NOT NULL DEFAULT '1', "currency" character varying(8) NOT NULL, "original_amount" numeric(16,2) NOT NULL, "bank_fee" numeric(14,2) DEFAULT '0', "base_currency" character varying(8) NOT NULL, "fx_rate" numeric(16,6) NOT NULL, "rate_direction" character varying(24) NOT NULL, "base_amount" numeric(16,2) NOT NULL, "fx_locked_at" TIMESTAMP WITH TIME ZONE, "received_at" TIMESTAMP WITH TIME ZONE NOT NULL, "voucher_storage_key" character varying(300), "verified_by" uuid NOT NULL, CONSTRAINT "PK_order_payment_receipt" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_payment_receipt_order" ON "order_payment_receipt" ("order_id", "receipt_type") `)
    await queryRunner.query(`CREATE TABLE "order_payment_allocation" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "receipt_id" uuid NOT NULL, "plan_id" uuid NOT NULL, "allocated_amount" numeric(16,2) NOT NULL, CONSTRAINT "PK_order_payment_allocation" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_payment_allocation_receipt" ON "order_payment_allocation" ("receipt_id") `)
    await queryRunner.query(`CREATE INDEX "idx_order_payment_allocation_plan" ON "order_payment_allocation" ("plan_id") `)
    await queryRunner.query(`CREATE TABLE "order_cost_item" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "order_id" uuid NOT NULL, "cost_stage" smallint NOT NULL DEFAULT '1', "cost_category" smallint NOT NULL DEFAULT '1', "vendor_name" character varying(120), "currency" character varying(8) NOT NULL, "original_amount" numeric(16,2) NOT NULL, "base_currency" character varying(8) NOT NULL, "fx_rate" numeric(16,6) NOT NULL, "rate_direction" character varying(24) NOT NULL, "base_amount" numeric(16,2) NOT NULL, "fx_locked_at" TIMESTAMP WITH TIME ZONE, "remark" character varying(255), CONSTRAINT "PK_order_cost_item" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_cost_item_order_stage" ON "order_cost_item" ("order_id", "cost_stage") `)
    await queryRunner.query(`CREATE TABLE "order_change_record" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "order_id" uuid NOT NULL, "change_type" smallint NOT NULL DEFAULT '1', "diff_snapshot" jsonb NOT NULL, "reason" character varying(500) NOT NULL, "approval_status" smallint NOT NULL DEFAULT '0', "approved_by" uuid, "approval_comment" character varying(500), CONSTRAINT "PK_order_change_record" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_order_change_record_order" ON "order_change_record" ("order_id", "approval_status") `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // ===== 资金成本域（逆序） =====
    await queryRunner.query(`DROP INDEX "public"."idx_order_change_record_order"`)
    await queryRunner.query(`DROP TABLE "order_change_record"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_cost_item_order_stage"`)
    await queryRunner.query(`DROP TABLE "order_cost_item"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_payment_allocation_plan"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_payment_allocation_receipt"`)
    await queryRunner.query(`DROP TABLE "order_payment_allocation"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_payment_receipt_order"`)
    await queryRunner.query(`DROP TABLE "order_payment_receipt"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_receivable_plan_batch"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_receivable_plan_order"`)
    await queryRunner.query(`DROP TABLE "order_receivable_plan"`)

    // ===== 订单与履约域（逆序） =====
    await queryRunner.query(`DROP INDEX "public"."idx_order_document_batch"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_document_order_type"`)
    await queryRunner.query(`DROP TABLE "order_document"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_fulfill_item_order_item"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_fulfill_item_batch"`)
    await queryRunner.query(`DROP TABLE "order_fulfillment_item"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_fulfill_batch_status"`)
    await queryRunner.query(`DROP INDEX "public"."uk_order_fulfill_batch_no"`)
    await queryRunner.query(`DROP TABLE "order_fulfillment_batch"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_sales_item_quote_item"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_sales_item_order"`)
    await queryRunner.query(`DROP TABLE "order_sales_order_item"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_sales_account"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_sales_site_status"`)
    await queryRunner.query(`DROP INDEX "public"."uk_order_sales_confirmed_quote"`)
    await queryRunner.query(`DROP INDEX "public"."uk_order_sales_no"`)
    await queryRunner.query(`DROP TABLE "order_sales_order"`)

    // ===== 报价域（逆序） =====
    await queryRunner.query(`DROP INDEX "public"."idx_order_buyer_confirmation_quote"`)
    await queryRunner.query(`DROP TABLE "order_buyer_confirmation"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_quote_approval_quote"`)
    await queryRunner.query(`DROP TABLE "order_quote_approval"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_quote_item_sku"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_quote_item_quote"`)
    await queryRunner.query(`DROP TABLE "order_quote_item"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_quote_opportunity"`)
    await queryRunner.query(`DROP INDEX "public"."idx_order_quote_site_status"`)
    await queryRunner.query(`DROP INDEX "public"."uk_order_quote_group_ver"`)
    await queryRunner.query(`DROP TABLE "order_quote"`)
  }
}
