/*
 * 作者: Void
 * 创建: 2026-12-19
 *
 * 描述: 获客服务逐项覆盖配置，缺省继承部署环境
 */
import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm'

export const providers = ['hunter', 'tavily', 'importyeti'] as const
export type Provider = typeof providers[number]
export type SettingName = Provider | 'replyAi'
export const modes = ['inherit', 'custom', 'on', 'off'] as const

@Entity('growth_prospect_setting')
export class ProspectSetting {
  @PrimaryColumn({ type: 'varchar', length: 16 })
  name!: SettingName

  @Column({ type: 'varchar', length: 12 })
  mode!: typeof modes[number]

  @Column({ type: 'text', nullable: true, select: false })
  encryptedKey!: string | null

  @Column({ type: 'integer' })
  revision!: number

  @Column({ type: 'uuid' })
  updatedBy!: string

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date
}
