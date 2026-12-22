import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  BOARD_SOURCE_COLORS,
  categoryLabel,
  formatBoardCount,
  formatBoardMoney,
  formatBoardTime,
  getBoardDrillApi,
  getBoardOverviewApi,
  getBoardSyncLogsApi,
  getBoardSyncStatusApi,
  triggerBoardSyncApi,
  boardSourceSlot,
} from '@/api/growth/board'
import { http } from '@/api/http'

import { buildCpvTree, divisions, findCpv, searchDivisions } from './board-cpv'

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

describe('获客看板接口契约与静态词典', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('五个查询端点与手动触发接口路径方法正确且 params 透传', async () => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    const calls = mockOkAdapter({ list: [], total: 0 })

    await getBoardOverviewApi({ months: 6, sources: 'ocp-gb-fts,ocp-gb-cf' })
    await getBoardDrillApi({ keyword: '医疗设备', pageSize: 20, cursor: 'abc' })
    await getBoardSyncStatusApi()
    await getBoardSyncLogsApi({ pageNo: 1, pageSize: 10, sourceCode: 'ocp-gb-fts' })
    await triggerBoardSyncApi({ sourceCode: 'ocp-de-bmi' })

    expect(calls.map(c => `${c.method?.toUpperCase()} ${c.url}`)).toEqual([
      'GET /growth/board/overview',
      'GET /growth/board/drill',
      'GET /growth/board/sync-status',
      'GET /growth/board/sync-logs',
      'POST /growth/board/sync',
    ])
    expect(calls[0].params).toEqual({ months: 6, sources: 'ocp-gb-fts,ocp-gb-cf' })
    expect(calls[1].params).toEqual({ keyword: '医疗设备', pageSize: 20, cursor: 'abc' })
    expect(calls[3].params).toEqual({ pageNo: 1, pageSize: 10, sourceCode: 'ocp-gb-fts' })
    expect(JSON.parse(calls[4].data)).toEqual({ sourceCode: 'ocp-de-bmi' })
  })

  it('品类标签词典命中中文、未命中回退原码', () => {
    expect(categoryLabel('CPV', '33')).toBe('医疗设备与精密仪器')
    expect(categoryLabel('NAICS', '54')).toBe('专业科技服务')
    expect(categoryLabel('CPV', '99')).toBe('CPV 99')
    expect(categoryLabel('NONE', 'RAW')).toBe('NONE RAW')
  })

  it('来源槽位映射固定取号（键对齐后端实测 dataset code），未登记来源稳定回落品牌槽位', () => {
    expect(BOARD_SOURCE_COLORS['ocp-gb-fts']).toBe(1)
    expect(BOARD_SOURCE_COLORS['ocp-de-bmi']).toBe(3)
    expect(boardSourceSlot('ocp-gb-cf')).toBe(2)
    expect(boardSourceSlot('未知来源')).toBe(1)
  })

  it('金额币种常显紧凑格式化、缺失显 —，条数万位转中文紧凑', () => {
    expect(formatBoardMoney('EUR', 12300000)).toBe('EUR 12.3M')
    expect(formatBoardMoney('GBP', 1200000)).toBe('GBP 1.2M')
    expect(formatBoardMoney(null, 250)).toBe('250')
    expect(formatBoardMoney('GBP', null)).toBe('—')
    expect(formatBoardMoney('EUR', 2300000000)).toBe('EUR 2.3B')
    expect(formatBoardCount(18000)).toBe('1.8 万')
    expect(formatBoardCount(44196)).toBe('4.4 万')
    expect(formatBoardCount(8)).toBe('8')
    expect(formatBoardCount(null)).toBe('—')
  })

  it('明细时间列 epoch 毫秒转 MM-DD HH:mm，空值显 —', () => {
    // 固定时间戳：2026-12-20 10:30（本地时区）
    const ts = new Date(2026, 11, 20, 10, 30).getTime()
    expect(formatBoardTime(ts)).toBe('12-20 10:30')
    expect(formatBoardTime(null)).toBe('—')
  })
})

describe('看板品类检索', () => {
  it('中英文、全角代码与细分码都能定位大类，保留前导零', () => {
    expect(new Set(divisions.map(d => d.code)).size).toBe(45)
    for (const q of ['消防装备', 'Fire-fighting', 'ＣＰＶ ３５', '35110000-8']) {
      expect(searchDivisions(q).map(d => d.code)).toContain('35')
    }
    expect(searchDivisions('03').map(d => d.code)).toEqual(['03'])
    expect(searchDivisions('不存在的类目')).toEqual([])
  })
})

it('父级汇总不吞掉本级，合并同国来源，支持中文、英文和校验码查询', () => {
  const tree = buildCpvTree([
    { code: '35111300', parent: null, zh: '灭火器', en: 'Fire extinguishers' },
    { code: '35111320', parent: '35111300', zh: '便携式灭火器', en: 'Portable fire-extinguishers' },
  ], [
    { code: '35111300', source: 'a', n: 20, latest: '2026-09-01' },
    { code: '35111320', source: 'b', n: 12, latest: '2026-10-01' },
  ], { a: { countryLabel: 'GB' }, b: { countryLabel: 'GB' } })
  expect(tree.roots[0]).toMatchObject({ direct: 20, total: 32, latest: '2026-10-01' })
  expect(tree.roots[0].countries.size).toBe(1)
  for (const q of ['便携式灭火器', 'Portable fire extinguishers', '35111320-4']) {
    expect(findCpv(tree, q)[0].code).toBe('35111320')
  }
})
