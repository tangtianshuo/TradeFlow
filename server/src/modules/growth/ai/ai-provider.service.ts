/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: AI 提供商配置服务：管理 OpenAI 兼容模型、AES-256-GCM 密钥加密落库及接口脱敏掩码展示
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import type { DataSource, Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { GrowthAiProviderEntity } from '../entities/growth-ai-provider.entity'
import { GrowthErrorCode } from '../error-codes'
import { GROWTH_AI_PROVIDER_TYPE, GROWTH_ENABLE_STATUS } from '../growth.constants'
import type {
  AiProviderCreateDto,
  AiProviderPageDto,
  AiProviderUpdateDto,
  AiProviderVo,
} from './dto/ai.dto'

/** 将明文 API Key 脱敏为掩码形态（如 sk-****1234） */
export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim()
  if (!trimmed || trimmed.length <= 4)
    return '****'
  if (trimmed.length <= 8)
    return `${trimmed.slice(0, 2)}****${trimmed.slice(-2)}`
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`
}

@Injectable()
export class GrowthAiProviderService {
  constructor(
    @InjectRepository(GrowthAiProviderEntity)
    private readonly providerRepository: Repository<GrowthAiProviderEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly credentialsCryptoService: CredentialsCryptoService,
  ) {}

  /** 分页查询 AI 提供商配置（严禁返回明文或密文 Key，仅返回脱敏掩码） */
  async getPage(dto: AiProviderPageDto): Promise<PageResult<AiProviderVo>> {
    const qb = this.providerRepository
      .createQueryBuilder('provider')
      .orderBy('provider.isDefault', 'DESC')
      .addOrderBy('provider.createTime', 'DESC')

    if (dto.status !== undefined)
      qb.andWhere('provider.status = :status', { status: dto.status })

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(item => this.toVo(item)),
      total,
    }
  }

  /** 创建 AI 模型配置 */
  async create(dto: AiProviderCreateDto): Promise<AiProviderVo> {
    const encryptedKey = this.credentialsCryptoService.encrypt(dto.apiKey.trim())
    const isDefault = dto.isDefault ?? false

    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(GrowthAiProviderEntity)
      if (isDefault) {
        await repo
          .createQueryBuilder()
          .update(GrowthAiProviderEntity)
          .set({ isDefault: false })
          .where('is_default = true AND deleted_at IS NULL')
          .execute()
      }

      const entity = repo.create({
        name: dto.name.trim(),
        providerType: dto.providerType ?? GROWTH_AI_PROVIDER_TYPE.OPENAI_COMPATIBLE,
        baseUrl: dto.baseUrl.trim().replace(/\/+$/, ''),
        modelName: dto.modelName.trim(),
        apiKeyEncrypted: encryptedKey,
        isDefault,
        status: dto.status ?? GROWTH_ENABLE_STATUS.ENABLED,
      })

      return repo.save(entity)
    })

    return this.toVo(saved)
  }

  /** 更新 AI 模型配置 */
  async update(id: string, dto: AiProviderUpdateDto): Promise<AiProviderVo> {
    const existing = await this.getExists(id)

    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(GrowthAiProviderEntity)

      if (dto.isDefault === true && !existing.isDefault) {
        await repo
          .createQueryBuilder()
          .update(GrowthAiProviderEntity)
          .set({ isDefault: false })
          .where('is_default = true AND id <> :id AND deleted_at IS NULL', { id })
          .execute()
      }

      if (dto.name !== undefined)
        existing.name = dto.name.trim()
      if (dto.baseUrl !== undefined)
        existing.baseUrl = dto.baseUrl.trim().replace(/\/+$/, '')
      if (dto.modelName !== undefined)
        existing.modelName = dto.modelName.trim()
      if (dto.apiKey?.trim())
        existing.apiKeyEncrypted = this.credentialsCryptoService.encrypt(dto.apiKey.trim())
      if (dto.isDefault !== undefined)
        existing.isDefault = dto.isDefault
      if (dto.status !== undefined)
        existing.status = dto.status

      return repo.save(existing)
    })

    return this.toVo(saved)
  }

  async getExists(id: string): Promise<GrowthAiProviderEntity> {
    const provider = await this.providerRepository.findOne({ where: { id } })
    if (!provider) {
      throw businessError(GrowthErrorCode.AI_PROVIDER_NOT_EXISTS.message, {
        code: GrowthErrorCode.AI_PROVIDER_NOT_EXISTS,
      })
    }
    return provider
  }

  toVo(entity: GrowthAiProviderEntity): AiProviderVo {
    let apiKeyMask = '****'
    try {
      const plain = this.credentialsCryptoService.decrypt(entity.apiKeyEncrypted)
      apiKeyMask = maskApiKey(plain)
    }
    catch {
      apiKeyMask = '****'
    }

    return {
      id: entity.id,
      name: entity.name,
      providerType: entity.providerType,
      baseUrl: entity.baseUrl,
      modelName: entity.modelName,
      apiKeyMask,
      isDefault: entity.isDefault,
      status: entity.status,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }
}
