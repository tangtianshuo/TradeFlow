/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 独立站迁移 P1-A 数据库迁移：扩展 PIM/CMS 站点商品、白名单 SKU、有序素材、外链、站点分类树、目录投影与迁移映射表
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class SiteMigrationP1Schema1799100000000 implements MigrationInterface {
  name = 'SiteMigrationP1Schema1799100000000'

  async up(queryRunner: QueryRunner): Promise<void> {
    // 1. 扩展 pim_product
    await queryRunner.query(`
      ALTER TABLE "pim_product"
        ADD COLUMN "source_key" varchar(120),
        ADD COLUMN "model" varchar(120),
        ADD COLUMN "manufacturer_model" varchar(120),
        ADD COLUMN "material" varchar(120),
        ADD COLUMN "features_i18n" jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN "applications" jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN "parameters" jsonb NOT NULL DEFAULT '[]'::jsonb
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uk_pim_product_source_key"
        ON "pim_product" ("source_key")
        WHERE source_key IS NOT NULL AND deleted_at IS NULL
    `)

    // 2. 扩展 pim_site_product
    await queryRunner.query(`
      ALTER TABLE "pim_site_product"
        ADD COLUMN "public_locales" jsonb NOT NULL DEFAULT '["en"]'::jsonb,
        ADD COLUMN "faq_i18n" jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN "home_promoted" boolean NOT NULL DEFAULT false,
        ADD COLUMN "whatsapp_override" varchar(32),
        ADD COLUMN "whatsapp_override_region" varchar(16),
        ADD COLUMN "extra_config" jsonb NOT NULL DEFAULT '{}'::jsonb
    `)

    // 3. 新增 pim_site_product_sku（站点展示 SKU 白名单）
    await queryRunner.query(`
      CREATE TABLE "pim_site_product_sku" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "creator" uuid,
        "create_time" timestamptz NOT NULL DEFAULT now(),
        "updater" uuid,
        "update_time" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "site_id" uuid NOT NULL,
        "site_product_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "sku_id" uuid NOT NULL,
        "sort" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_pim_site_product_sku" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uk_pim_site_product_sku"
        ON "pim_site_product_sku" ("site_product_id", "sku_id")
        WHERE deleted_at IS NULL
    `)
    await queryRunner.query(`
      CREATE INDEX "idx_pim_site_product_sku_site_sku"
        ON "pim_site_product_sku" ("site_id", "sku_id")
    `)

    // 4. 新增 pim_media_asset 与 pim_entity_media
    await queryRunner.query(`
      CREATE TABLE "pim_media_asset" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "creator" uuid,
        "create_time" timestamptz NOT NULL DEFAULT now(),
        "updater" uuid,
        "update_time" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "site_id" uuid,
        "storage_key" varchar(400) NOT NULL,
        "sha256" varchar(64) NOT NULL,
        "mime_type" varchar(100) NOT NULL,
        "file_size" bigint NOT NULL DEFAULT 0,
        "original_filename" varchar(255),
        "legacy_public_path" varchar(400),
        "alt_i18n" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "is_public" boolean NOT NULL DEFAULT false,
        "locale" varchar(16),
        "version" varchar(32),
        CONSTRAINT "PK_pim_media_asset" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uk_pim_media_asset_legacy_path"
        ON "pim_media_asset" ("legacy_public_path")
        WHERE legacy_public_path IS NOT NULL AND deleted_at IS NULL
    `)
    await queryRunner.query(`CREATE INDEX "idx_pim_media_asset_sha256" ON "pim_media_asset" ("sha256")`)
    await queryRunner.query(`CREATE INDEX "idx_pim_media_asset_site_public" ON "pim_media_asset" ("site_id", "is_public")`)

    await queryRunner.query(`
      CREATE TABLE "pim_entity_media" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "creator" uuid,
        "create_time" timestamptz NOT NULL DEFAULT now(),
        "updater" uuid,
        "update_time" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "entity_type" varchar(32) NOT NULL,
        "entity_id" uuid NOT NULL,
        "asset_id" uuid NOT NULL,
        "media_role" varchar(24) NOT NULL,
        "sort" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_pim_entity_media" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uk_pim_entity_media"
        ON "pim_entity_media" ("entity_type", "entity_id", "asset_id", "media_role")
        WHERE deleted_at IS NULL
    `)
    await queryRunner.query(`
      CREATE INDEX "idx_pim_entity_media_lookup"
        ON "pim_entity_media" ("entity_type", "entity_id", "media_role", "sort")
    `)

    // 5. 新增 pim_site_external_link
    await queryRunner.query(`
      CREATE TABLE "pim_site_external_link" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "creator" uuid,
        "create_time" timestamptz NOT NULL DEFAULT now(),
        "updater" uuid,
        "update_time" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "site_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "sku_id" uuid,
        "platform" varchar(64) NOT NULL,
        "kind" varchar(16) NOT NULL,
        "url" varchar(1000) NOT NULL,
        "enabled" boolean NOT NULL DEFAULT false,
        "sort" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_pim_site_external_link" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(`
      CREATE INDEX "idx_pim_site_external_link_lookup"
        ON "pim_site_external_link" ("site_id", "product_id", "enabled")
    `)

    // 6. 扩展 cms_site
    await queryRunner.query(`
      ALTER TABLE "cms_site"
        ADD COLUMN "url_locale_mode" varchar(16) NOT NULL DEFAULT 'prefix',
        ADD COLUMN "site_config" jsonb NOT NULL DEFAULT '{}'::jsonb
    `)

    // 7. 新增 cms_site_category 与 cms_site_product_category
    await queryRunner.query(`
      CREATE TABLE "cms_site_category" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "creator" uuid,
        "create_time" timestamptz NOT NULL DEFAULT now(),
        "updater" uuid,
        "update_time" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "site_id" uuid NOT NULL,
        "parent_id" uuid,
        "slug" varchar(120) NOT NULL,
        "name_i18n" jsonb NOT NULL,
        "description_i18n" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "image_asset_id" uuid,
        "seo_i18n" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "buying_guide_i18n" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "comparison_parameters_i18n" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "sort" integer NOT NULL DEFAULT 0,
        "is_enabled" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_cms_site_category" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uk_cms_site_category_slug"
        ON "cms_site_category" ("site_id", "slug")
        WHERE deleted_at IS NULL
    `)
    await queryRunner.query(`
      CREATE INDEX "idx_cms_site_category_parent"
        ON "cms_site_category" ("site_id", "parent_id", "sort")
    `)

    await queryRunner.query(`
      CREATE TABLE "cms_site_product_category" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "creator" uuid,
        "create_time" timestamptz NOT NULL DEFAULT now(),
        "updater" uuid,
        "update_time" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "site_id" uuid NOT NULL,
        "site_product_id" uuid NOT NULL,
        "category_id" uuid NOT NULL,
        "sort" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_cms_site_product_category" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uk_cms_site_product_category"
        ON "cms_site_product_category" ("site_product_id", "category_id")
        WHERE deleted_at IS NULL
    `)
    await queryRunner.query(`
      CREATE INDEX "idx_cms_site_product_category_cat"
        ON "cms_site_product_category" ("site_id", "category_id")
    `)

    // 8. 新增 cms_publish_catalog_snapshot（版本化目录公开投影）
    await queryRunner.query(`
      CREATE TABLE "cms_publish_catalog_snapshot" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "creator" uuid,
        "create_time" timestamptz NOT NULL DEFAULT now(),
        "updater" uuid,
        "update_time" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "release_id" uuid NOT NULL,
        "site_id" uuid NOT NULL,
        "version_no" integer NOT NULL,
        "source_catalog_release_id" uuid,
        "catalog_payload" jsonb,
        "product_count" integer NOT NULL DEFAULT 0,
        "sku_count" integer NOT NULL DEFAULT 0,
        "content_hash" varchar(64) NOT NULL,
        CONSTRAINT "PK_cms_publish_catalog_snapshot" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uk_cms_catalog_snapshot_release"
        ON "cms_publish_catalog_snapshot" ("release_id")
        WHERE deleted_at IS NULL
    `)
    await queryRunner.query(`
      CREATE INDEX "idx_cms_catalog_snapshot_site_ver"
        ON "cms_publish_catalog_snapshot" ("site_id", "version_no")
    `)

    // 9. 新增 cms_legacy_migration_map（历史迁移幂等映射表）
    await queryRunner.query(`
      CREATE TABLE "cms_legacy_migration_map" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "creator" uuid,
        "create_time" timestamptz NOT NULL DEFAULT now(),
        "updater" uuid,
        "update_time" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "legacy_instance" varchar(64) NOT NULL,
        "entity_type" varchar(32) NOT NULL,
        "legacy_id" varchar(120) NOT NULL,
        "site_id" uuid,
        "target_id" uuid NOT NULL,
        "source_version" varchar(64),
        "source_hash" varchar(64) NOT NULL,
        "import_batch_id" varchar(64),
        CONSTRAINT "PK_cms_legacy_migration_map" PRIMARY KEY ("id")
      )
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uk_cms_legacy_migration_map"
        ON "cms_legacy_migration_map" (
          "legacy_instance",
          "entity_type",
          "legacy_id",
          COALESCE("site_id", '00000000-0000-0000-0000-000000000000'::uuid)
        )
        WHERE deleted_at IS NULL
    `)
    await queryRunner.query(`
      CREATE INDEX "idx_cms_legacy_map_lookup"
        ON "cms_legacy_migration_map" ("legacy_instance", "entity_type", "legacy_id", "site_id")
    `)
    await queryRunner.query(`
      CREATE INDEX "idx_cms_legacy_map_target"
        ON "cms_legacy_migration_map" ("entity_type", "target_id")
    `)
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "cms_legacy_migration_map"')
    await queryRunner.query('DROP TABLE IF EXISTS "cms_publish_catalog_snapshot"')
    await queryRunner.query('DROP TABLE IF EXISTS "cms_site_product_category"')
    await queryRunner.query('DROP TABLE IF EXISTS "cms_site_category"')
    await queryRunner.query(`
      ALTER TABLE "cms_site"
        DROP COLUMN IF EXISTS "site_config",
        DROP COLUMN IF EXISTS "url_locale_mode"
    `)
    await queryRunner.query('DROP TABLE IF EXISTS "pim_site_external_link"')
    await queryRunner.query('DROP TABLE IF EXISTS "pim_entity_media"')
    await queryRunner.query('DROP TABLE IF EXISTS "pim_media_asset"')
    await queryRunner.query('DROP TABLE IF EXISTS "pim_site_product_sku"')
    await queryRunner.query(`
      ALTER TABLE "pim_site_product"
        DROP COLUMN IF EXISTS "extra_config",
        DROP COLUMN IF EXISTS "whatsapp_override_region",
        DROP COLUMN IF EXISTS "whatsapp_override",
        DROP COLUMN IF EXISTS "home_promoted",
        DROP COLUMN IF EXISTS "faq_i18n",
        DROP COLUMN IF EXISTS "public_locales"
    `)
    await queryRunner.query('DROP INDEX IF EXISTS "uk_pim_product_source_key"')
    await queryRunner.query(`
      ALTER TABLE "pim_product"
        DROP COLUMN IF EXISTS "parameters",
        DROP COLUMN IF EXISTS "applications",
        DROP COLUMN IF EXISTS "features_i18n",
        DROP COLUMN IF EXISTS "material",
        DROP COLUMN IF EXISTS "manufacturer_model",
        DROP COLUMN IF EXISTS "model",
        DROP COLUMN IF EXISTS "source_key"
    `)
  }
}
