/*
 * 作者: Void
 * 创建: 2026-12-19
 *
 * 描述: 统一解析获客来源与回复分析配置，按需解密，不缓存凭据
 */
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { DataSource } from 'typeorm'

import { ProspectSetting, providers, type Provider, type SettingName } from './setting.entity'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import { GrowthAiProviderEntity } from '../entities/growth-ai-provider.entity'
import { GROWTH_ENABLE_STATUS } from '../growth.constants'

interface Change {
  mode: ProspectSetting['mode']
  revision: number
  apiKey?: string
}

@Injectable()
export class ProspectSettings {
  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly crypto: CredentialsCryptoService,
  ) {}

  daily(name: Provider) {
    const limit = Number(this.config.get('prospect.' + name + 'Limit'))
    return Number.isSafeInteger(limit) && limit > 0 ? limit : 0
  }

  private envKey(name: Provider) {
    const key = this.config.get<string>('prospect.' + name + 'Key')?.trim() ?? ''
    return name === 'hunter' && key === 'test-api-key' ? '' : key
  }

  private resolve(name: Provider, row?: ProspectSetting | null) {
    if (!row || row.mode === 'inherit') return this.envKey(name)
    if (row.mode !== 'custom' || !row.encryptedKey) return ''
    try {
      return this.crypto.decrypt(row.encryptedKey)
    }
    catch {
      return ''
    }
  }

  private get(name: SettingName) {
    return this.db.getRepository(ProspectSetting).findOne({
      where: { name },
      select: { name: true, revision: true, mode: true, encryptedKey: true },
    })
  }

  async token(name: Provider) {
    if (!this.daily(name)) return ''
    return this.resolve(name, await this.get(name))
  }

  async replyEnabled() {
    const row = await this.get('replyAi')
    return !row || row.mode === 'inherit'
      ? this.config.get<boolean>('prospect.replyAi') === true
      : row.mode === 'on'
  }

  async status() {
    const services = await Promise.all(providers.map(async (name) => {
      const row = await this.get(name)
      const daily = this.daily(name)
      const configured = Boolean(this.resolve(name, row))
      return {
        name, daily, configured, enabled: configured && daily > 0,
        mode: row?.mode ?? 'inherit', revision: row?.revision ?? 0,
        environment: Boolean(this.envKey(name)),
      }
    }))
    const row = await this.get('replyAi')
    const environment = this.config.get<boolean>('prospect.replyAi') === true
    const modelReady = await this.db.getRepository(GrowthAiProviderEntity)
      .existsBy({ status: GROWTH_ENABLE_STATUS.ENABLED })
    return {
      services,
      replyAi: {
        modelReady, environment, revision: row?.revision ?? 0, mode: row?.mode ?? 'inherit',
        enabled: !row || row.mode === 'inherit' ? environment : row.mode === 'on',
      },
    }
  }

  async update(name: SettingName, input: Change, user: string) {
    const { mode, revision, apiKey } = input
    if ((mode === 'on' && name !== 'replyAi') || (mode === 'custom' && name === 'replyAi'))
      throw businessError('配置方式与服务不匹配')
    if (mode !== 'custom' && apiKey !== undefined) throw businessError('当前操作不能携带密钥')
    const key = apiKey?.trim()
    if (mode === 'custom' && (!key || !/^[!-~]{8,512}$/.test(key) || key === 'test-api-key'))
      throw businessError('请填写有效的 API Key，不能包含空格、换行或测试占位值')

    const repo = this.db.getRepository(ProspectSetting)
    const values = {
      mode, revision: revision + 1, updatedBy: user,
      encryptedKey: mode === 'custom' && key ? this.crypto.encrypt(key) : null,
    }
    // 首次配置使用唯一键防并发插入，后续只允许更新读取时的版本。
    const changed = revision === 0
      ? (await repo.createQueryBuilder().insert().values({ name, ...values })
          .orIgnore().returning('name').execute()).raw as unknown[]
      : (await repo.update({ name, revision }, values)).affected
    if (!(Array.isArray(changed) ? changed.length : changed))
      throw businessError('配置已被其他管理员修改，请刷新后重试', { status: 409 })
  }
}
