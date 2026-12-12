import { describe, expect, it } from '@jest/globals'
import { createHmac } from 'node:crypto'

import {
  MAIL_CAMPAIGN_RECIPIENT_STATUS,
  MAIL_MESSAGE_KIND,
  MAIL_ROUTE_TYPE,
} from './mail.constants'
import {
  classifyInboundMail,
  computeDedupFingerprint,
  digestBodyText,
  extractPureAddress,
  mapEspEventToRecipientStatus,
  mapEspEventToSuppressionReason,
  normalizeEmailAddress,
  normalizeMailSubject,
  resolveRecipientStatusProjection,
  resolveRouteDecision,
  sanitizeMailHtml,
  verifyEspWebhookSignature,
} from './mail.utils'

describe('邮箱地址规范化', () => {
  it('应去首尾空白并转小写', () => {
    expect(normalizeEmailAddress('  Buyer@Example.COM ')).toBe('buyer@example.com')
  })

  it('应从「Name <addr>」形态提取纯地址', () => {
    expect(extractPureAddress('"Zhang San" <Zhang@Buyer.com>')).toBe('zhang@buyer.com')
    expect(extractPureAddress('plain@buyer.com')).toBe('plain@buyer.com')
  })
})

describe('去重指纹计算', () => {
  it('有 Message-ID 时应仅以 Message-ID 为指纹来源（跨箱副本共享同一指纹）', () => {
    const a = computeDedupFingerprint({ rfcMessageId: '<abc@example.com>' })
    const b = computeDedupFingerprint({ rfcMessageId: '<ABC@EXAMPLE.COM>' })
    expect(a).toBe(b)
    expect(a.startsWith('mid:')).toBe(true)
  })

  it('无 Message-ID 时应以信封要素兜底且同要素指纹稳定', () => {
    const fallback = {
      fromAddress: 'buyer@example.com',
      toAddresses: ['sales@brand.com'],
      subject: '询价',
      sentOrReceivedAt: '2026-12-11T00:00:00.000Z',
    }
    const a = computeDedupFingerprint({ fallback })
    const b = computeDedupFingerprint({ fallback })
    expect(a).toBe(b)
    expect(a.startsWith('raw:')).toBe(true)
  })

  it('兜底要素不同应产生不同指纹', () => {
    const base = {
      fromAddress: 'buyer@example.com',
      toAddresses: ['sales@brand.com'],
      subject: '询价',
      sentOrReceivedAt: '2026-12-11T00:00:00.000Z',
    }
    const a = computeDedupFingerprint({ fallback: base })
    const b = computeDedupFingerprint({ fallback: { ...base, subject: '改价' } })
    expect(a).not.toBe(b)
  })

  it('既无 Message-ID 又无兜底材料时应抛错拒绝', () => {
    expect(() => computeDedupFingerprint({ rfcMessageId: null })).toThrow()
  })

  it('正文摘要应对内容变化敏感', () => {
    expect(digestBodyText('hello')).not.toBe(digestBodyText('world'))
  })
})

