import { afterEach, describe, expect, it, jest } from '@jest/globals'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import type { EntityManager } from 'typeorm'

import type { LetterPolicy } from './letter-policy'
import { factsOf, LetterWriter, plainHtml } from './letter-writer'
import { SendLetter } from './letter.dto'
import { LetterService } from './letter.service'
import { businessError } from '../../../common/exceptions/business-error'
import { CrmTodoEntity } from '../../crm/entities/crm-todo.entity'
import { canDeliverLetter, recordLetter } from '../../mail/delivery/letter-delivery'
import type { MailMessageEntity } from '../../mail/entities/mail-message.entity'
import type { MailSenderIdentityEntity } from '../../mail/entities/mail-sender-identity.entity'
import { MAIL_DELIVERY_STATUS as Status } from '../../mail/mail.constants'

afterEach(() => {
  jest.restoreAllMocks()
})
const offer = { language: 'en' as const, offer: 'Filter samples', revision: 0 }
const brief = {
  company: 'North Demo',
  title: 'Sourcing Director',
  market: 'USA',
  facts: factsOf([
    {
      signal: {
        role: 'website',
        summary: 'Contact foo@example.org',
        link: 'private',
        suppliers: ['internal'],
      },
    },
    { signal: { role: 'importer', summary: 'filters', matched: 3, shipments: 10 } },
  ]),
}
const writer = () => new LetterWriter({} as never, {} as never, { decrypt: () => 'test' } as never)

describe('开发信证据与降级', () => {
  it('发送岗位和采购资料，不把称呼、邮箱或供应商列表交给模型', async () => {
    const service = writer()
    jest
      .spyOn(service, 'provider')
      .mockResolvedValue({ baseUrl: 'https://example.org', modelName: 'demo' } as never)
    const fetcher = jest.spyOn(global, 'fetch').mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({ subject: 'Filters', body: 'Should we share the specifications?' }),
            },
          },
        ],
      }),
    )
    const result = await service.compose(brief, 'Rin Example', offer, true)
    const req = fetcher.mock.calls[0][1]?.body as string
    expect(req).toContain('Sourcing Director')
    expect(req).toContain('filters')
    expect(req).not.toMatch(/foo@|Rin Example|internal|private/)
    expect(result.source).toBe('model')
    expect(result.body).toContain('Hello Rin Example,')
    expect(result.facts[0]).toMatchObject({ role: 'importer', matched: 3 })
  })
  it('模型输出异常回退，官网和中标不能当作采购事实', async () => {
    const service = writer()
    jest.spyOn(service, 'provider').mockResolvedValue({ baseUrl: 'https://example.org' } as never)
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(Response.json({ choices: [{ message: { content: '<html>' } }] }))
    const result = await service.compose(
      { ...brief, facts: factsOf([{ signal: { role: 'winner', summary: 'awarded equipment' } }]) },
      'Rin',
      offer,
      true,
    )
    expect(result.source).toBe('template')
    expect(result.body).not.toMatch(/awarded equipment|import records|procurement notice/)
    expect(result.body).toContain(offer.offer)
  })
  it('无模型权限在本地起草并安全转义正文', async () => {
    const service = writer()
    const provider = jest.spyOn(service, 'provider')
    const result = await service.compose(brief, '林', { ...offer, language: 'zh' }, false)
    expect(provider).not.toHaveBeenCalled()
    expect(result.body).toContain('进口记录')
    expect(plainHtml('<img>\nA&B')).toBe('&lt;img&gt;<br>A&amp;B')
  })
  it('确认、主题换行、跟进周期与注入的收件地址均在接口拒绝', async () => {
    const dto = plainToInstance(SendLetter, {
      subject: 'Hello\nCc: another',
      body: 'body',
      confirmed: false,
      revision: 1,
      basis: '现场授权',
      followDays: 0,
      senderIdentityId: 'f454e523-a767-4fe9-a71a-35b1397d4201',
      toAddresses: ['x@example.org'],
    })
    expect(
      (await validate(dto, { whitelist: true, forbidNonWhitelisted: true })).map(e => e.property).sort(),
    ).toEqual(['confirmed', 'followDays', 'subject', 'toAddresses'])
  })
  it('未确认不会进入发信事务', async () => {
    const transaction = jest.fn()
    const svc = new LetterService(
      { transaction } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    )
    await expect(svc.send('u', 'p', 'c', { confirmed: false } as SendLetter)).rejects.toThrow('联系依据')
    expect(transaction).not.toHaveBeenCalled()
  })
})

describe('开发信投递和跟进', () => {
  const message = {
    id: 'msg',
    threadId: 'thread',
    siteId: 's',
    routingEvidence: {
      prospectLetterId: 'letter',
      senderIdentityId: 'sender',
      replyToEmail: 'a@example.org',
    },
    subject: '测试',
    toAddresses: ['rin@example.org'],
    ccAddresses: [],
  } as unknown as MailMessageEntity
  const sender = {
    siteId: 's',
    id: 'sender',
    replyToEmail: 'a@example.org',
    isVerified: true,
  } as MailSenderIdentityEntity
  const row = { operatorId: 'u', siteId: 's', accountId: 'a', contactId: 'c', followDays: 4 }
  function setup() {
    const save = jest
      .fn<(target: unknown, value: unknown) => Promise<{ id: string }>>()
      .mockResolvedValue({ id: 'todo' })
    const manager = {
      findOneByOrFail: () => Promise.resolve(row),
      existsBy: () => Promise.resolve(true),
      save,
    } as unknown as EntityManager
    return { manager, save }
  }
  it('实际发信前复核退订、身份、当前地址和额外抄送', async () => {
    const { manager } = setup()
    const policy = {
      recipient: () =>
        Promise.resolve({
          person: { email: message.toAddresses[0] },
          p: { siteId: 's' },
          account: { id: 'a' },
          contact: { id: 'c' },
        }),
    } as unknown as LetterPolicy
    expect(await canDeliverLetter(manager, message, sender, policy)).toBe(true)
    expect(await canDeliverLetter(manager, message, null, policy)).toBe(false)
    expect(
      await canDeliverLetter(manager, { ...message, toAddresses: ['other@example.org'] }, sender, policy),
    ).toBe(false)
    expect(
      await canDeliverLetter(manager, { ...message, ccAddresses: ['other@example.org'] }, sender, policy),
    ).toBe(false)
    jest.spyOn(policy, 'recipient').mockRejectedValue(businessError('退订'))
    expect(await canDeliverLetter(manager, message, sender, policy)).toBe(false)
  })
  it('仅接受后创建一条关联会话的待办，撤销只留活动', async () => {
    const { manager, save } = setup()
    const now = new Date('2026-12-18T10:00:00Z')
    await recordLetter(manager, { ...message, deliveryStatus: Status.CANCELLED }, now)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][1]).toMatchObject({ activityType: 'prospect.cancelled' })
    await recordLetter(manager, { ...message, deliveryStatus: Status.SMTP_ACCEPTED }, now)
    expect(save.mock.calls[1][0]).toBe(CrmTodoEntity)
    expect(save.mock.calls[1][1]).toMatchObject({
      assigneeId: 'u',
      mailThreadId: 'thread',
      dueAt: new Date('2026-12-22T10:00:00Z'),
    })
    expect(save.mock.calls[2][1]).toMatchObject({ activityType: 'prospect.sent', accountId: 'a' })
  })
})
