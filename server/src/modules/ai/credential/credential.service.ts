/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 凭据保管库服务：录入加密落库、分页出参脱敏与按需解密（阶段三 computer use 注入用）
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { AiCredentialEntity } from '../entities/ai-credential.entity'
import { AiErrorCode } from '../error-codes'
import { AiWorkerService } from '../worker/worker.service'
import type { CredentialCreateDto, CredentialPageDto, CredentialUpdateDto, CredentialVo } from './dto/credential.dto'

@Injectable()
export class AiCredentialService {
  constructor(
    @InjectRepository(AiCredentialEntity)
    private readonly credentialRepository: Repository<AiCredentialEntity>,
    private readonly credentialsCryptoService: CredentialsCryptoService,
    private readonly workerService: AiWorkerService,
  ) {}

  /** 分页查询（仅元数据，无密文无明文） */
  async getPage(dto: CredentialPageDto): Promise<PageResult<CredentialVo>> {
    const qb = this.credentialRepository
      .createQueryBuilder('credential')
      .orderBy('credential.createTime', 'DESC')

    if (dto.workerId)
      qb.andWhere('credential.workerId = :workerId', { workerId: dto.workerId })

    const [list, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return { list: list.map(item => this.toVo(item)), total }
  }

  /** 录入凭据：明文经 AES-GCM 加密落库，同员工同平台唯一 */
  async create(dto: CredentialCreateDto): Promise<string> {
    await this.workerService.getDetail(dto.workerId)

    const duplicate = await this.credentialRepository.findOne({
      where: { workerId: dto.workerId, platform: dto.platform },
    })
    if (duplicate) {
      throw businessError(AiErrorCode.CREDENTIAL_PLATFORM_DUPLICATE.message, {
        code: AiErrorCode.CREDENTIAL_PLATFORM_DUPLICATE,
      })
    }

    const credential = await this.credentialRepository.save(
      this.credentialRepository.create({
        workerId: dto.workerId,
        platform: dto.platform,
        encryptedPayload: this.credentialsCryptoService.encrypt(JSON.stringify(dto.payload)),
        keyVersion: dto.keyVersion ?? 1,
      }),
    )
    return credential.id
  }

  /** 更新凭据载荷（全量覆盖重加密） */
  async update(id: string, dto: CredentialUpdateDto): Promise<void> {
    const credential = await this.getExistsCredential(id)
    credential.encryptedPayload = this.credentialsCryptoService.encrypt(JSON.stringify(dto.payload))
    await this.credentialRepository.save(credential)
  }

  /** 软删凭据 */
  async remove(id: string): Promise<void> {
    const credential = await this.getExistsCredential(id)
    await this.credentialRepository.softRemove(credential)
  }

  /** 按需解密（executor 内部使用；出参为业务载荷，不得写日志） */
  async decryptForWorker(workerId: string, platform: string): Promise<Record<string, unknown> | null> {
    const credential = await this.credentialRepository.findOne({ where: { workerId, platform } })
    if (!credential)
      return null
    try {
      const plain = this.credentialsCryptoService.decrypt(credential.encryptedPayload)
      const parsed: unknown = JSON.parse(plain)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null
    }
    catch {
      throw businessError(AiErrorCode.CREDENTIAL_DECRYPT_FAILED.message, {
        code: AiErrorCode.CREDENTIAL_DECRYPT_FAILED,
      })
    }
  }

  /** 按主键查凭据：不存在（含已软删）抛错 */
  private async getExistsCredential(id: string): Promise<AiCredentialEntity> {
    const credential = await this.credentialRepository.findOne({ where: { id } })
    if (!credential) {
      throw businessError(AiErrorCode.CREDENTIAL_NOT_EXISTS.message, { code: AiErrorCode.CREDENTIAL_NOT_EXISTS })
    }
    return credential
  }

  /** 白名单出参映射（永不回显密文） */
  private toVo(credential: AiCredentialEntity): CredentialVo {
    return {
      id: credential.id,
      workerId: credential.workerId,
      platform: credential.platform,
      keyVersion: credential.keyVersion,
      createTime: credential.createTime,
      updateTime: credential.updateTime,
    }
  }
}
