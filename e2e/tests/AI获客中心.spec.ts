import { expect, test } from '@playwright/test'
import { mockAuthState } from './support/auth'

test('获客工作台可复核企业，未授权海运时阻止付费，TED 示例创建任务', async ({ page }) => {
  await mockAuthState(page, ['growth:prospect:query', 'growth:prospect:run', 'growth:prospect:review'])
  const company = {
    id: 'c1',
    name: '测试机构',
    market: 'DEU',
    note: '',
    status: 'pending',
    lastSeen: Date.now(),
  }
  const evidence = {
    id: 'e1',
    source: 'ted',
    term: '42514310',
    time: Date.now(),
    signal: {
      role: 'buyer',
      link: 'https://ted.europa.eu/en/notice/-/detail/406198-2026',
      reference: '406198-2026',
      main: true,
      published: '2026-01-01',
    },
  }
  const submitted: unknown[] = []
  await page.route('**/api/growth/prospects**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname.split('/prospects')[1]
    let data: unknown
    if (path === '/options')
      data = {
        sites: [{ id: 's1', name: '测试站' }],
        products: [],
        tavily: { enabled: false, daily: 10 },
        importyeti: { enabled: true, daily: 10 },
      }
    else if (path === '/runs') {
      if (req.method() === 'POST') {
        submitted.push(req.postDataJSON())
        data = 'r1'
      } else data = { total: 0, list: [] }
    } else if (path === '/c1/review') {
      Object.assign(company, req.postDataJSON())
      data = null
    } else if (path === '/c1') data = { company, evidence: [evidence] }
    else data = { list: [{ ...company, latest: evidence }], total: 1, counts: { [company.status]: 1 } }
    await route.fulfill({ json: { code: 0, data } })
  })
  await page.goto('/growth/prospect')
  await page.getByRole('button', { name: '测试机构' }).first().click()
  await expect(page.getByRole('link', { name: '查看公告 406198-2026' })).toHaveAttribute(
    'href',
    evidence.signal.link,
  )
  await page.getByRole('dialog').getByText('已保留', { exact: true }).click()
  await page.getByRole('button', { name: '保存审核' }).click()
  await expect(page.getByText('已保存审核结论')).toBeVisible()
  expect(company.status).toBe('kept')
  await page.getByText('新建获客任务', { exact: false }).first().click()
  const dlg = page.getByRole('dialog')
  await dlg.getByText('美国海运 · ImportYeti').click()
  await expect(dlg.getByText('需要美国进口数据扣点权限')).toBeVisible()
  await expect(dlg.getByRole('button', { name: '提交采集' })).toBeDisabled()
  await dlg.getByText('企业搜索 · Tavily').click()
  await expect(dlg.getByText(/TAVILY_API_KEY/)).toBeVisible()
  await dlg.getByText('欧盟采购 · TED').click()
  await dlg.getByText('填入德国空气过滤器示例').click()
  await dlg.getByRole('button', { name: '提交采集' }).click()
  await expect(page.getByRole('button', { name: '刷新任务' })).toBeVisible()
  expect(submitted).toEqual([
    expect.objectContaining({
      siteId: 's1',
      market: 'DEU',
      source: 'ted',
      term: '42514310',
      mainOnly: true,
      limit: 100,
    }),
  ])
})