describe('入站邮件防环路分类', () => {
  const baseInput = {
    fromAddress: 'buyer@example.com',
    selfAddresses: ['sales@brand.com'],
    headers: {} as Record<string, string>,
    subject: 'Re: 报价单',
  }

  it('发件人命中自身地址应判定为自发回流', () => {
    const result = classifyInboundMail({ ...baseInput, fromAddress: 'Sales@Brand.com' })
    expect(result.messageKind).toBe(MAIL_MESSAGE_KIND.SELF_LOOP)
  })

  it('Reply-To 身份地址来件也应判定为自发回流', () => {
    const result = classifyInboundMail({
      ...baseInput,
      selfAddresses: ['noreply@brand.com'],
    })
    expect(result.messageKind).not.toBe(MAIL_MESSAGE_KIND.SELF_LOOP)
    const loop = classifyInboundMail({
      ...baseInput,
      fromAddress: 'noreply@brand.com',
      selfAddresses: ['noreply@brand.com'],
    })
    expect(loop.messageKind).toBe(MAIL_MESSAGE_KIND.SELF_LOOP)
  })

  it('Auto-Submitted 头（非 no）应判定为自动回复', () => {
    const result = classifyInboundMail({
      ...baseInput,
      headers: { 'auto-submitted': 'auto-generated' },
    })
    expect(result.messageKind).toBe(MAIL_MESSAGE_KIND.AUTO_REPLY)
  })

  it('Auto-Submitted: no 不应误判为自动回复', () => {
    const result = classifyInboundMail({
      ...baseInput,
      headers: { 'auto-submitted': 'no' },
    })
    expect(result.messageKind).toBe(MAIL_MESSAGE_KIND.BUSINESS)
  })

  it('X-Autoreply 头应判定为自动回复', () => {
    const result = classifyInboundMail({
      ...baseInput,
      headers: { 'x-autoreply': 'out of office' },
    })
    expect(result.messageKind).toBe(MAIL_MESSAGE_KIND.AUTO_REPLY)
  })

  it('mailer-daemon + NDR 主题特征应判定为退信', () => {
    const result = classifyInboundMail({
      ...baseInput,
      fromAddress: 'mailer-daemon@mx.example.com',
      subject: 'Undelivered Mail Returned to Sender',
    })
    expect(result.messageKind).toBe(MAIL_MESSAGE_KIND.NDR_BOUNCE)
  })

  it('mailer-daemon 但主题非退信特征不应误判为退信', () => {
    const result = classifyInboundMail({
      ...baseInput,
      fromAddress: 'mailer-daemon@mx.example.com',
      subject: '日常沟通',
    })
    expect(result.messageKind).toBe(MAIL_MESSAGE_KIND.BUSINESS)
  })

  it('正常业务来信应判定为正常业务', () => {
    const result = classifyInboundMail(baseInput)
    expect(result.messageKind).toBe(MAIL_MESSAGE_KIND.BUSINESS)
  })
})

describe('收件信封路由裁决', () => {
  const rules = [
    { routeType: MAIL_ROUTE_TYPE.DEDICATED, siteId: 'site-a', recipientAddress: 'sales@brand.com', isEnabled: true },
    { routeType: MAIL_ROUTE_TYPE.SHARED_ALIAS, siteId: 'site-b', recipientAddress: 'info@brand.com', isEnabled: true },
    { routeType: MAIL_ROUTE_TYPE.SHARED_ALIAS, siteId: 'site-c', recipientAddress: 'info@brand.com', isEnabled: false },
  ]

  it('命中唯一可信路由应归站', () => {
    const decision = resolveRouteDecision(rules, ['Buyer@Other.com', 'sales@brand.com'])
    expect(decision).toEqual({ kind: 'UNIQUE', siteId: 'site-a', routeType: MAIL_ROUTE_TYPE.DEDICATED })
  })

  it('命中多个不同站点的别名应判歧义并给出候选站点', () => {
    const withConflict = [
      ...rules,
      { routeType: MAIL_ROUTE_TYPE.SHARED_ALIAS, siteId: 'site-d', recipientAddress: 'sales@brand.com', isEnabled: true },
    ]
    const decision = resolveRouteDecision(withConflict, ['sales@brand.com'])
    expect(decision.kind).toBe('AMBIGUOUS')
    if (decision.kind === 'AMBIGUOUS')
      expect([...decision.candidateSiteIds].sort()).toEqual(['site-a', 'site-d'])
  })

  it('停用路由不参与匹配', () => {
    const decision = resolveRouteDecision(rules, ['info@brand.com'])
    expect(decision).toEqual({ kind: 'UNIQUE', siteId: 'site-b', routeType: MAIL_ROUTE_TYPE.SHARED_ALIAS })
  })

  it('未命中任何路由应返回 NONE（进入待归站队列兜底）', () => {
    expect(resolveRouteDecision(rules, ['unknown@elsewhere.com']).kind).toBe('NONE')
    expect(resolveRouteDecision([], ['sales@brand.com']).kind).toBe('NONE')
  })
})

describe('ESP Webhook 验签', () => {
  const secret = 'whsec-test'
  const payload = JSON.stringify({ event: 'DELIVERED', email: 'a@b.com' })
  const now = 1_700_000_000_000
  const sign = (input: string) =>
    createHmac('sha256', secret).update(input, 'utf8').digest('hex')

  it('签名与时间戳正确时应通过', () => {
    expect(verifyEspWebhookSignature({
      secretPlain: secret,
      payloadString: payload,
      signature: sign(payload),
      timestamp: now,
      nowMs: now,
    })).toBe(true)
  })

  it('签名不匹配应拒绝', () => {
    expect(verifyEspWebhookSignature({
      secretPlain: secret,
      payloadString: payload,
      signature: 'deadbeef',
      timestamp: now,
      nowMs: now,
    })).toBe(false)
  })

  it('时间戳超出容忍窗应按重放拒绝', () => {
    expect(verifyEspWebhookSignature({
      secretPlain: secret,
      payloadString: payload,
      signature: sign(payload),
      timestamp: now,
      nowMs: now + 11 * 60 * 1000,
    })).toBe(false)
  })

  it('缺失签名或时间戳应拒绝', () => {
    expect(verifyEspWebhookSignature({
      secretPlain: secret,
      payloadString: payload,
      signature: null,
      timestamp: now,
      nowMs: now,
    })).toBe(false)
    expect(verifyEspWebhookSignature({
      secretPlain: secret,
      payloadString: payload,
      signature: sign(payload),
      timestamp: undefined,
      nowMs: now,
    })).toBe(false)
  })
})

