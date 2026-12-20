/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 应用、站点与外部身份参数约束
 */
import { IsBoolean, IsIn, IsString, IsUrl, IsUUID, Matches, MaxLength } from 'class-validator'

export class ApplicationDto {
  @Matches(/^[a-z][a-z0-9_-]{0,63}$/)
  code: string

  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  name: string

  @Matches(/^[a-zA-Z0-9._-]{1,128}$/)
  clientId: string
}

export class ApplicationStatusDto {
  @IsUUID()
  appId: string

  @IsBoolean()
  enabled: boolean
}

export class SiteDto {
  @IsUUID()
  appId: string

  @IsUUID()
  siteId: string
}

export class GrantKeyDto extends SiteDto {
  @IsUUID()
  userId: string
}

export class GrantDto extends GrantKeyDto {
  @IsIn(['viewer', 'editor', 'admin'])
  role: 'viewer' | 'editor' | 'admin'
}

export class IdentityDto {
  @IsUUID()
  userId: string

  @IsUrl({ protocols: ['https'], require_protocol: true, allow_fragments: false, allow_query_components: false, disallow_auth: true })
  @MaxLength(512)
  issuer: string

  @Matches(/^[!-~]{1,255}$/)
  subject: string
}
