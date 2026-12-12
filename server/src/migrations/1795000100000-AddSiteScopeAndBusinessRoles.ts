/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 迁移：为 system_roles 补充 data_scope 列、新建 system_user_site_scope 表及索引、写入 P0 六个预置业务角色
 */
import { MigrationInterface, QueryRunner } from 'typeorm'

import {
  DATA_SCOPE_ALL,
  DATA_SCOPE_SELF,
  DATA_SCOPE_SITE,
  DATA_SCOPE_TEAM,
  ROLE_BOSS_CODE,
  ROLE_BOSS_ID,
  ROLE_FINANCE_CODE,
  ROLE_FINANCE_ID,
  ROLE_MERCHANDISER_CODE,
  ROLE_MERCHANDISER_ID,
  ROLE_SALES_MANAGER_CODE,
  ROLE_SALES_MANAGER_ID,
  ROLE_SALES_REP_CODE,
  ROLE_SALES_REP_ID,
  ROLE_SITE_OPS_CODE,
  ROLE_SITE_OPS_ID,
  SUPER_ADMIN_ROLE_CODE,
  SUPER_ADMIN_ROLE_ID,
} from '../modules/system/system.constants'

export class AddSiteScopeAndBusinessRoles1795000100000 implements MigrationInterface {
  name = 'AddSiteScopeAndBusinessRoles1795000100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "system_roles" ADD "data_scope" smallint NOT NULL DEFAULT '${DATA_SCOPE_SELF}'`,
    )
    await queryRunner.query(
      `UPDATE "system_roles" SET "data_scope" = $1 WHERE "id" = $2 OR "code" = $3`,
      [DATA_SCOPE_ALL, SUPER_ADMIN_ROLE_ID, SUPER_ADMIN_ROLE_CODE],
    )

    await queryRunner.query(
      `CREATE TABLE "system_user_site_scope" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "user_id" uuid NOT NULL, "site_id" uuid NOT NULL, "is_default" boolean NOT NULL DEFAULT false, "remark" character varying(255), CONSTRAINT "PK_system_user_site_scope" PRIMARY KEY ("id"))`,
    )
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uk_system_user_site_scope_user_site" ON "system_user_site_scope" ("user_id", "site_id") WHERE deleted_at IS NULL`,
    )
    await queryRunner.query(
      `CREATE INDEX "idx_system_user_site_scope_site_id" ON "system_user_site_scope" ("site_id")`,
    )

    await queryRunner.query(
      `INSERT INTO "system_roles" ("id", "name", "code", "data_scope", "sort", "status", "remark")
       VALUES
         ($1, $2, $3, $4, $5, $6, $7),
         ($8, $9, $10, $11, $12, $13, $14),
         ($15, $16, $17, $18, $19, $20, $21),
         ($22, $23, $24, $25, $26, $27, $28),
         ($29, $30, $31, $32, $33, $34, $35),
         ($36, $37, $38, $39, $40, $41, $42)`,
      [
        ROLE_BOSS_ID, '老板 / 经营负责人', ROLE_BOSS_CODE, DATA_SCOPE_ALL, 1, true, '查看全企业经营看板、漏斗、回款毛利、异常队列，按权限下钻与审批重大订单变更',
        ROLE_SITE_OPS_ID, '站群运营', ROLE_SITE_OPS_CODE, DATA_SCOPE_SITE, 2, true, '管理授权站点模板、选品上架、双语页面区块、发布、推广活动、AI 草稿与 GSC 监测',
        ROLE_SALES_MANAGER_ID, '销售主管', ROLE_SALES_MANAGER_CODE, DATA_SCOPE_TEAM, 3, true, '配置分单与 SLA、管理公海池、超时升级、跨站撞单裁决、离职交接与异常报价审批',
        ROLE_SALES_REP_ID, '业务员 / 客户负责人', ROLE_SALES_REP_CODE, DATA_SCOPE_SELF, 4, true, '接单、跟进、品牌发信、多版本报价、转单、本人客户售后与一对一定向推荐',
        ROLE_MERCHANDISER_ID, '订单跟单', ROLE_MERCHANDISER_CODE, DATA_SCOPE_SELF, 5, true, '维护获分配订单的备货、验货、分批出货、单证归档与放单操作',
        ROLE_FINANCE_ID, '财务', ROLE_FINANCE_CODE, DATA_SCOPE_SITE, 6, true, '核实到账、分摊销账、维护锁汇、确认成本与退款对账',
      ],
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "system_roles" WHERE "id" IN ($1, $2, $3, $4, $5, $6)`,
      [
        ROLE_BOSS_ID,
        ROLE_SITE_OPS_ID,
        ROLE_SALES_MANAGER_ID,
        ROLE_SALES_REP_ID,
        ROLE_MERCHANDISER_ID,
        ROLE_FINANCE_ID,
      ],
    )
    await queryRunner.query(`DROP INDEX "public"."idx_system_user_site_scope_site_id"`)
    await queryRunner.query(`DROP INDEX "public"."uk_system_user_site_scope_user_site"`)
    await queryRunner.query(`DROP TABLE "system_user_site_scope"`)
    await queryRunner.query(`ALTER TABLE "system_roles" DROP COLUMN "data_scope"`)
  }
}
