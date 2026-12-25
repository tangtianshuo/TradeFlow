import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { OutboxService } from '../../../worker/outbox.service'
import { SystemErrorCode } from '../../system/error-codes'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { CMS_DNS_STATUS, CMS_OUTBOX_TASKS, CMS_TLS_STATUS } from '../cms.constants'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsTemplateEntity } from '../entities/cms-template.entity'
import { CmsErrorCode } from '../error-codes'
import { CmsSiteService } from './site.service'

interface MockRepo<T extends object> {
  repo: Repository<T>
  create: jest.Mock<(data: Partial<T>) => T>
  save: jest.Mock<(entity: T) => Promise<T>>
  find: jest.Mock<(...args: unknown[]) => Promise<T[]>>
  findOne: jest.Mock<(...args: unknown[]) => Promise<T | null>>
  softDelete: jest.Mock<(id: string) => Promise<{ affected: number }>>
}

function createRepoMock<T extends object>(): MockRepo<T> {
  const create = jest.fn((data: Partial<T>) => ({ ...data }) as T)
  const save = jest.fn((entity: T) => Promise.resolve({ id: 'gen-id', ...entity }))
  const find = jest.fn(() => Promise.resolve([] as T[]))
  const findOne = jest.fn(() => Promise.resolve(null as T | null))
  const softDelete = jest.fn(() => Promise.resolve({ affected: 1 }))
  return {
    repo: { create, save, find, findOne, softDelete } as unknown as Repository<T>,
    create,
    save,
    find,
    findOne,
    softDelete,
  }
}

