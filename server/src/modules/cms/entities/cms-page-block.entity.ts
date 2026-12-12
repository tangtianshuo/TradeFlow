/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 页面区块实体（cms_page_block）：有序编排页面组件、双语文案及站点覆写标识
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('cms_page_block')
@Index('idx_cms_page_block_page_sort', ['pageId', 'sort'])
export class CmsPageBlockEntity extends BaseEntity {
  /** 所属站点（冗余便于按站查询与权限校验） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 所属页面（逻辑外键 cms_page.id） */
  @Column({ type: 'uuid' })
  pageId: string

  /** 区块稳定标识（用于模板更新覆写对比） */
  @Column({ type: 'varchar', length: 80 })
  blockKey: string

  /** 区块组件类型（如 HERO、PRODUCT_GRID 等） */
  @Column({ type: 'varchar', length: 40 })
  blockType: string

  /** 是否已被站点人工覆写 */
  @Column({ type: 'boolean', default: false })
  isOverridden: boolean

  /** 样式/布局/绑定集合 ID 配置 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  config: Record<string, unknown>

  /** 双语区块文案与图片引用 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  contentI18n: Record<string, unknown>

  /** 区块顺序 */
  @Column({ type: 'integer', default: 0 })
  sort: number

  /** 是否展示 */
  @Column({ type: 'boolean', default: true })
  isVisible: boolean
}