describe('群发收件人状态投影（乱序幂等）', () => {
  it('迟到 PROCESSED 不应将已送达回退为已交 ESP', () => {
    const projected = resolveRecipientStatusProjection(
      MAIL_CAMPAIGN_RECIPIENT_STATUS.DELIVERED,
      MAIL_CAMPAIGN_RECIPIENT_STATUS.SENT_TO_ESP,
    )
    expect(projected).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.DELIVERED)
  })

  it('硬退信应从已送达升级为退信终态', () => {
    const projected = resolveRecipientStatusProjection(
      MAIL_CAMPAIGN_RECIPIENT_STATUS.DELIVERED,
      MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED,
    )
    expect(projected).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED)
  })

  it('同级终态重复事件应保持原状态', () => {
    const projected = resolveRecipientStatusProjection(
      MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED,
      MAIL_CAMPAIGN_RECIPIENT_STATUS.UNSUBSCRIBED,
    )
    expect(projected).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED)
  })

  it('待发收到 PROCESSED 应升为已交 ESP', () => {
    const projected = resolveRecipientStatusProjection(
      MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING,
      MAIL_CAMPAIGN_RECIPIENT_STATUS.SENT_TO_ESP,
    )
    expect(projected).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.SENT_TO_ESP)
  })
})

describe('ESP 事件类型映射', () => {
  it('投递类事件应映射到收件人状态', () => {
    expect(mapEspEventToRecipientStatus('PROCESSED')).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.SENT_TO_ESP)
    expect(mapEspEventToRecipientStatus('DELIVERED')).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.DELIVERED)
    expect(mapEspEventToRecipientStatus('hard_bounce')).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED)
    expect(mapEspEventToRecipientStatus('UNSUBSCRIBE')).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.UNSUBSCRIBED)
  })

  it('打开/点击等非投递事件不投影状态', () => {
    expect(mapEspEventToRecipientStatus('OPENED')).toBeNull()
    expect(mapEspEventToRecipientStatus('CLICKED')).toBeNull()
  })

  it('退订/硬退信/投诉应映射为抑制原因', () => {
    expect(mapEspEventToSuppressionReason('UNSUBSCRIBE')).toBe(1)
    expect(mapEspEventToSuppressionReason('HARD_BOUNCE')).toBe(2)
    expect(mapEspEventToSuppressionReason('SPAM_COMPLAINT')).toBe(3)
    expect(mapEspEventToSuppressionReason('DELIVERED')).toBeNull()
  })
})

describe('HTML 清洗', () => {
  it('应剥离 script 等脚本类标签', () => {
    const cleaned = sanitizeMailHtml('<p>ok</p><script>alert(1)</script><iframe src="x"></iframe>')
    expect(cleaned).not.toContain('<script')
    expect(cleaned).not.toContain('<iframe')
    expect(cleaned).toContain('<p>ok</p>')
  })

  it('应剥离内联事件属性与 javascript: 链接', () => {
    const cleaned = sanitizeMailHtml('<a href="javascript:alert(1)" onclick="steal()">link</a>')
    expect(cleaned).not.toContain('javascript:')
    expect(cleaned).not.toContain('onclick')
    expect(cleaned).toContain('<a')
  })

  it('空正文应返回 null', () => {
    expect(sanitizeMailHtml('')).toBeNull()
    expect(sanitizeMailHtml(null)).toBeNull()
  })
})

describe('主题规范化（线程兜底归并）', () => {
  it('应剥离 Re/Fwd 前缀与空白差异', () => {
    expect(normalizeMailSubject('Re: Re: FWD: 报价单')).toBe(normalizeMailSubject('报价单'))
    expect(normalizeMailSubject('回复: 报价单')).toBe(normalizeMailSubject('报价单'))
  })
})
