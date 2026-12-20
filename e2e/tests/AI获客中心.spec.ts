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
