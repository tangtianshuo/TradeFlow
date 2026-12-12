import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { http } from '@/api/http'
import {
  MAIL_CAMPAIGN_STATUS,
  MAIL_SUPPRESSION_REASON,
  canCancelMailCampaign,
  cancelMailCampaignApi,
  createMailCampaignApi,
  createMailSuppressionApi,
  isValidEspSubdomain,
} from '@/api/mail/campaign'
import {
  MAIL_ROUTE_TYPE,
  batchBindMailRoutesApi,
  getMailboxesApi,
  testMailboxConnectionApi,
} from '@/api/mail/mailbox'
import {
  MAIL_DELIVERY_STATUS,
  buildMailAttachmentDownloadUrl,
  canCancelMailMessage,
  canResolveUnknownMail,
  getDeliveryStatusMeta,
  getMailThreadPageApi,
  resolveUnassignedMailApi,
  resolveUnknownMailApi,
  sendMailMessageApi,
} from '@/api/mail/thread'

vi.mock('element-plus', () => ({ ElMessage: { error: vi.fn() } }))

function mockOkAdapter(payload: unknown = { ok: true }) {
  const calls: InternalAxiosRequestConfig[] = []
  http.defaults.adapter = async (config) => {
    calls.push(config)
    return {
      data: { code: 0, data: payload },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  return calls
}

describe('Mail 邮件中心规则与接口契约', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('UNKNOWN 核查门禁、出站撤回状态、独立群发子域名校验与附件下载链接正确', () => {
    expect(canResolveUnknownMail(MAIL_DELIVERY_STATUS.UNKNOWN)).toBe(true)
    expect(canResolveUnknownMail(MAIL_DELIVERY_STATUS.SMTP_ACCEPTED)).toBe(false)

    expect(canCancelMailMessage(MAIL_DELIVERY_STATUS.QUEUED)).toBe(true)
    expect(canCancelMailMessage(MAIL_DELIVERY_STATUS.SMTP_ACCEPTED)).toBe(false)

    expect(getDeliveryStatusMeta(MAIL_DELIVERY_STATUS.SMTP_ACCEPTED).label).toBe('SMTP_ACCEPTED')
    expect(getDeliveryStatusMeta(MAIL_DELIVERY_STATUS.UNKNOWN).tagType).toBe('warning')

    expect(isValidEspSubdomain('news.apexcnc.com')).toBe(true)
    expect(isValidEspSubdomain('apexcnc.com')).toBe(false)
    expect(isValidEspSubdomain('https://news.apexcnc.com')).toBe(false)

    expect(canCancelMailCampaign(MAIL_CAMPAIGN_STATUS.QUEUED)).toBe(true)
    expect(canCancelMailCampaign(MAIL_CAMPAIGN_STATUS.SENDING)).toBe(false)

    expect(
      buildMailAttachmentDownloadUrl('private/mail/attachments/s1/m1/pi.pdf', 'pi.pdf'),
    ).toBe(
      '/api/system/storage/download?key=private%2Fmail%2Fattachments%2Fs1%2Fm1%2Fpi.pdf&filename=pi.pdf',
    )
  })

  it('物理邮箱、批量路由、邮件线程发信/UNKNOWN 核查/归站与 ESP 群发抑制接口路径正确', async () => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    const calls = mockOkAdapter({ list: [], total: 0 })

    await getMailboxesApi()
    await testMailboxConnectionApi('mb-1')
    await batchBindMailRoutesApi([
      {
        mailboxId: 'mb-1',
        siteId: 'site-1',
        recipientAddress: 'sales@apexcnc.com',
        routeType: MAIL_ROUTE_TYPE.DEDICATED,
      },
    ])
    await getMailThreadPageApi({ pageNo: 1, pageSize: 20 })
    await sendMailMessageApi({
      siteId: 'site-1',
      senderIdentityId: 'sid-1',
      toAddresses: ['buyer@acme.com'],
      subject: 'Quotation #1',
      bodyHtml: '<p>Attached PI</p>',
    })
    await resolveUnknownMailApi('msg-1', { resolution: 'MARK_SENT', note: '已核对发件箱' })
    await resolveUnassignedMailApi('un-1', { action: 'ASSIGN_SITE', siteId: 'site-1' })
    await createMailCampaignApi({
      espChannelId: 'esp-1',
      siteId: 'site-1',
      subject: 'New Catalog 2026',
      templateHtml: '<p>Catalog</p>',
    })
    await cancelMailCampaignApi('camp-1')
    await createMailSuppressionApi({
      email: 'optout@acme.com',
      reasonType: MAIL_SUPPRESSION_REASON.UNSUBSCRIBE,
    })

    expect(calls.map(c => `${c.method?.toUpperCase()} ${c.url}`)).toEqual([
      'GET /mail/mailboxes',
      'POST /mail/mailboxes/mb-1/test-connection',
      'POST /mail/routes/batch-bind',
      'GET /mail/threads',
      'POST /mail/messages/send',
      'POST /mail/messages/msg-1/resolve-unknown',
      'POST /mail/unassigned/un-1/resolve',
      'POST /mail/campaigns',
      'POST /mail/campaigns/camp-1/cancel',
      'POST /mail/suppressions',
    ])
  })
})
