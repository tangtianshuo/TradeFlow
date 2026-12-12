/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: SKU 历史编码别名实体（pim_sku_code_alias）：留存改码旧编码与外部对照码用于检索反查
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { PIM_ALIAS_TYPE } from '../pim.constants'

@Entity('pim_sku_code_alias')
@Index('uk_pim_sku_alias_code', ['aliasCode'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_pim_sku_alias_sku_id', ['skuId'])
export class PimSkuCodeAliasEntity extends BaseEntity {
  /** 当前指向的 SKU（逻辑外键 pim_sku.id） */
  @Column({ type: 'uuid' })
  skuId: string

  /** 历史旧编码或外部对照编码 */
  @Column({ type: 'varchar', length: 64 })
  aliasCode: string

  /** 类型：1=历史改码留存，2=人工绑定外部别名 */
  @Column({ type: 'smallint', default: PIM_ALIAS_TYPE.RENAME_HISTORY })
  aliasType: number

  /** 改码或绑定说明 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  reason: string | null
}
