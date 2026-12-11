/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 凭据加密服务：基于 AES-256-GCM 加解密邮箱密码、群发 Key、企微 Secret 与 OAuth Token
 */

import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const VERSION_PREFIX = 'v1'
const IV_LENGTH = 12
const KEY_LENGTH = 32
const DEV_FALLBACK_SEED = 'tradeflow-dev-credentials-master-key'

@Injectable()
export class CredentialsCryptoService implements OnModuleInit {
  private readonly logger = new Logger(CredentialsCryptoService.name)
  private readonly key: Buffer

  constructor(private readonly configService: ConfigService) {
    this.key = this.resolveKey()
  }

  onModuleInit(): void {
    const isProduction = this.configService.get<string>('env') === 'production'
    const configured = this.configService.get<string>('crypto.masterKey')?.trim() ?? ''
    if (isProduction && !configured) {
      throw new Error('生产环境必须配置环境变量 CREDENTIALS_MASTER_KEY（32 字节 Hex 或 Base64 密钥）')
    }
    if (!configured) {
      this.logger.warn('未配置 CREDENTIALS_MASTER_KEY，当前使用开发期固定派生密钥（严禁用于生产环境）')
    }
  }

  /** 使用 AES-256-GCM 加密敏感凭据，返回 v1:<iv>:<tag>:<ciphertext> */
  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_LENGTH)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const authTag = cipher.getAuthTag()

    return [
      VERSION_PREFIX,
      iv.toString('base64'),
      authTag.toString('base64'),
      encrypted.toString('base64'),
    ].join(':')
  }

  /** 解密并校验 GCM 认证标签，密文被篡改或格式非法时抛错 */
  decrypt(payload: string): string {
    const parts = payload.split(':')
    if (parts.length !== 4 || parts[0] !== VERSION_PREFIX)
      throw new Error('凭据密文格式非法或版本不受支持')

    const [, ivB64, tagB64, cipherB64] = parts
    const iv = Buffer.from(ivB64, 'base64')
    const authTag = Buffer.from(tagB64, 'base64')
    const encrypted = Buffer.from(cipherB64, 'base64')

    if (iv.length !== IV_LENGTH || authTag.length !== 16)
      throw new Error('凭据密文向量或认证标签长度非法')

    const decipher = createDecipheriv('aes-256-gcm', this.key, iv)
    decipher.setAuthTag(authTag)
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
    return decrypted.toString('utf8')
  }

  private resolveKey(): Buffer {
    const raw = this.configService.get<string>('crypto.masterKey')?.trim() ?? ''
    if (!raw)
      return createHash('sha256').update(DEV_FALLBACK_SEED).digest()

    if (/^[0-9a-fA-F]{64}$/.test(raw))
      return Buffer.from(raw, 'hex')

    const decoded = Buffer.from(raw, 'base64')
    if (decoded.length === KEY_LENGTH)
      return decoded

    throw new Error('CREDENTIALS_MASTER_KEY 格式非法：须为 64 位 Hex 字符串或 32 字节 Base64 密钥')
  }
}
