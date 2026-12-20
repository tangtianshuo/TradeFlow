/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 按邮件原文识别询价信号，约束模型抽取并给出下一步建议
 */
import type { MailMessageEntity } from '../../mail/entities/mail-message.entity'

export const intents = ['rfq', 'sample', 'interest', 'later', 'declined', 'unsubscribe', 'other'] as const
export type Intent = (typeof intents)[number]
export const labels: Record<Intent, string> = {
  rfq: '询价',
  sample: '索样',
  interest: '有兴趣',
  later: '稍后联系',
  declined: '拒绝',
  unsubscribe: '退订',
  other: '待判断',
}
export const fields = {
  product: '产品',
  spec: '规格',
  quantity: '数量',
  terms: '贸易条款',
  destination: '目的地',
  deadline: '交期',
  price: '目标价',
}
type Field = keyof typeof fields
export type Requirements = Partial<Record<Field, string>>
export interface Analysis {
  intent: Intent
  needs: Requirements
  advice: string
}
export const halted = (intent: Intent) => ['unsubscribe', 'declined', 'later'].includes(intent)
export function replyText(msg: Pick<MailMessageEntity, 'bodyText' | 'bodyHtmlSanitized'>) {
  const html = (msg.bodyHtmlSanitized ?? '')
    .slice(0, 30000)
    .split(/<blockquote\b|<div[^>]*class=["'](?:gmail_quote|yahoo_quoted)|<div[^>]+id=["']divRplyFwdMsg/i)[0]
  const text = msg.bodyText?.trim()
    ? msg.bodyText.trim()
    : html
        .replace(/<(?:br|\/p|\/div)\b[^>]*>/gi, '\n')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
  return text
    .slice(0, 12000)
    .replace(/\r/g, '')
    .split(
      /^(?:\s*>|\s*On .{1,400}wrote:\s*$|\s*在.{1,250}写道[：:]|\s*-{2,}\s*(?:Original Message|原始邮件|转发邮件)|\s*(?:From|发件人)[：:]|--\s*$|\s*(?:best regards|kind regards|sincerely|sent from my|此致)[,，! ]*\s*$)/im,
    )[0]
    .trim()
    .slice(0, 4000)
}
export function redact(text: string) {
  return text
    .replace(/https?:\/\/\S+|[^\s<>]+@[^\s<>]+/gi, ' ')
    .replace(/(?:\+?\d[\s().-]*){9,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2400)
}
export function classify(text: string): Intent {
  if (
    /\b(?:stop (?:sending|contacting|emailing)|do not (?:email|contact|send)|don['’]t (?:contact|email|send)|remove (?:us|me|my email) from|opt[ -]?out)\b|\b(?:please|kindly)\s+unsubscribe\b|\bunsubscribe\s+(?:me|us)\b|(?:^|[.!?,\n]\s*)unsubscribe\b|(?:^|[。！,，\n]\s*)(?:请|我要|要求)?退订|请(?:帮我)?退订|取消订阅|不要再(?:发|联)|请勿(?:联系|发送)|停止发送|abmelden|darse de baja/im.test(
      text,
    )
  )
    return 'unsubscribe'
  if (
    /not interested|no (?:thanks|thank you|interest|need)|not looking for|do not need|don't need|不感兴趣|不需要|没兴趣|婉拒|kein interesse|no nos interesa/i.test(
      text,
    )
  )
    return 'declined'
  if (
    /(?:contact|check back|follow up|reach out|try again).{0,30}(?:later|next|in \d|after)|not (?:right )?now|下(?:月|季度|周|个季度).{0,10}联系|以后再|稍后联系|暂缓/i.test(
      text,
    )
  )
    return 'later'
  if (
    /\b(?:rfq|quot(?:e|ation|ing)|pricing|prices?|how much|unit cost|moq|cotizaci[oó]n|angebot|preis|devis)\b|报价|价格|多少钱|起订量|询价/i.test(
      text,
    )
  )
    return 'rfq'
  if (/\bsamples?\b|样品|寄样|样本/i.test(text)) return 'sample'
  if (
    /\b(?:interested|catalog(?:ue)?|specifications?|details|brochure|more information|send me)\b|有兴趣|感兴趣|目录|资料|参数/i.test(
      text,
    )
  )
    return 'interest'
  return 'other'
}
export function suggestion(intent: Intent, needs: Requirements) {
  const missing = (['product', 'spec', 'quantity', 'destination', 'deadline'] as Field[])
    .filter(k => !needs[k])
    .map(k => fields[k])
  const advice: Record<Intent, string> = {
    rfq: missing.length
      ? '优先处理询价，先确认' + missing.join('、') + '，核算后再报价。'
      : '核对规格与运输条款，向供应端确认成本和交期后再报价。',
    sample: '核实样品型号、数量、收件地与运费承担方，再确认寄样安排。',
    interest: '针对客户提及的用途提供选型资料，确认关键规格与采购时间。',
    later: '按客户指定时间安排回访，本轮暂停开发。',
    declined: '停止本轮开发，保留拒绝记录。',
    unsubscribe: '禁止继续发送，核对退订和抑制记录。',
    other: '先阅读原始邮件，确认需求和对方是否希望继续沟通。',
  }
  return advice[intent]
}
export function analyse(text: string): Analysis {
  const intent = classify(text)
  const needs: Requirements = {}
  const patterns: Record<Field, RegExp> = {
    product: /(?:产品(?:名称)?|品名|product|item|model|型号)\s*[:：]\s*([^\n,，;；]{2,90})/i,
    spec: /((?:\d+(?:\.\d+)?\s*[x×*]\s*){1,2}\d+(?:\.\d+)?\s*(?:mm|cm|inches|m|毫米|厘米)?)|(?:规格|specs?|size)\s*[:：]\s*([^,，\n;；]{2,70})/i,
    quantity:
      /(\d+(?:[,.]\d+)*\s*(?:pcs\b|pieces?\b|units?\b|sets?\b|cartons?\b|tons?\b|kg\b|个|件|台|套|箱|公斤|吨|只|支|片))/i,
    terms: /\b(EXW|FCA|FOB|CFR|CIF|DAP|DDP|CPT|CIP|DPU|FAS)\b/i,
    destination:
      /(?:ship(?:ping)? to|deliver(?:y)? to|destination|目的地|发往|送到|收货地|港口|\b(?:CIF|CFR|DAP|DDP))\s*[:：]?\s*([^.,;，。；\n]{2,55}?)(?=\s+(?:by|before|in \d|within|for|please)\b|[,;.，。；\n]|$)/i,
    deadline:
      /(?:delivery (?:date|time)|交期|交货期|交货日期|最晚|before|by|within)\s*[:：]?\s*((?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d+\s*(?:days?|weeks?|months?|天|周|个月)|[a-z]{3,10} \d{1,2}(?:,? \d{4})?))/i,
    price: /((?:USD|EUR|GBP|CNY|RMB|[$€£¥])\s*\d+(?:[,.]\d+)*|\d+(?:[,.]\d+)*\s*(?:USD|EUR|GBP|CNY|元|美元|欧元))/i,
  }
  for (const key of Object.keys(patterns) as Field[]) {
    const match = text.match(patterns[key])
    const value = (match?.[1] ?? match?.[2])?.trim()
    if (value) needs[key] = value
  }
  const count = /(?:qty|quantity|数量)\s*[:：]\s*(\d+(?:[,.]\d+)*)/i.exec(text)?.[1]
  if (!needs.quantity && count) needs.quantity = count
  const product
    = /(?:pcs|pieces?|units?|sets?)\s+(?:of\s+)?([a-z][\w -]{1,65}?)(?=\s+(?:CIF|FOB|DAP|DDP|to|by|with|for|size)\b|[,.?;\n]|$)/i.exec(
      text,
    )?.[1] ?? /\d+\s*(?:件|个|台|只|套)([\u4e00-\u9fa5a-zA-Z0-9-]{2,24})/.exec(text)?.[1]
  if (!needs.product && product) needs.product = product
  return { intent, needs, advice: suggestion(intent, needs) }
}
export function grounded(text: string, local: Analysis, output: Record<string, unknown>): Analysis {
  const key = output.intent as Intent
  const intent = !halted(local.intent) && intents.includes(key) ? key : local.intent
  const needs = { ...local.needs }
  const proposed = output.needs as Record<string, unknown> | undefined
  for (const field of Object.keys(fields) as Field[]) {
    const val = proposed?.[field]
    if (!needs[field] && typeof val === 'string' && val.trim() && val.length <= 100 && text.includes(val))
      needs[field] = val.trim()
  }
  return { intent, needs, advice: suggestion(intent, needs) }
}
