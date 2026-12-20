/*
 * 作者: Void
 * 创建: 2026-12-19
 *
 * 描述: 获客服务的只写密钥与状态接口
 */
import { http } from '@/api/http'

export type Provider = 'hunter' | 'tavily' | 'importyeti'
type Mode = 'custom' | 'inherit' | 'on' | 'off'
interface Status {
  revision: number
  enabled: boolean
  environment: boolean
  mode: Mode
}
export interface ServiceStatus extends Status {
  name: Provider
  daily: number
  configured: boolean
}
export interface Settings {
  services: ServiceStatus[]
  replyAi: Status & { modelReady: boolean }
}
export type Change = { revision: number } & (
  | { mode: 'custom'; apiKey: string }
  | { mode: Exclude<Mode, 'custom'> }
)

const base = '/growth/prospect-settings'

export const settings = {
  read: async () => (await http.get<Settings>(base)).data,
  update: async (name: Provider | 'replyAi', change: Change) =>
    (await http.put<Settings>(base + '/' + name, change)).data,
}
