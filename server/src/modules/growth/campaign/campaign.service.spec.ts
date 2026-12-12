import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { CMS_SITE_STATUS } from '../../cms/cms.constants'
import type { CmsSiteDomainEntity } from '../../cms/entities/cms-site-domain.entity'
import type { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { CmsErrorCode } from '../../cms/error-codes'
import { SystemErrorCode } from '../../system/error-codes'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import type { GrowthCampaignEntity } from '../entities/growth-campaign.entity'
import type { GrowthLeadClickEventEntity } from '../entities/growth-lead-click-event.entity'
import type { GrowthTrackingLinkEntity } from '../entities/growth-tracking-link.entity'
import { GrowthErrorCode } from '../error-codes'
import { GROWTH_CAMPAIGN_STATUS } from '../growth.constants'
import { GrowthCampaignService } from './campaign.service'

describe('GrowthCampaignService', () => {
  let service: GrowthCampaignService
  let campaignStore: GrowthCampaignEntity[]
  let trackingLinkStore: GrowthTrackingLinkEntity[]
  let leadClickStore: GrowthLeadClickEventEntity[]
  let siteRecord: CmsSiteEntity
  let primaryDomainRecord: CmsSiteDomainEntity | null
  let isAllScope: boolean
  let seq: number

  beforeEach(() => {
    seq = 1
    isAllScope = true
    campaignStore = [
      {
        id: 'camp-1',
        siteId: 'site-1',
        code: 'LI-2026-Q4',
        name: 'LinkedIn CNC Q4',
        channel: 'linkedin',
        budgetAmount: '5000.00',
        budgetCurrency: 'USD',
        startAt: null,
        endAt: null,
        status: GROWTH_CAMPAIGN_STATUS.ACTIVE,
        remark: null,
        createTime: new Date(),
        updateTime: new Date(),
      } as GrowthCampaignEntity,
    ]
    trackingLinkStore = []
    leadClickStore = []

    siteRecord = {
      id: 'site-1',
      code: 'brand-us',
      name: 'Brand US',
      status: CMS_SITE_STATUS.ACTIVE,
    } as CmsSiteEntity

    primaryDomainRecord = {
      id: 'dom-1',
      siteId: 'site-1',
      host: 'www.brand-us.com',
      isPrimary: true,
    } as CmsSiteDomainEntity

    const campaignRepo = {
      findOne: jest.fn(({ where }: { where: Record<string, unknown> }) => {
        if (where.id)
          return Promise.resolve(campaignStore.find(c => c.id === where.id) ?? null)
        if (where.code)
          return Promise.resolve(campaignStore.find(c => c.code === where.code) ?? null)
        return Promise.resolve(null)
      }),
      find: jest.fn(() => Promise.resolve(campaignStore)),
      create: jest.fn((data: Partial<GrowthCampaignEntity>) => ({ ...data }) as GrowthCampaignEntity),
      save: jest.fn((entity: GrowthCampaignEntity) => {
        if (!entity.id)
          entity.id = `camp-${++seq}`
        campaignStore.push(entity)
        return Promise.resolve(entity)
      }),
    } as unknown as Repository<GrowthCampaignEntity>

    const trackingLinkRepo = {
      findOne: jest.fn(({ where }: { where: Record<string, unknown> }) => {
        if (where.id)
          return Promise.resolve(trackingLinkStore.find(l => l.id === where.id) ?? null)
        if (where.linkCode)
          return Promise.resolve(trackingLinkStore.find(l => l.linkCode === where.linkCode) ?? null)
        return Promise.resolve(null)
      }),
      find: jest.fn(() => Promise.resolve(trackingLinkStore)),
      create: jest.fn((data: Partial<GrowthTrackingLinkEntity>) => ({ ...data }) as GrowthTrackingLinkEntity),
      save: jest.fn((entity: GrowthTrackingLinkEntity) => {
        if (!entity.id)
          entity.id = `link-${++seq}`
        trackingLinkStore.push(entity)
        return Promise.resolve(entity)
      }),
      softDelete: jest.fn(() => Promise.resolve({ affected: 1 })),
    } as unknown as Repository<GrowthTrackingLinkEntity>

    const leadClickRepo = {
      create: jest.fn((data: Partial<GrowthLeadClickEventEntity>) => ({ ...data }) as GrowthLeadClickEventEntity),
      save: jest.fn((entity: GrowthLeadClickEventEntity) => {
        if (!entity.id)
          entity.id = `click-${++seq}`
        leadClickStore.push(entity)
        return Promise.resolve(entity)
      }),
      createQueryBuilder: jest.fn(() => {
        const qb = {
          andWhere: jest.fn().mockReturnThis(),
          getMany: jest.fn(() => Promise.resolve(leadClickStore)),
        }
        return qb
      }),
    } as unknown as Repository<GrowthLeadClickEventEntity>

    const siteRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(where.id === siteRecord.id ? siteRecord : null),
      ),
    } as unknown as Repository<CmsSiteEntity>

    const domainRepo = {
      findOne: jest.fn(({ where }: { where: { siteId: string, isPrimary: boolean } }) => {
        if (primaryDomainRecord?.siteId === where.siteId && where.isPrimary)
          return Promise.resolve(primaryDomainRecord)
        return Promise.resolve(null)
      }),
    } as unknown as Repository<CmsSiteDomainEntity>

    const siteScopeService = {
      assertSiteAccess: jest.fn(() => Promise.resolve()),
      getScopeContext: jest.fn(() =>
        Promise.resolve({
          userId: 'user-1',
          isAllScope,
          hasValidScope: true,
          effectiveScope: isAllScope ? 1 : 2,
          allowedSiteIds: isAllScope ? ('ALL' as const) : ['site-1'],
          teamUserIds: 'ALL' as const,
          hasExplicitSiteRestriction: !isAllScope,
        }),
      ),
    } as unknown as SiteScopeService

    service = new GrowthCampaignService(
      campaignRepo,
      trackingLinkRepo,
      leadClickRepo,
      siteRepo,
      domainRepo,
      siteScopeService,
    )
  })

  it('创建追踪链接应拦截外域与协议相对路径等开放重定向 payload', async () => {
    const invalidPaths = [
      'https://evil.com/phish',
      'http://evil.com',
      '//evil.com/login',
      '/\\evil.com',
      'javascript:alert(1)',
      '/products/../../etc/passwd',
      'products/no-leading-slash',
    ]

    for (const badPath of invalidPaths) {
      await expect(
        service.createTrackingLink(
          {
            campaignId: 'camp-1',
            siteId: 'site-1',
            label: '恶意路径测试',
            landingPath: badPath,
            utmSource: 'linkedin',
            utmMedium: 'paid_social',
            utmCampaign: 'q4',
          },
          'user-1',
        ),
      ).rejects.toMatchObject({
        code: GrowthErrorCode.TRACKING_LINK_LANDING_INVALID.code,
      })
    }
    expect(trackingLinkStore).toHaveLength(0)
  })

  it('应基于主域与合法相对路径拼装含标准 UTM 参数和 tf_cid 的追踪链接', async () => {
    const vo = await service.createTrackingLink(
      {
        campaignId: 'camp-1',
        siteId: 'site-1',
        label: 'LinkedIn 视频贴 #1',
        landingPath: '/products/cnc-lathe?ref=hero',
        utmSource: 'linkedin',
        utmMedium: 'paid_social',
        utmCampaign: 'cnc_q4',
        utmContent: 'video_1',
        linkCode: 'tf_demo01',
      },
      'user-1',
    )

    expect(vo.landingPath).toBe('/products/cnc-lathe')
    expect(vo.linkCode).toBe('tf_demo01')

    const parsed = new URL(vo.fullUrl)
    expect(parsed.origin).toBe('https://www.brand-us.com')
    expect(parsed.pathname).toBe('/products/cnc-lathe')
    expect(parsed.searchParams.get('ref')).toBe('hero')
    expect(parsed.searchParams.get('utm_source')).toBe('linkedin')
    expect(parsed.searchParams.get('utm_medium')).toBe('paid_social')
    expect(parsed.searchParams.get('utm_campaign')).toBe('cnc_q4')
    expect(parsed.searchParams.get('utm_content')).toBe('video_1')
    expect(parsed.searchParams.get('tf_cid')).toBe('tf_demo01')
  })

  it('非 ALL 数据范围用户创建跨站全局活动应被 403 拦截', async () => {
    isAllScope = false

    await expect(
      service.createCampaign(
        {
          siteId: null,
          code: 'GLOBAL-EDM',
          name: '全局活动',
          channel: 'edm',
        },
        'user-site-only',
      ),
    ).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_SITE_FORBIDDEN.code,
    })
  })

  it('停用或不存在站点应拒绝公开 lead-clicks 上报', async () => {
    siteRecord.status = CMS_SITE_STATUS.DISABLED
    await expect(
      service.recordPublicLeadClick({
        siteId: 'site-1',
        channelType: 'whatsapp',
        pageUrl: 'https://www.brand-us.com/products/cnc-lathe',
      }),
    ).rejects.toMatchObject({
      code: CmsErrorCode.SITE_DISABLED_FORBIDDEN.code,
    })

    await expect(
      service.recordPublicLeadClick({
        siteId: 'site-non-exists',
        channelType: 'mailto',
        pageUrl: 'https://www.brand-us.com/contact',
      }),
    ).rejects.toMatchObject({
      code: CmsErrorCode.SITE_DISABLED_FORBIDDEN.code,
    })
    expect(leadClickStore).toHaveLength(0)
  })

  it('公开 lead-clicks 应对 utmSnapshot 做白名单过滤并支持独立口径归因汇总', async () => {
    await service.createTrackingLink(
      {
        campaignId: 'camp-1',
        siteId: 'site-1',
        label: '主推链接',
        landingPath: '/products/cnc',
        utmSource: 'linkedin',
        utmMedium: 'paid_social',
        utmCampaign: 'cnc_q4',
        linkCode: 'tf_abc123',
      },
      'user-1',
    )

    const click1 = await service.recordPublicLeadClick({
      siteId: 'site-1',
      channelType: 'whatsapp',
      pageUrl: 'https://www.brand-us.com/products/cnc',
      tfCid: 'tf_abc123',
      visitorHash: 'visitor-1',
      utmSnapshot: {
        gclid: 'gclid-val-1',
        utm_source: 'linkedin',
        evilScript: '<script>alert(1)</script>',
        adminOverride: true,
        firstTouch: {
          fbclid: 'fb-1',
          hackedField: 'drop table',
        },
      },
    })

    expect(click1.recorded).toBe(true)
    expect(leadClickStore[0].utmSnapshot).toEqual({
      gclid: 'gclid-val-1',
      utm_source: 'linkedin',
      firstTouch: {
        fbclid: 'fb-1',
      },
    })
    expect(leadClickStore[0].utmSnapshot).not.toHaveProperty('evilScript')
    expect(leadClickStore[0].utmSnapshot).not.toHaveProperty('adminOverride')

    await service.recordPublicLeadClick({
      siteId: 'site-1',
      channelType: 'mailto',
      pageUrl: 'https://www.brand-us.com/contact',
      visitorHash: 'visitor-2',
      utmSnapshot: {},
    })

    const summary = await service.getAttributionSummary({}, 'user-1')
    expect(summary.totalLeadClicks).toBe(2)
    expect(summary.uniqueVisitors).toBe(2)
    expect(summary.verifiableLeadClicks).toBe(1)
    expect(summary.unknownSourceClicks).toBe(1)
    expect(summary.bySource).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'linkedin', totalClicks: 1 }),
        expect.objectContaining({ source: '未知', totalClicks: 1 }),
      ]),
    )
  })
})
