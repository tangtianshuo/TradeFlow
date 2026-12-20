/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 智能报价的商品版本、核价输入与发信复核参数
 */
import { Type } from 'class-transformer'
import {
  IsInt,
  IsNumber,
  IsUUID,
  Min,
  Max,
  MaxLength,
  IsIn,
  Matches,
  IsString,
  IsOptional,
  IsArray,
  ArrayMaxSize,
  ArrayMinSize,
  ValidateNested,
  Equals,
} from 'class-validator'

import { ORDER_INCOTERM_VALUES } from '../../order/quote/dto/quote.dto'

export class PricingSearch {
  @IsOptional() @IsString() @MaxLength(80) keyword?: string
}
export class RfqAnchor {
  @IsUUID() replyId: string
}
export class PricingLine {
  @IsUUID() versionId: string
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(99999999) quantity: number
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(99999999) price: number
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(99999999) cost: number
}
export class PricingDraft extends RfqAnchor {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PricingLine)
  lines: PricingLine[]

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(999999999) freight: number
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(999999999) shipping: number
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(999999999) other: number
  @IsIn(ORDER_INCOTERM_VALUES) incoterm: string
  @IsString() @Matches(/\S/) @MaxLength(120) place: string
  @IsString() @Matches(/\S/) @MaxLength(255) payment: string
  @IsInt() @Min(0) @Max(3650) leadDays: number
  @IsInt() @Min(1) @Max(365) validDays: number
  @IsIn(['en', 'zh']) language: 'en' | 'zh'
  @IsOptional() @IsInt() @Min(1) previous?: number
}
export class PricingVersion extends RfqAnchor {
  @IsUUID() quoteId: string
  @IsInt() @Min(1) revision: number
}
export class PricingSend extends PricingVersion {
  @IsString() @Matches(/^(?=.*\S)[^\r\n]+$/) @MaxLength(200) subject: string
  @IsString() @Matches(/\S/) @MaxLength(4000) body: string
  @Equals(true) confirmed: boolean
  @IsString() @Matches(/^[\da-f]{64}$/) pdfSha256: string
}
