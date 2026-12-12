import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { http } from '@/api/http'
import {
  getInappNotificationsApi,
  getNotificationEventMeta,
  markAllInappReadApi,
  markInappReadApi,
  normalizeInappDeepLink,
} from '@/api/notification/inapp'
import {
  DELIVERY_LOG_STATUS,
  WECOM_HEALTH_STATUS,
  getDeliveryLogStatusMeta,
  getDeliveryLogsApi,
  getWecomConfigApi,
  getWecomHealthMeta,
  isValidAdminBaseUrl,
  saveWecomConfigApi,
  saveWecomUserMapApi,
  testWecomSendApi,
} from '@/api/notification/wecom'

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

describe('Notification 站内待办与企微通知规则与接口契约', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('站内通知深链防开放重定向、企微后台基地址校验与状态元数据正确', () => {
    expect(normalizeInappDeepLink('/crm/inquiry?inquiryId=1')).toBe('/crm/inquiry?inquiryId=1')
    expect(normalizeInappDeepLink('https://evil.example.com/phish')).toBe('/home')
    expect(normalizeInappDeepLink('//evil.example.com')).toBe('/home')
    expect(normalizeInappDeepLink('')).toBe('/home')

    expect(isValidAdminBaseUrl('https://admin.apexcnc.com')).toBe(true)
    expect(isValidAdminBaseUrl('javascript:alert(1)')).toBe(false)
    expect(isValidAdminBaseUrl('not-a-url')).toBe(false)

    expect(getNotificationEventMeta('SLA_REPLY_OVERDUE').tagType).toBe('danger')
    expect(getWecomHealthMeta(WECOM_HEALTH_STATUS.HEALTHY).label).toBe('推送正常')
    expect(getDeliveryLogStatusMeta(DELIVERY_LOG_STATUS.SKIPPED).label).toBe('失效跳过')
  })

  it('站内通知列表/已读、企微配置/UserID映射/测试发送与诊断日志接口路径正确', async () => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    const calls = mockOkAdapter({ list: [], total: 0, unreadCount: 0 })

    await getInappNotificationsApi({ pageNo: 1, pageSize: 20, isRead: false })
    await markInappReadApi('msg-1')
    await markAllInappReadApi()
    await getWecomConfigApi()
    await saveWecomConfigApi({
      name: 'TradeFlow 提醒',
      corpId: 'ww123456',
      agentId: '1000002',
      secret: 'secret-val',
      adminBaseUrl: 'https://admin.apexcnc.com',
      isEnabled: true,
    })
    await saveWecomUserMapApi('user-1', { wecomUserId: 'zhangsan' })
    await testWecomSendApi({ userId: 'user-1', message: '测试卡片' })
    await getDeliveryLogsApi({ pageNo: 1, pageSize: 20, status: DELIVERY_LOG_STATUS.FAILED })

    expect(calls.map(c => `${c.method?.toUpperCase()} ${c.url}`)).toEqual([
      'GET /notification/inapp',
      'PUT /notification/inapp/msg-1/read',
      'PUT /notification/inapp/read-all',
      'GET /notification/wecom/config',
      'PUT /notification/wecom/config',
      'PUT /notification/wecom/user-maps/user-1',
      'POST /notification/wecom/test-send',
      'GET /notification/delivery-logs',
    ])
  })
})
