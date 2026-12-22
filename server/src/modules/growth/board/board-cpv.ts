import type { EntityManager } from 'typeorm'

import type { DimCell } from './board-aggregator'

export function normalizeCpv(raw: string | null): string | null {
  const code = raw?.trim()
  return code && /^(?:\d{2,7}|\d{8}(?:-\d)?)$/.test(code) ? code.slice(0, 8).padEnd(8, '0') : null
}

export type CodeCells = Map<string, Map<string, DimCell & { latest?: string }>>

export async function replaceCategories(manager: EntityManager, source: string, cells: CodeCells) {
  const stats = []
  for (const [code, months] of cells) {
    for (const [month, cell] of months) {
      stats.push({
        code, month, latest: cell.latest, n: cell.processCount, qualifying: cell.qualifyingCount,
        missing: cell.amountMissing,
        amounts: Object.fromEntries([...cell.amounts].map(([currency, bucket]) => [currency, bucket.cents])),
      })
    }
  }
  await manager.query('DELETE FROM growth_board_category_stat WHERE source_code=$1', [source])
  await manager.query(`INSERT INTO growth_board_category_stat
    SELECT $1, month, code, n, qualifying, missing, amounts, latest
    FROM jsonb_to_recordset($2::jsonb) AS t(month text, code text, n int, qualifying int,
      missing int, amounts jsonb, latest date)`, [source, JSON.stringify(stats)])
}

/** 八位目录码末尾的占位零不参与层级比较；保留大类的两位（例如 30000000）。 */
export function cpvPatterns(input: string, exact: boolean): string[] {
  const keys = [...new Set(input.split(','))]
  if (exact) return keys
  return keys.map(code => code.slice(0, 2) + code.slice(2).replace(/0+$/, ''))
    .filter((key, _, all) => !all.some(other => other.length < key.length && key.startsWith(other)))
    .map(key => key + '%')
}

export interface CpvStat {
  code: string
  source: string
  n: number
  latest: string
}
