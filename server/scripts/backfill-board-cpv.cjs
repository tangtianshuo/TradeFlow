// Run from server after build + migration. Only replace category stats when the entire source reconciles.
require('reflect-metadata')
const { NestFactory } = require('@nestjs/core')
const { DataSource } = require('typeorm')
const { WorkerAppModule } = require('../dist/worker/worker.module')
const { DatahubClientService } = require('../dist/modules/datahub-client/datahub-client.service')
const { BoardFetchService } = require('../dist/modules/growth/board/board-fetch.service')
const { resolveSyncWindow } = require('../dist/modules/growth/board/board-sync.service')
const { BOARD_SOURCES, BOARD_SOURCE_DEFAULT_CURRENCY } = require('../dist/modules/growth/board/board.constants')
const { createProcessAggregator, accumulateProcessRows } = require('../dist/modules/growth/board/board-aggregator')
const { replaceCategories } = require('../dist/modules/growth/board/board-cpv')

async function backfill() {
  const app = await NestFactory.createApplicationContext(WorkerAppModule, { logger: ['error'], abortOnError: false })
  try {
    const db = app.get(DataSource)
    const service = app.get(BoardFetchService)
    const client = app.get(DatahubClientService)
    const result = await Promise.allSettled(BOARD_SOURCES.filter(s => s.enabled).map(async s => {
      const key = s.sourceCode
      const sql = `SELECT stat_month, process_count, snapshot_window_start::text AS start, snapshot_window_end::text AS finish,
        snapshot_computed_at::text AS stamp FROM growth_board_stat WHERE source_code=$1 AND dim_type='month'
        AND currency='' AND deleted_at IS NULL ORDER BY stat_month`
      const rows = await db.query(sql, [key])
      if (!rows.length) return
      const source = await client.resolveSourceId(key)
      const agg = createProcessAggregator(key, s.countryLabel, s.countryName)
      const { slices } = resolveSyncWindow(rows[0].start, rows[0].finish)
      const runs = await service.fetchWindowSlices(slices, async slice => {
        const run = await service.fetchProcessSlice(source, slice.monthStart, slice.monthEnd, page => {
          accumulateProcessRows(agg, page, { fallbackCurrency: BOARD_SOURCE_DEFAULT_CURRENCY[s.countryLabel] })
        })
        console.log(key, slice.monthStart, run.outcome, run.pages)
        return run
      })
      if (runs.some(r => r.outcome !== 'complete') || agg.month.size !== rows.length
        || rows.some(r => agg.month.get(r.stat_month)?.processCount !== r.process_count)) throw Error(key + ' snapshot mismatch')
      await db.transaction(async manager => {
        const current = await manager.query(sql + ' FOR UPDATE', [key])
        if (JSON.stringify(current) !== JSON.stringify(rows)) throw Error(key + ' changed during backfill')
        await replaceCategories(manager, key, agg.cpv)
      })
      console.log(key, 'saved', agg.cpv.size, 'codes', agg.meta.fetchedRows, 'processes')
    }))
    for (const run of result) if (run.status === 'rejected') throw run.reason
  } finally { await app.close() }
}
backfill().catch(error => { console.error(error.message); process.exitCode = 1 })
