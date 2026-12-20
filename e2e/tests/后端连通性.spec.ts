// 全链路用例：浏览器页面 → Vite 代理 → 后端 API →（数据库）。
// 依赖后端与 PostgreSQL 就绪；探测失败时整组自动跳过而非报错，避免无数据库环境下 CI 红
import { expect, test } from '@playwright/test'

import { loginViaApi } from './support/auth'

test.beforeEach(async ({ page, request }) => {
  const health = await request.get(`/api/health`).catch(() => null)
  test.skip(!health?.ok(), '后端服务未启动或数据库未就绪（需先配置 server/.env 并启动 pnpm dev:server）')
  await loginViaApi(page, request)
})

test.describe('后端连通性', () => {
  // 原首页「检查 /api/health」按钮随开发示例（demo）模块下线移除，改为直接验收健康检查端点
  test('后端健康检查可达且返回统一包装结构', async ({ request }) => {
    const res = await request.get(`/api/health`)
    expect(res.ok()).toBeTruthy()
    const body = await res.json() as { code: number, data?: { status?: string, timestamp?: number } }
    expect(body.code).toBe(0)
    expect(body.data?.status).toBe('ok')
    expect(typeof body.data?.timestamp).toBe('number')
  })
})