test('采购候选需独立验证，通过后用候选编号加入 CRM，不从浏览器提交个人资料', async ({ page }) => {
  await mockAuthState(page, [
    'growth:prospect:query', 'growth:prospect:hunter', 'growth:prospect:accept',
    'crm:account:query', 'crm:account:update',
  ])
  const company = { id: 'p', name: 'north.example.org', market: 'USA', status: 'kept', note: '', lastSeen: Date.now() }
  const operations: Record<string, unknown>[] = []
  let saved: unknown
  await page.route('**/api/growth/prospects**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname.split('/prospects')[1]
    let data: unknown
    if (path === '/options') {
      data = { sites: [{ id: 's1', name: '北美测试站' }], products: [], tavily: {}, importyeti: {} }
    } else if (path === '/p') {
      data = { company, evidence: [] }
    } else if (path === '/p/hunter') {
      operations.push(req.postDataJSON())
      data = 'job'
    } else if (path === '/p/people') {
      const verified = operations.length === 2
      data = {
        enabled: true, daily: 5, domain: company.name, latest: null,
        people: operations.length ? [{
          name: 'Rin Demo', title: 'Purchasing Manager', id: 'contact', email: 'rin@north.example.org',
          status: verified ? 'valid' : 'unchecked', eligible: verified, joined: !!saved,
        }] : [],
      }
    } else if (path === '/p/accept') {
      saved = req.postDataJSON()
      data = { accountId: 'a1', accountNo: 'ACC-001', contactId: 'c1' }
    } else {
      data = { list: [company], total: 1, counts: { kept: 1 } }
    }
    await route.fulfill({ json: { code: 0, data } })
  })
  await page.goto('/growth/prospect')
  await page.getByRole('button', { name: company.name }).first().click()
  await page.getByRole('button', { name: '查找采购负责人' }).click()
  await page.getByRole('button', { name: '确认查询' }).click()
  await expect(page.getByText('rin@north.example.org')).toBeVisible()
  const accept = page.getByRole('button', { name: '企业与联系人加入 CRM' })
  await expect(accept).toHaveCount(0)
  await page.getByRole('button', { name: '验证邮箱' }).click()
  await page.getByRole('button', { name: '确认查询' }).click()
  await accept.click()
  await expect(page.getByText(/ACC-001/)).toBeVisible()
  expect(operations).toHaveLength(2)
  expect(operations[1]).toMatchObject({ candidateId: 'contact', confirmSpend: true })
  expect(saved).toEqual({ domain: company.name, candidateId: 'contact' })
})

test('开发信先保存草稿，核对许可后逐封确认入队，不从前端传入收件地址', async ({ page }) => {
  await mockAuthState(page, [
    'growth:prospect:query', 'growth:prospect:hunter', 'growth:prospect:letter',
    'crm:account:query', 'crm:account:update', 'mail:message:query', 'mail:message:send',
  ])
  const company = { id: 'p', name: 'North Supply', market: 'USA', status: 'kept', note: '', lastSeen: Date.now(), crmJoinedAt: Date.now() }
  const facts = [{ role: 'buyer', summary: 'Industrial filters', product: 'Filter samples' }]
  const sends: unknown[] = []
  let saved = ''
  await page.route('**/api/growth/prospects**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname.split('/prospects')[1]
    let data: unknown
    const draft = { revision: 1, subject: 'Filters', body: 'Hello Rin', language: 'en', offer: 'Filter samples', source: 'model', facts }
    if (path === '/options') {
      data = { sites: [{ id: 's', name: '测试站' }], products: [], tavily: {}, importyeti: {} }
    } else if (path === '/p') data = { company, evidence: [] }
    else if (path === '/p/people') {
      data = { enabled: true, daily: 5, domain: 'north.example.org', latest: null, people: [
        { id: 'c', name: 'Rin', title: 'Buyer', email: 'rin@north.example.org', joined: true, eligible: true, status: 'valid' },
      ] }
    } else if (path === '/p/outreach/c/generate') data = draft
    else if (path === '/p/outreach/c/send') {
      sends.push(req.postDataJSON())
      data = { threadId: 'thread', status: 1, followDays: 3 }
    } else if (path === '/p/outreach/c' && req.method() === 'PUT') {
      saved = req.postDataJSON().body
      data = { ...draft, body: saved, revision: 2 }
    } else if (path === '/p/outreach/c') {
      data = { company: company.name, role: 'Buyer', recipient: 'rin@north.example.org', canSend: true,
        facts, model: 'Demo', senders: [{ id: 'brand', displayName: 'Demo', fromEmail: 'sales@example.org' }] }
    } else data = { list: [company], total: 1, counts: { kept: 1 } }
    await route.fulfill({ json: { code: 0, data } })
  })
  await page.goto('/growth/prospect')
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('North Supply').click()
  await button('写开发信').click()
  await expect(page.getByText('Industrial filters')).toBeVisible()
  await button('生成开发信').click()
  await page.getByLabel('邮件正文').fill('Hello Rin, could we share a sample?')
  await button('保存草稿').click()
  await expect(page.getByText('已保存草稿', { exact: true })).toBeVisible()
  expect(saved).toContain('sample')
  await expect(button('审核并发送')).toBeDisabled()
  await page.getByLabel('联系依据').fill('展会现场同意接收资料')
  await page.getByText('已核对收件人、事实、签名及联系许可').click()
  await button('审核并发送').click()
  await button('返回修改').click()
  expect(sends).toHaveLength(0)
  await button('审核并发送').click()
  await button('确认加入发信队列').click()
  await expect(page.getByText('排队中', { exact: true })).toBeVisible()
  expect(sends).toEqual([{ revision: 2, subject: 'Filters', body: saved, confirmed: true, basis: '展会现场同意接收资料', senderIdentityId: 'brand', followDays: 3 }])
})

