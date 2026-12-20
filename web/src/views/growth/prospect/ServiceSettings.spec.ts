import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElMessageBox } from 'element-plus'
import { afterEach, expect, it, vi } from 'vitest'

import { settings, type Settings } from '@/api/growth/settings'

import ServiceSettings from './ServiceSettings.vue'

vi.mock('@/api/growth/settings', () => ({ settings: { read: vi.fn(), update: vi.fn() } }))

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

function status(revision: number): Settings {
  const base = { mode: 'inherit', revision, enabled: false, environment: false } as const
  return {
    services: [{ ...base, name: 'hunter', daily: 5, configured: false }],
    replyAi: { ...base, modelReady: true },
  }
}

async function open(secure: boolean) {
  vi.stubGlobal('isSecureContext', secure)
  vi.mocked(settings.read).mockResolvedValueOnce(status(1))
  const wrapper = mount(ServiceSettings, {
    global: { plugins: [ElementPlus], stubs: { ElDrawer: { template: '<div><slot /></div>' } } },
  })
  await flushPromises()
  return wrapper
}

it('非安全连接禁止录入密钥', async () => {
  const wrapper = await open(false)
  expect(wrapper.text()).toContain('当前连接未加密')
  const button = wrapper.get('section button')
  expect(button.attributes('disabled')).toBeDefined()
  await button.trigger('click')
  expect(wrapper.find('input[type=password]').exists()).toBe(false)
})

it('保存冲突后清空密钥并重新读取版本，不能自动重试旧密钥', async () => {
  const wrapper = await open(true)
  vi.mocked(settings.update).mockRejectedValueOnce(new Error('409'))
  vi.mocked(settings.read).mockResolvedValueOnce(status(2))
  await wrapper.get('section button').trigger('click')
  await wrapper.get('input[type=password]').setValue('dummy-key-1')
  await wrapper.get('.edit button').trigger('click')
  await flushPromises()
  expect(settings.update).toHaveBeenCalledExactlyOnceWith('hunter', { mode: 'custom', revision: 1, apiKey: 'dummy-key-1' })
  expect(settings.read).toHaveBeenCalledTimes(2)
  await wrapper.get('section button').trigger('click')
  expect(wrapper.get<HTMLInputElement>('input[type=password]').element.value).toBe('')
  expect(wrapper.get('.edit button').attributes('disabled')).toBeDefined()
})

it('取消全站 AI 回复分析授权后不提交变更', async () => {
  const wrapper = await open(true)
  const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValueOnce('cancel')
  await wrapper.get('.el-switch').trigger('click')
  await flushPromises()
  expect(confirm).toHaveBeenCalledOnce()
  expect(settings.update).not.toHaveBeenCalled()
})
