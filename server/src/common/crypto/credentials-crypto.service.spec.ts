import { describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'
import { randomBytes } from 'node:crypto'

import { CredentialsCryptoService } from './credentials-crypto.service'

function createConfig(overrides: Record<string, string | undefined> = {}): ConfigService {
  return {
    get: jest.fn((key: string) => {
      if (key === 'env')
        return overrides.env ?? 'test'
      if (key === 'crypto.masterKey')
        return overrides.masterKey ?? ''
      return undefined
    }),
  } as unknown as ConfigService
}

describe('CredentialsCryptoService', () => {
  it('应支持 64 位 Hex 密钥加解密且每次密文 IV 唯一', () => {
    const hexKey = randomBytes(32).toString('hex')
    const service = new CredentialsCryptoService(createConfig({ masterKey: hexKey }))
    service.onModuleInit()

    const c1 = service.encrypt('smtp-secret-token')
    const c2 = service.encrypt('smtp-secret-token')

    expect(c1).not.toBe(c2)
    expect(c1.startsWith('v1:')).toBe(true)
    expect(service.decrypt(c1)).toBe('smtp-secret-token')
    expect(service.decrypt(c2)).toBe('smtp-secret-token')
  })

  it('应支持 32 字节 Base64 密钥与空串明文', () => {
    const b64Key = randomBytes(32).toString('base64')
    const service = new CredentialsCryptoService(createConfig({ masterKey: b64Key }))

    const cipher = service.encrypt('')
    expect(service.decrypt(cipher)).toBe('')
  })

  it('密文被篡改或格式非法时应拒绝解密', () => {
    const service = new CredentialsCryptoService(createConfig({ masterKey: randomBytes(32).toString('hex') }))
    const cipher = service.encrypt('sensitive')
    const parts = cipher.split(':')
    // 篡改认证标签
    const tamperedTag = `${parts[0]}:${parts[1]}:${randomBytes(16).toString('base64')}:${parts[3]}`

    expect(() => service.decrypt(tamperedTag)).toThrow()
    expect(() => service.decrypt('v2:abc:def:ghi')).toThrow('凭据密文格式非法或版本不受支持')
    expect(() => service.decrypt('v1:short:short:data')).toThrow('凭据密文向量或认证标签长度非法')
  })

  it('生产环境未配置主密钥应 fail-fast，格式错误应拒绝构造', () => {
    const prodService = new CredentialsCryptoService(createConfig({ env: 'production', masterKey: '' }))
    expect(() => prodService.onModuleInit()).toThrow('CREDENTIALS_MASTER_KEY')

    expect(() => new CredentialsCryptoService(createConfig({ masterKey: 'invalid-key' }))).toThrow(
      'CREDENTIALS_MASTER_KEY 格式非法',
    )
  })
})
