import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * 移除开发示例模块的库表与种子：示例商品表 + 示例商品分类字典（类型与数据）。
 *
 * - CreateDemoTables / DemoSeed 两个迁移文件已随 `modules/demo` 一并移除；
 *   本迁移为已部署库执行清理（迁移是唯一 schema 通道，删表同样走迁移）
 * - 清理均幂等（IF EXISTS / 全量按类型删除），干净库上执行亦无损
 */
export class DemoDrop1797300000000 implements MigrationInterface {
  name = 'DemoDrop1797300000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "demo_product"`)
    await queryRunner.query(`DELETE FROM "system_dict_data" WHERE "dict_type" = 'demo_product_category'`)
    await queryRunner.query(`DELETE FROM "system_dict_type" WHERE "type" = 'demo_product_category'`)
  }

  public async down(): Promise<void> {
    // 开发示例模块已移除，不做回滚（表与种子不再维护）
  }
}