test('智能跟单按来信提取需求、审核前禁止发送，并按供应商点数估算成本', async ({ page }) => {
  await mockAuthState(page, [
    'growth:prospect:query', 'growth:prospect:follow', 'growth:prospect:metrics',
    'growth:prospect:hunter', 'growth:prospect:letter', 'crm:account:query',
    'crm:account:update', 'mail:message:query', 'mail:message:send',
  ])
  const letter = {
    id: 'l', company: 'Demo', subject: 'Filters', recipient: 'rin@example.org', from: 'sales@example.org',
    accountId: 'a', anchorId: 'r', revision: 0, draft: null, reason: '', secondStatus: null,
    analysis: { intent: 'rfq', source: 'local', needs: { quantity: '500 pcs' }, advice: '先确认规格' },
    text: 'Quote 500 pcs',
  }
  await page.route('**/api/growth/prospects**', async (route) => {
    const path = new URL(route.request().url()).pathname.split('/prospects')[1]
    const responses: Record<string, unknown> = {
      '/options': { sites: [{ id: 's', name: '演示站' }], products: [], tavily: {}, importyeti: {} },
      '': { total: 0, list: [], counts: {} },
      '/follow': { list: [{ ...letter, intent: 'rfq', sentAt: Date.now(), receivedAt: Date.now() }], total: 1 },
      '/follow/l': letter,
      '/follow/l/generate': {
        ...letter, draft: { subject: 'Re: Filters', body: 'What size?', source: 'template' }, revision: 1,
      },
      '/follow/metrics': {
        discovered: 4, joined: 2, sent: 2, replied: 1, rfq: 1, won: 0, seconds: 0, afterSecond: 0,
        usage: [{ source: 'hunter', credits: 1.5, unsettled: 0 }],
      },
    }
    await route.fulfill({ json: { code: 0, data: responses[path] } })
  })
  await page.goto('/growth/prospect')
  await page.getByRole('tab', { name: '智能跟单' }).click()
  await page.getByRole('button', { name: 'Demo' }).first().click()
  await expect(page.getByText('500 pcs', { exact: true })).toBeVisible()
  await expect(page.getByText('先确认规格')).toBeVisible()
  await page.getByRole('button', { name: '生成二次开发信' }).click()
  await expect(page.getByLabel('二次信正文')).toHaveValue('What size?')
  await expect(page.getByRole('button', { name: '审核二次信' })).toBeDisabled()
  await page.getByRole('button', { name: '关闭', exact: true }).first().click()
  await page.getByRole('tab', { name: '转化与成本' }).click()
  const price = page.getByLabel('Hunter 每点单价')
  await price.fill('2')
  await price.blur()
  await expect(page.getByText('¥3.00').first()).toBeVisible()
})

