import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import { CmsPageBlockEntity } from '../../cms/entities/cms-page-block.entity'
import type { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import type { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import type { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { GrowthAiDraftEntity } from '../entities/growth-ai-draft.entity'
import { GrowthAiProviderEntity } from '../entities/growth-ai-provider.entity'
import { GrowthErrorCode } from '../error-codes'
import {
  GROWTH_AI_DRAFT_STATUS,
  GROWTH_AI_DRAFT_TYPE,
  GROWTH_AI_SOURCE_TYPE,
  GROWTH_ENABLE_STATUS,
  GROWTH_OUTBOX_TASKS,
} from '../growth.constants'
import { GrowthAiDraftService } from './ai-draft.service'
import { GrowthAiGenerateHandler } from './ai-generate.handler'
import { GrowthAiProviderService } from './ai-provider.service'

describe('AI 提供商配置、草稿降级与采纳回写', () => {
  let cryptoService: CredentialsCryptoService
  let providerService: GrowthAiProviderService
  let draftService: GrowthAiDraftService
  let generateHandler: GrowthAiGenerateHandler

  let providerStore: GrowthAiProviderEntity[]
  let draftStore: GrowthAiDraftEntity[]
  let siteProductStore: PimSiteProductEntity[]
  let pageBlockStore: CmsPageBlockEntity[]
  let enqueueMock: jest.Mock<(...args: unknown[]) => Promise<unknown>>
  let originalFetch: typeof globalThis.fetch
  let seq: number

  beforeEach(() => {
    seq = 1
    originalFetch = globalThis.fetch

    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'env')
          return 'test'
        return undefined
      }),
    } as unknown as ConfigService
    cryptoService = new CredentialsCryptoService(configService)

    providerStore = []
    draftStore = []
    siteProductStore = [
      {
        id: 'sp-1',
        siteId: 'site-1',
        productId: 'prod-1',
        isPublished: true,
        overrideTitleI18n: { 'zh-CN': '中文原标题' },
        overrideSummaryI18n: null,
        overrideDescriptionI18n: null,
        overrideSeoI18n: {
          title: { 'zh-CN': '中文SEO标题' },
        },
      } as unknown as PimSiteProductEntity,
    ]
    pageBlockStore = [
      {
        id: 'blk-1',
        siteId: 'site-1',
        pageId: 'page-1',
        blockKey: 'hero',
        blockType: 'HERO',
        isOverridden: false,
        contentI18n: {
          'zh-CN': { title: '原有中文区块' },
        },
      } as unknown as CmsPageBlockEntity,
    ]

    enqueueMock = jest.fn(() =>
      Promise.resolve({ task: { id: 'outbox-1' }, deduplicated: false }),
    )

    const providerRepo = {
      findOne: jest.fn(({ where }: { where: Record<string, unknown> }) => {
        const found = providerStore.find((p) => {
          if (where.id && p.id !== where.id)
            return false
          if (where.isDefault !== undefined && p.isDefault !== where.isDefault)
            return false
          if (where.status !== undefined && p.status !== where.status)
            return false
          return true
        })
        return Promise.resolve(found ?? null)
      }),
      create: jest.fn((data: Partial<GrowthAiProviderEntity>) => ({ ...data }) as GrowthAiProviderEntity),
      save: jest.fn((entity: GrowthAiProviderEntity) => {
        if (!entity.id) {
          entity.id = `prov-${++seq}`
          providerStore.push(entity)
        }
        return Promise.resolve(entity)
      }),
      createQueryBuilder: jest.fn(() => ({
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn(() => Promise.resolve({ affected: 1 })),
        getManyAndCount: jest.fn(() => Promise.resolve([providerStore, providerStore.length])),
      })),
    } as unknown as Repository<GrowthAiProviderEntity>

    const draftRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(draftStore.find(d => d.id === where.id) ?? null),
      ),
      create: jest.fn((data: Partial<GrowthAiDraftEntity>) => ({ ...data }) as GrowthAiDraftEntity),
      save: jest.fn((entity: GrowthAiDraftEntity) => {
        if (!entity.id) {
          entity.id = `draft-${++seq}`
          draftStore.push(entity)
        }
        return Promise.resolve(entity)
      }),
      createQueryBuilder: jest.fn(() => ({
        orderBy: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn(() => Promise.resolve([draftStore, draftStore.length])),
      })),
    } as unknown as Repository<GrowthAiDraftEntity>

    const siteRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(where.id === 'site-1' ? ({ id: 'site-1' } as CmsSiteEntity) : null),
      ),
    } as unknown as Repository<CmsSiteEntity>

    const pageBlockRepo = {
      findOne: jest.fn(({ where }: { where: { id: string, siteId: string } }) =>
        Promise.resolve(
          pageBlockStore.find(b => b.id === where.id && b.siteId === where.siteId) ?? null,
        ),
      ),
      save: jest.fn((entity: CmsPageBlockEntity) => Promise.resolve(entity)),
    } as unknown as Repository<CmsPageBlockEntity>

    const productRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          where.id === 'prod-1'
            ? ({
                id: 'prod-1',
                spuCode: 'SPU-01',
                nameI18n: { en: 'CNC Lathe' },
              } as unknown as PimProductEntity)
            : null,
        ),
      ),
    } as unknown as Repository<PimProductEntity>

    const skuVersionRepo = {
      findOne: jest.fn(() => Promise.resolve(null as PimSkuVersionEntity | null)),
    } as unknown as Repository<PimSkuVersionEntity>

    const siteProductRepo = {
      findOne: jest.fn(({ where }: { where: Record<string, unknown> }) => {
        const found = siteProductStore.find((sp) => {
          if (where.id && sp.id !== where.id)
            return false
          if (where.siteId && sp.siteId !== where.siteId)
            return false
          if (where.productId && sp.productId !== where.productId)
            return false
          return true
        })
        return Promise.resolve(found ?? null)
      }),
      save: jest.fn((entity: PimSiteProductEntity) => Promise.resolve(entity)),
    } as unknown as Repository<PimSiteProductEntity>

    const dataSource = {
      transaction: jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          getRepository: (entityCls: unknown) => {
            if (entityCls === GrowthAiProviderEntity)
              return providerRepo
            if (entityCls === GrowthAiDraftEntity)
              return draftRepo
            if (entityCls === PimSiteProductEntity)
              return siteProductRepo
            if (entityCls === CmsPageBlockEntity)
              return pageBlockRepo
            throw new Error(`未 mock 的 Entity: ${String(entityCls)}`)
          },
        } as unknown as EntityManager
        return cb(manager)
      }),
    } as unknown as DataSource

    const siteScopeService = {
      assertSiteAccess: jest.fn(() => Promise.resolve()),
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

    providerService = new GrowthAiProviderService(providerRepo, dataSource, cryptoService)
    draftService = new GrowthAiDraftService(
      draftRepo,
      providerRepo,
      siteRepo,
      pageBlockRepo,
      productRepo,
      skuVersionRepo,
      siteProductRepo,
      dataSource,
      siteScopeService,
      outboxService,
    )
    generateHandler = new GrowthAiGenerateHandler(
      draftRepo,
      providerRepo,
      productRepo,
      skuVersionRepo,
      cryptoService,
    )
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('创建与查询 AI 提供商应使用密文落库且仅返回脱敏掩码 Key', async () => {
    const created = await providerService.create({
      name: '主力 OpenAI',
      baseUrl: 'https://api.openai.com/v1/',
      modelName: 'gpt-4o-mini',
      apiKey: 'sk-proj-abcdef1234',
      isDefault: true,
    })

    expect(created.apiKeyMask).toBe('sk-****1234')
    expect(created).not.toHaveProperty('apiKeyEncrypted')
    expect(providerStore[0].apiKeyEncrypted).toMatch(/^v1:/)
    expect(providerStore[0].apiKeyEncrypted).not.toContain('abcdef1234')

    const page = await providerService.getPage({ pageNo: 1, pageSize: 10 })
    expect(page.list).toHaveLength(1)
    expect(page.list[0].apiKeyMask).toBe('sk-****1234')
    expect(page.list[0]).not.toHaveProperty('apiKeyEncrypted')
  })

  it('空正文草稿在采纳回写时应抛出 AI_DRAFT_APPLY_EMPTY 异常', async () => {
    const manualDraft = await draftService.generate(
      {
        siteId: 'site-1',
        productId: 'prod-1',
        locale: 'en',
        manualOnly: true,
        finalContent: { title: '   ', summary: '', seo: { title: ' ' } },
      },
      'user-1',
    )

    expect(manualDraft.sourceType).toBe(GROWTH_AI_SOURCE_TYPE.MANUAL_FALLBACK)
    expect(enqueueMock).not.toHaveBeenCalled()

    await expect(
      draftService.applyDraft(
        manualDraft.id,
        { targetType: 'pim_site_product' },
        'user-1',
      ),
    ).rejects.toMatchObject({
      code: GrowthErrorCode.AI_DRAFT_APPLY_EMPTY.code,
    })
  })

  it('AI 模型调用失败置为 FAILED 后应支持人工降级编辑并采纳回写 pim_site_product', async () => {
    await providerService.create({
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      modelName: 'gpt-4o-mini',
      apiKey: 'sk-test-key-9999',
      isDefault: true,
      status: GROWTH_ENABLE_STATUS.ENABLED,
    })

    const draft = await draftService.generate(
      {
        siteId: 'site-1',
        productId: 'prod-1',
        locale: 'en',
        draftType: GROWTH_AI_DRAFT_TYPE.PRODUCT_DETAIL,
      },
      'user-1',
    )

    expect(draft.status).toBe(GROWTH_AI_DRAFT_STATUS.QUEUED)
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: GROWTH_OUTBOX_TASKS.AI_GENERATE,
      }),
      expect.anything(),
    )

    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 504,
        text: () => Promise.resolve('Gateway Timeout'),
      } as unknown as Response),
    )

    await expect(
      generateHandler.handle({
        id: 'task-1',
        payload: { draftId: draft.id },
      } as unknown as OutboxTaskEntity),
    ).rejects.toThrow('HTTP 504')

    expect(draftStore[0].status).toBe(GROWTH_AI_DRAFT_STATUS.FAILED)
    expect(draftStore[0].lastError).toContain('HTTP 504')

    const edited = await draftService.editDraft(
      draft.id,
      {
        finalContent: {
          title: 'Industrial CNC Lathe 5-Axis',
          summary: 'High precision machining center for export',
          body: '<p>Full technical details</p>',
          seo: {
            title: 'Industrial CNC Lathe | Brand US',
            description: 'Factory direct CNC lathe',
            keywords: 'cnc lathe, machining',
            slug: 'industrial-cnc-lathe',
          },
        },
      },
      'user-1',
    )

    expect(edited.status).toBe(GROWTH_AI_DRAFT_STATUS.EDITED)
    expect(edited.sourceType).toBe(GROWTH_AI_SOURCE_TYPE.MANUAL_FALLBACK)

    const applied = await draftService.applyDraft(
      draft.id,
      { targetType: 'pim_site_product' },
      'user-1',
    )

    expect(applied.status).toBe(GROWTH_AI_DRAFT_STATUS.PUBLISHED)
    expect(applied.appliedTarget).toBe('pim_site_product:sp-1')
    expect(siteProductStore[0].overrideTitleI18n).toEqual({
      'zh-CN': '中文原标题',
      en: 'Industrial CNC Lathe 5-Axis',
    })
    expect(siteProductStore[0].overrideSummaryI18n).toEqual({
      en: 'High precision machining center for export',
    })
    expect(siteProductStore[0].overrideDescriptionI18n).toEqual({
      en: '<p>Full technical details</p>',
    })
    expect(siteProductStore[0].overrideSeoI18n).toEqual({
      title: {
        'zh-CN': '中文SEO标题',
        en: 'Industrial CNC Lathe | Brand US',
      },
      description: {
        en: 'Factory direct CNC lathe',
      },
      keywords: {
        en: 'cnc lathe, machining',
      },
      slug: {
        en: 'industrial-cnc-lathe',
      },
    })
  })

  it('人工采纳草稿回写 cms_page_block 时应合并双语内容并标记 isOverridden=true', async () => {
    const manualDraft = await draftService.generate(
      {
        siteId: 'site-1',
        locale: 'en',
        manualOnly: true,
        finalContent: {
          title: 'Global Precision Manufacturing',
          summary: 'ISO 9001 certified supplier',
        },
      },
      'user-1',
    )

    const applied = await draftService.applyDraft(
      manualDraft.id,
      { targetType: 'cms_page_block', targetId: 'blk-1' },
      'user-1',
    )

    expect(applied.status).toBe(GROWTH_AI_DRAFT_STATUS.PUBLISHED)
    expect(applied.appliedTarget).toBe('cms_page_block:blk-1')
    expect(pageBlockStore[0].isOverridden).toBe(true)
    expect(pageBlockStore[0].contentI18n).toEqual({
      'zh-CN': { title: '原有中文区块' },
      en: {
        title: 'Global Precision Manufacturing',
        summary: 'ISO 9001 certified supplier',
      },
    })
  })
})
