import { describe, expect, it, jest } from '@jest/globals'

import { AiToolRegistry, ScriptPendingApprovalError, TOOL_PERMISSION_MAP } from './ai-tool.registry'
import { CMS_PERMISSION_CODES } from '../../cms/permissions'
import { GROWTH_PERMISSION_CODES } from '../../growth/permissions'
import { ORDER_PERMISSION_CODES } from '../../order/permissions'
import { PIM_PERMISSION_CODES } from '../../pim/permissions'
import { SYSTEM_PERMISSION_CODES } from '../../system/permissions'
import { DATA_SCOPE_SELF } from '../../system/system.constants'
import { AI_APPROVAL_KIND_CODE_EXEC } from '../ai.constants'

const SCOPE_STUB = {
  hasValidScope: true, userId: 'owner', effectiveScope: DATA_SCOPE_SELF, hasExplicitSiteRestriction: true, allowedSiteIds: ['site-a'],
}

function makeDeps(options: { enableCodeExec?: boolean, sandboxEnabled?: boolean } = {}) {
  const codes = new Set<string>()
  const workers = {
    executionAccess: () => Promise.resolve({ worker: { ownerUserId: 'owner', enableCodeExec: options.enableCodeExec === true }, codes }),
  }
  const scope = { getScopeContext: () => Promise.resolve(SCOPE_STUB) }
  const approvals = {
    findApprovedScript: jest.fn<() => Promise<{ id: string } | null>>(() => Promise.resolve(null)),
    createPending: jest.fn(() => Promise.resolve('approval-1')),
    consumeApprovedScript: jest.fn(() => Promise.resolve(true)),
  }
  const sandbox = {
    enabled: options.sandboxEnabled !== false,
    timeoutMs: 30_000,
    execute: jest.fn(() => Promise.resolve({ exitCode: 0, stdout: 'done', stderr: '', durationMs: 5, truncated: false })),
  }
  const qb = { alias: 'order', andWhere: jest.fn(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getMany: jest.fn(() => Promise.resolve([])) }
  const evidenceQuery = {
    innerJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getQueryAndParameters: () => ['SELECT 1', []],
  }
  const evidence = { createQueryBuilder: () => evidenceQuery, query: jest.fn(() => Promise.resolve([])) }
  const registry = new AiToolRegistry(
    { createQueryBuilder: () => qb } as never,
    {} as never,
    {} as never,
    {} as never,
    workers as never,
    scope as never,
    approvals as never,
    sandbox as never,
    evidence as never,
  )
  return { codes, qb, approvals, sandbox, registry, evidenceQuery, evidence }
}

describe('员工工具权限', () => {
  it('获客工具只读授权站点证据，执行前撤权不再查询', async () => {
    const { codes, registry, evidenceQuery, evidence } = makeDeps()
    codes.add(GROWTH_PERMISSION_CODES.PROSPECT_QUERY)
    const tool = (await registry.authorized('w')).find(t => t.spec.name === 'lookup_prospects')!
    const ctx = { taskId: 't', workerId: 'w', bizRef: null }
    await tool.execute({ keyword: 'filter' }, ctx)
    expect(evidenceQuery.andWhere).toHaveBeenCalledWith(expect.stringContaining('p.siteId'), { sites: ['site-a'] })
    expect(evidenceQuery.where).toHaveBeenCalledWith(expect.stringContaining('ignored'))
    codes.clear()
    await expect(tool.execute({}, ctx)).rejects.toThrow('工具授权已失效')
    expect(evidence.query).toHaveBeenCalledTimes(1)
  })

  it('空授权只能汇报，执行前重新检查授权、站点和负责人', async () => {
    const { codes, qb, registry } = makeDeps()
    expect((await registry.authorized('w')).map(t => t.spec.name)).toEqual(['report_result'])
    codes.add(ORDER_PERMISSION_CODES.ORDER_QUERY)
    const tool = (await registry.authorized('w')).find(t => t.spec.name === 'query_orders')!
    const ctx = { taskId: 't', workerId: 'w', bizRef: null }
    await tool.execute({}, ctx)
    expect(qb.andWhere).toHaveBeenCalledWith(expect.any(String), { allowedSites: ['site-a'] })
    expect(qb.andWhere).toHaveBeenCalledWith(expect.any(String), { scopeUserId: 'owner' })
    codes.clear()
    await expect(tool.execute({}, ctx)).rejects.toThrow('工具授权已失效')
    expect(qb.getMany).toHaveBeenCalledTimes(1)
  })
})

describe('run_script 代码执行工具', () => {
  const ctx = { taskId: 't', workerId: 'w', bizRef: null }

  it('员工关闭代码执行开关或沙箱未启用时，工具不出现在清单中', async () => {
    const disabledWorker = makeDeps({ enableCodeExec: false })
    expect((await disabledWorker.registry.authorized('w')).map(t => t.spec.name)).not.toContain('run_script')
    const sandboxOff = makeDeps({ enableCodeExec: true, sandboxEnabled: false })
    expect((await sandboxOff.registry.authorized('w')).map(t => t.spec.name)).not.toContain('run_script')
    const enabled = makeDeps({ enableCodeExec: true })
    expect((await enabled.registry.authorized('w')).map(t => t.spec.name)).toContain('run_script')
  })

  it('首次调用应送审建单并抛出送审信号，loop 据此以待审批收场', async () => {
    const { approvals, registry } = makeDeps({ enableCodeExec: true })
    const tool = (await registry.authorized('w')).find(t => t.spec.name === 'run_script')!
    await expect(tool.execute({ script: 'echo hi', language: 'bash', purpose: '测试' }, ctx))
      .rejects.toBeInstanceOf(ScriptPendingApprovalError)
    expect(approvals.createPending).toHaveBeenCalledWith(
      't',
      'w',
      expect.objectContaining({
        kind: AI_APPROVAL_KIND_CODE_EXEC,
        script: 'echo hi',
        language: 'bash',
        purpose: '测试',
        scriptHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    )
  })

  it('命中已批准脚本应执行沙箱并消费审批，结果回给模型', async () => {
    const { approvals, sandbox, registry } = makeDeps({ enableCodeExec: true })
    approvals.findApprovedScript.mockImplementation(() => Promise.resolve({ id: 'approval-9' }))
    const tool = (await registry.authorized('w')).find(t => t.spec.name === 'run_script')!
    const output = await tool.execute({ script: 'echo hi', language: 'bash', purpose: '测试' }, ctx)
    expect(sandbox.execute).toHaveBeenCalledWith({ script: 'echo hi', language: 'bash', timeoutMs: 30_000 })
    expect(approvals.consumeApprovedScript).toHaveBeenCalledWith('approval-9')
    expect(output).toMatchObject({ ok: true, exitCode: 0, stdout: 'done' })
  })

  it('沙箱不可用时应返回可读失败且不消费审批（模型可改走站内工具）', async () => {
    const { approvals, sandbox, registry } = makeDeps({ enableCodeExec: true })
    approvals.findApprovedScript.mockImplementation(() => Promise.resolve({ id: 'approval-9' }))
    sandbox.execute.mockImplementation(() => Promise.reject(new Error('down')))
    const tool = (await registry.authorized('w')).find(t => t.spec.name === 'run_script')!
    const output = await tool.execute({ script: 'echo hi', language: 'bash', purpose: '测试' }, ctx)
    expect(output).toMatchObject({ ok: false })
    expect(String((output as { error: string }).error)).toContain('沙箱暂不可用')
    expect(approvals.consumeApprovedScript).not.toHaveBeenCalled()
  })

  it('入参不合法应直接拒绝：空脚本、语言白名单、超长脚本均不建审批单', async () => {
    const { approvals, registry } = makeDeps({ enableCodeExec: true })
    const tool = (await registry.authorized('w')).find(t => t.spec.name === 'run_script')!
    expect(await tool.execute({ script: '  ', language: 'bash', purpose: 'x' }, ctx)).toMatchObject({ ok: false })
    expect(await tool.execute({ script: 'echo', language: 'python', purpose: 'x' }, ctx)).toMatchObject({ ok: false })
    expect(await tool.execute({ script: 'a'.repeat(64_001), language: 'bash', purpose: 'x' }, ctx)).toMatchObject({ ok: false })
    expect(approvals.createPending).not.toHaveBeenCalled()
  })
})

describe('站群运维、商品上架维护与独立站内容工具门禁', () => {
  it('按权限点精准门控运维、PIM 与 CMS 工具集，并拦截无任务上下文或未确认的线上发布', async () => {
    const { codes, registry } = makeDeps()
    expect(TOOL_PERMISSION_MAP.inspect_sites_ops).toBe(CMS_PERMISSION_CODES.SITE_QUERY)
    expect(TOOL_PERMISSION_MAP.inspect_outbox_tasks).toBe(SYSTEM_PERMISSION_CODES.OUTBOX_QUERY)
    expect(TOOL_PERMISSION_MAP.save_product_spu).toBe(PIM_PERMISSION_CODES.PRODUCT_UPDATE)
    expect(TOOL_PERMISSION_MAP.upsert_site_product_listing).toBe(PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE)
    expect(TOOL_PERMISSION_MAP.manage_site_content).toBe(CMS_PERMISSION_CODES.SITE_UPDATE)

    codes.add(CMS_PERMISSION_CODES.SITE_QUERY)
    codes.add(CMS_PERMISSION_CODES.SITE_PUBLISH)
    codes.add(PIM_PERMISSION_CODES.PRODUCT_UPDATE)

    const authorized = await registry.authorized('w')
    const names = authorized.map(t => t.spec.name)
    expect(names).toEqual(expect.arrayContaining(['inspect_sites_ops', 'publish_site_release', 'save_product_spu', 'report_result']))
    expect(names).not.toContain('manage_site_content')

    const publishTool = authorized.find(t => t.spec.name === 'publish_site_release')!
    expect(await publishTool.execute({ siteIdOrCode: 'poenyhome', releaseNote: 'v5', confirmPublish: true }, { taskId: '', workerId: 'w', bizRef: null }))
      .toMatchObject({ ok: false, error: expect.stringContaining('正式派单任务') })
    expect(await publishTool.execute({ siteIdOrCode: 'poenyhome', releaseNote: 'v5', confirmPublish: false }, { taskId: 'task-1', workerId: 'w', bizRef: null }))
      .toMatchObject({ ok: false, error: expect.stringContaining('confirmPublish') })
  })
})