test('智能报价按 SKU 核算毛利，缺少成本时拦截，修改邮件后重新确认', async ({ page }) => {
  await mockAuthState(page, [
    'growth:prospect:query', 'growth:prospect:follow', 'growth:prospect:quote',
    'crm:account:query', 'crm:inquiry:query', 'crm:opportunity:query',
    'order:quote:query', 'order:quote:create', 'order:quote:update', 'order:quote:send',
    'order:cost:query', 'mail:message:query', 'mail:message:send', 'pim:sku:query', 'pim:product:query',
  ])
  const detail = {
    id: 'l', replyId: 'r', company: 'North Supply', contact: 'Rin', recipient: 'rin@example.org',
    from: 'sales@example.org', text: 'Quote 500 pcs CIF Hamburg', needs: { quantity: '500 pcs', terms: 'CIF', destination: 'Hamburg' },
    count: { quantity: 500, unit: 'pcs' }, inquiry: { id: 'i', no: 'INQ-01' }, canPrice: true, threshold: 0.15,
    candidates: [{ versionId: 'v', title: 'Air filter', code: 'AF-100', moq: 100, unit: 'pcs', ref: '12.5', currency: 'USD', specs: {}, score: 50 }],
  }
  const quote = { id: 'q', no: 'QT-01', version: 1, status: 0, currency: 'USD', amount: 6250, revision: 1, validUntil: Date.now() + 86400000 }
  const sent: unknown[] = []
  await page.route('**/api/order/quotes/q', route => route.fulfill({ json: { code: 0, data: quote } }))
  await page.route('**/api/growth/prospects**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname.split('/prospects')[1]
    let data: unknown = { total: 0, list: [], counts: {} }
    if (path === '/options') data = { sites: [{ id: 's', name: '演示站' }], products: [], tavily: {}, importyeti: {} }
    if (path === '/pricing') data = {
      total: 1, inquiries: 1, drafts: 0, sent: 0, won: 0, orders: true, converted: 0,
      list: [{ ...detail, inquiryNo: 'INQ-01', intent: 'rfq', receivedAt: new Date().toISOString() }],
    }
    if (path === '/pricing/l') data = detail
    if (path === '/pricing/l/draft') {
      const input = req.postDataJSON()
      expect(input.lines).toEqual([{ versionId: 'v', price: 12.5, quantity: 500, cost: 8 }])
      expect(input).not.toHaveProperty('margin')
      data = { ...detail, quote, snapshot: { input, totals: { cost: 4000, profit: 2250, margin: 0.36 } } }
    }
    if (path === '/pricing/l/mail') data = { quoteId: 'q', replyId: 'r', revision: 2, subject: 'QT-01', body: 'Hello Rin', pdfSha256: 'a'.repeat(64) }
    if (path === '/pricing/l/send') sent.push(req.postDataJSON())
    await route.fulfill({ json: { code: 0, data } })
  })
  await page.goto('/growth/prospect')
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await page.getByRole('tab', { name: '智能报价' }).click()
  await button('North Supply').click()
  await page.getByRole('button', { name: /AF-100/ }).click()
  await page.getByLabel('付款条件').fill('T/T')
  await page.getByLabel('交期天数').fill('15')
  await page.getByLabel('交期天数').blur()
  await expect(button('生成报价单')).toBeDisabled()
  await page.getByLabel('采购单价').fill('8')
  await page.getByLabel('采购单价').blur()
  await expect(page.getByText('36.00%', { exact: true })).toBeVisible()
  await button('生成报价单').click()
  await button('生成 PDF 和报价邮件').click()
  const check = page.getByText('已核对买家、价格、条款、PDF 附件与本次联系许可')
  await check.click()
  await page.getByLabel('报价邮件正文').fill('Hello Rin, please review.')
  await expect(button('审核发送报价')).toBeDisabled()
  await check.click()
  await button('审核发送报价').click()
  expect(sent).toHaveLength(0)
  await button('确认入队').click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toMatchObject({ replyId: 'r', quoteId: 'q', confirmed: true, revision: 2 })
  expect(sent[0]).not.toHaveProperty('recipient')
  expect(sent[0]).not.toHaveProperty('lines')
})
