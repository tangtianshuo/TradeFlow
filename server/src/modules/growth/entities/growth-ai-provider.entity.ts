/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: AI 模型配置实体（growth_ai_provider）：管理 OpenAI 兼容模型接入点与 AES-256-GCM 加密 API Key
 */
import { Column, Entity } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { GROWTH_AI_PROVIDER_TYPE, GROWTH_ENABLE_STATUS } from '../growth.constants'

@Entity('growth_ai_provider')
export class GrowthAiProviderEntity extends BaseEntity {
  /** 配置名称 */
  @Column({ type: 'varchar', length: 80 })
  name: string

  /** 接口协议类型 */
  @Column({ type: 'varchar', length: 32, default: GROWTH_AI_PROVIDER_TYPE.OPENAI_COMPATIBLE })
  providerType: string

  /** API Base URL */
  @Column({ type: 'varchar', length: 255 })
  baseUrl: string

  /** 模型标识（如 gpt-4o-mini） */
  @Column({ type: 'varchar', length: 80 })
  modelName: string

  /** AES-256-GCM 加密密文 */
  @Column({ type: 'text' })
  apiKeyEncrypted: string

  /** 是否默认模型 */
  @Column({ type: 'boolean', default: false })
  isDefault: boolean

  /** 状态：1=启用，0=停用 */
  @Column({ type: 'smallint', default: GROWTH_ENABLE_STATUS.ENABLED })
  status: number
}
