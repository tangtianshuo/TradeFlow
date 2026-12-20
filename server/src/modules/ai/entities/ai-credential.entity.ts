/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 凭据保管库实体：站外平台凭据 AES-GCM 加密落库，接口永不回显明文（阶段三 computer use 启用）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('ai_credentials')
// 同员工同平台仅一条有效凭据
@Index('uk_ai_credentials_worker_platform', ['workerId', 'platform'], { where: 'deleted_at IS NULL' })
export class AiCredentialEntity extends BaseEntity {
  /** 归属员工 id */
  @Column({ type: 'uuid' })
  workerId: string

  /** 平台标识（如 alibaba_intl / amazon_seller / whatsapp，小写下划线） */
  @Column({ type: 'varchar', length: 40 })
  platform: string

  /** 加密凭据载荷（AES-GCM 密文，Base64；结构与明文由平台适配器约定） */
  @Column({ type: 'text' })
  encryptedPayload: string

  /** 加密密钥版本（轮换用） */
  @Column({ type: 'int', default: 1 })
  keyVersion: number
}
