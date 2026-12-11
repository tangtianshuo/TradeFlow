/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 凭据加密全局模块：向全应用提供 AES-256-GCM 凭据加解密能力
 */
import { Global, Module } from '@nestjs/common'

import { CredentialsCryptoService } from './credentials-crypto.service'

@Global()
@Module({
  providers: [CredentialsCryptoService],
  exports: [CredentialsCryptoService],
})
export class CryptoModule {}
