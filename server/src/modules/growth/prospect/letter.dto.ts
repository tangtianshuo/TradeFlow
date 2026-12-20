/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 开发信版本、内容和独立发送确认参数
 */
import { Equals, IsIn, IsInt, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator'

export class GenerateLetter {
  @IsInt() @Min(0) revision: number
  @IsIn(['en', 'zh']) language: 'en' | 'zh'
  @IsString() @Matches(/\S/) @MaxLength(400) offer: string
}
export class EditLetter {
  @IsInt() @Min(1) revision: number
  @IsString() @Matches(/^(?=.*\S)[^\r\n]+$/) @MaxLength(180) subject: string
  @IsString() @Matches(/\S/) @MaxLength(4000) body: string
}
export class SendLetter extends EditLetter {
  @IsUUID() senderIdentityId: string
  @IsInt() @Min(1) @Max(30) followDays: number
  @Equals(true) confirmed: boolean
  @IsString() @Matches(/\S.{2,}/) @MaxLength(180) basis: string
}
