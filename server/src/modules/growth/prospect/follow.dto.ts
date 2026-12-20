/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 跟单工作台、回复复核、二次信与统计筛选参数
 */
import { IsIn, IsInt, IsOptional, IsUUID, Min } from 'class-validator'

import { EditLetter, SendLetter } from './letter.dto'
import { SitePageDto } from './prospect.dto'
import { intents, type Intent } from './reply-analysis'

export class FollowQuery extends SitePageDto {
  @IsOptional() @IsIn([...intents, 'waiting', 'due']) intent?: Intent | 'waiting' | 'due'
}
export class MetricsQuery {
  @IsUUID() siteId: string
  @IsIn(['7', '30', '90', 'all']) days: string
}
export class ReviewReply {
  @IsUUID() replyId: string
  @IsIn(intents) intent: Intent
}
export class GenerateFollow {
  @IsUUID() anchorId: string
  @IsInt() @Min(0) revision: number
}
export class SaveFollow extends EditLetter {
  @IsUUID() anchorId: string
}
export class SendFollow extends SendLetter {
  @IsUUID() anchorId: string
}
