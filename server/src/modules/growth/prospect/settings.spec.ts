import { describe, expect, it } from '@jest/globals'
import { ConfigService } from '@nestjs/config'

import { HunterClient } from './hunter.client'
import { ProspectSources } from './prospect-sources'
import type { ProspectSetting, SettingName } from './setting.entity'
import { ProspectSettings } from './settings.service'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'

function fixture() {
  const rows = new Map<SettingName, ProspectSetting>()
  const repo = {
    findOne: ({ where }: { where: { name: SettingName } }) => rows.get(where.name),
    existsBy: () => false,
    update: ({ name, revision }: ProspectSetting, values: ProspectSetting) => {
      if (rows.get(name)?.revision !== revision) return { affected: 0 }
      rows.set(name, { ...values, name })
      return { affected: 1 }
    },
    createQueryBuilder() {
      let row: ProspectSetting
      const builder = {
        insert() { return builder },
        values(data: ProspectSetting) {
          row = data
          return builder
        },
        orIgnore() { return builder },
        returning() { return builder },
        execute() {
          if (rows.has(row.name)) return { raw: [] }
          rows.set(row.name, row)
          return { raw: [{ name: row.name }] }
        },
      }
      return builder
    },
  }
  const config = new ConfigService({
    prospect: { hunterKey: 'env-hunter-secret', hunterLimit: 5, importyetiLimit: 0, tavilyLimit: 10, replyAi: true },
  })
  const create = () => new ProspectSettings({ getRepository: () => repo } as never, config, new CredentialsCryptoService(config))
  return { rows, api: create(), worker: create() }
}

describe('全站获客配置', () => {
  it('跨进程下一次读取即生效，密钥不回显，显式停用不回退到环境变量', async () => {
    const { api, worker, rows } = fixture()
    const hunter = new HunterClient(worker)
    expect(await worker.token('hunter')).toBe('env-hunter-secret')
    await api.update('hunter', { mode: 'custom', apiKey: 'first-secret', revision: 0 }, 'user')
    expect(await worker.token('hunter')).toBe('first-secret')
    expect(rows.get('hunter')?.encryptedKey).toMatch(/^v1:/)
    expect(JSON.stringify(await api.status())).not.toMatch(/secret|v1:|encryptedKey/)
    await expect(api.update('hunter', { mode: 'off', revision: 0 }, 'user')).rejects.toThrow('刷新')
    await api.update('hunter', { mode: 'custom', apiKey: 'second-secret', revision: 1 }, 'user')
    expect(await worker.token('hunter')).toBe('second-secret')
    await expect(api.update('hunter', { mode: 'off', revision: 1 }, 'user')).rejects.toThrow('刷新')
    await api.update('hunter', { mode: 'off', revision: 2 }, 'user')
    expect(await hunter.enabled()).toBe(false)
    expect(rows.get('hunter')?.encryptedKey).toBeNull()
    await api.update('hunter', { mode: 'inherit', revision: 3 }, 'user')
    expect(await worker.token('hunter')).toBe('env-hunter-secret')
  })

  it('额度为零或密文损坏时拒绝外部请求，来源接口不返回凭据', async () => {
    const { api, worker, rows } = fixture()
    const sources = new ProspectSources(worker)
    for (const name of ['hunter', 'tavily', 'importyeti'] as const)
      await api.update(name, { mode: 'custom', apiKey: 'valid-secret', revision: 0 }, 'user')
    expect(await sources.options('tavily')).toEqual({ enabled: true, daily: 10 })
    expect(await sources.options('importyeti')).toEqual({ enabled: false, daily: 0 })
    rows.get('hunter')!.encryptedKey = 'broken'
    expect(await worker.token('hunter')).toBe('')
  })

  it('校验操作类型并区分继承、强制关闭和开启 AI 分析', async () => {
    const { api, worker } = fixture()
    await expect(api.update('hunter', { mode: 'custom', apiKey: 'test-api-key', revision: 0 }, 'u')).rejects.toThrow()
    await expect(api.update('tavily', { mode: 'on', revision: 0 }, 'u')).rejects.toThrow()
    await expect(api.update('replyAi', { mode: 'custom', revision: 0 }, 'u')).rejects.toThrow()
    await expect(api.update('replyAi', { mode: 'off', apiKey: 'secret', revision: 0 }, 'u')).rejects.toThrow()
    expect(await worker.replyEnabled()).toBe(true)
    await api.update('replyAi', { mode: 'off', revision: 0 }, 'user')
    expect(await worker.replyEnabled()).toBe(false)
    await api.update('replyAi', { mode: 'on', revision: 1 }, 'user')
    expect(await worker.replyEnabled()).toBe(true)
    expect((await api.status()).replyAi).toMatchObject({ enabled: true, modelReady: false })
  })
})