describe('CmsSiteService', () => {
  let service: CmsSiteService
  let siteRepo: MockRepo<CmsSiteEntity>
  let domainRepo: MockRepo<CmsSiteDomainEntity>
  let templateRepo: MockRepo<CmsTemplateEntity>
  let assertSiteAccessMock: jest.Mock<(userId: string, siteId: string) => Promise<void>>
  let enqueueMock: jest.Mock<(...args: unknown[]) => Promise<unknown>>

  beforeEach(() => {
    siteRepo = createRepoMock<CmsSiteEntity>()
    domainRepo = createRepoMock<CmsSiteDomainEntity>()
    templateRepo = createRepoMock<CmsTemplateEntity>()
    assertSiteAccessMock = jest.fn(() => Promise.resolve())
    enqueueMock = jest.fn(() =>
      Promise.resolve({
        task: { id: 'task-1' },
        deduplicated: false,
      }),
    )

    const siteScopeService = {
      assertSiteAccess: assertSiteAccessMock,
      getScopeContext: jest.fn(() =>
        Promise.resolve({
          userId: 'user-1',
          isAllScope: true,
          hasValidScope: true,
          effectiveScope: 1,
          allowedSiteIds: 'ALL' as const,
          teamUserIds: 'ALL' as const,
          hasExplicitSiteRestriction: false,
        }),
      ),
    } as unknown as SiteScopeService

    const outboxService = {
      enqueue: enqueueMock,
    } as unknown as OutboxService

    const dataSource = {
      transaction: jest.fn(),
    } as unknown as DataSource

    service = new CmsSiteService(
      siteRepo.repo,
      domainRepo.repo,
      templateRepo.repo,
      dataSource,
      siteScopeService,
      outboxService,
    )
  })

  it('越权访问未授权站点时应抛出 403 越权错误', async () => {
    assertSiteAccessMock.mockRejectedValueOnce(
      businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      }),
    )

    await expect(service.getById('site-forbidden', 'user-1')).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_SITE_FORBIDDEN.code,
    })
    expect(siteRepo.findOne).not.toHaveBeenCalled()
  })

  it('绑定域名时应归一化为小写并去除协议与端口', async () => {
    siteRepo.findOne.mockResolvedValueOnce({ id: 'site-1', code: 'brand-a' } as CmsSiteEntity)
    domainRepo.findOne.mockResolvedValue(null)
    domainRepo.save.mockImplementation((entity: CmsSiteDomainEntity) =>
      Promise.resolve({
        ...entity,
        id: 'domain-1',
        createTime: new Date(),
        updateTime: new Date(),
      }),
    )

    const result = await service.bindDomain(
      'site-1',
      { host: ' HTTPS://WWW.Brand-Example.COM:8443/ ', isPrimary: true },
      'user-1',
    )

    expect(result.host).toBe('www.brand-example.com')
    expect(result.isPrimary).toBe(true)
    expect(result.dnsStatus).toBe(CMS_DNS_STATUS.PENDING)
    expect(result.tlsStatus).toBe(CMS_TLS_STATUS.UNISSUED)
  })

  it('域名已被其他站点占用时应抛出 DOMAIN_HOST_DUPLICATE', async () => {
    siteRepo.findOne.mockResolvedValueOnce({ id: 'site-1' } as CmsSiteEntity)
    domainRepo.findOne.mockResolvedValueOnce({
      id: 'domain-other',
      siteId: 'site-2',
      host: 'www.taken.com',
    } as CmsSiteDomainEntity)

    await expect(
      service.bindDomain('site-1', { host: 'WWW.TAKEN.COM', isPrimary: false }, 'user-1'),
    ).rejects.toMatchObject({
      code: CmsErrorCode.DOMAIN_HOST_DUPLICATE.code,
    })
  })

  it('站点已配置主域时再绑定主域应抛出 DOMAIN_PRIMARY_CONFLICT', async () => {
    siteRepo.findOne.mockResolvedValueOnce({ id: 'site-1' } as CmsSiteEntity)
    domainRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'domain-primary',
        siteId: 'site-1',
        host: 'www.main.com',
        isPrimary: true,
      } as CmsSiteDomainEntity)

    await expect(
      service.bindDomain('site-1', { host: 'www.second-primary.com', isPrimary: true }, 'user-1'),
    ).rejects.toMatchObject({
      code: CmsErrorCode.DOMAIN_PRIMARY_CONFLICT.code,
    })
  })

  it('手动触发域名探测时应入队 cms.domain.verify 并返回任务信息', async () => {
    siteRepo.findOne.mockResolvedValueOnce({ id: 'site-1' } as CmsSiteEntity)
    domainRepo.findOne.mockResolvedValueOnce({
      id: 'domain-1',
      siteId: 'site-1',
      host: 'www.brand.com',
    } as CmsSiteDomainEntity)

    const result = await service.triggerDomainVerify('site-1', 'domain-1', 'user-1')

    expect(result.taskId).toBe('task-1')
    expect(result.domainId).toBe('domain-1')
    expect(result.host).toBe('www.brand.com')
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: CMS_OUTBOX_TASKS.DOMAIN_VERIFY,
        connectionKey: 'domain:domain-1',
        isOutbound: false,
        payload: {
          siteId: 'site-1',
          domainId: 'domain-1',
          host: 'www.brand.com',
        },
      }),
    )
  })

  it('更新站点局部 siteConfig 时应非破坏性保留原有的 heroSlides 与品牌扩展文案', async () => {
    siteRepo.findOne.mockResolvedValueOnce({
      id: 'site-1',
      code: 'poenyhome',
      name: 'Poenyhome',
      locales: ['en', 'zh-CN'],
      defaultLocale: 'en',
      siteConfig: {
        publicBrandNameI18n: { en: 'POENYHOME', 'zh-CN': '宝尼家居' },
        heroSlides: [
          {
            enabled: true,
            imageUrl: '/media/hero-1.webp',
            titleI18n: { en: 'Insulated Drinkware', 'zh-CN': '保温器皿' },
            descriptionI18n: { en: 'OEM/ODM', 'zh-CN': '定制生产' },
          },
        ],
        trustedDomains: ['alibaba.com'],
      },
      contactConfig: { email: 'info@poenyhome.com', phone: '+86-512-0000' },
      themeConfig: {},
      navigationI18n: {},
      seoDefaultsI18n: {},
    } as unknown as CmsSiteEntity)

    const updated = await service.update(
      'site-1',
      {
        siteConfig: {
          trustedDomains: ['alibaba.com', 'tiktok.com'],
          autoReceipt: true,
        },
        contactConfig: {
          email: 'sales@poenyhome.com',
        },
      },
      'user-1',
    )

    expect(updated.siteConfig.trustedDomains).toEqual(['alibaba.com', 'tiktok.com'])
    expect(updated.siteConfig.autoReceipt).toBe(true)
    expect(updated.siteConfig.publicBrandNameI18n).toEqual({
      en: 'POENYHOME',
      'zh-CN': '宝尼家居',
    })
    expect(updated.siteConfig.heroSlides).toHaveLength(1)
    expect(updated.contactConfig).toEqual({
      email: 'sales@poenyhome.com',
      phone: '+86-512-0000',
    })
  })
})
