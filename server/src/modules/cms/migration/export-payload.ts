/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 旧站 Payload PostgreSQL 只读导出工具（生成标准化 migration-bundle.json 与媒体 SHA-256 清单，不做任何写操作）
 *
 * 用法：
 *   LEGACY_DATABASE_URL=postgres://... LEGACY_MEDIA_DIR=/path/to/media \
 *   npx ts-node -r tsconfig-paths/register src/modules/cms/migration/export-payload.ts --out ./migration-bundle.json [--site poenyhome]
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DataSource } from 'typeorm'

import type { LegacyMigrationBundle } from './bundle-schema'

interface ExportArgs {
  outPath: string
  siteSlug?: string
  instance: string
}

interface RawSiteRow {
  id: number
  slug: string
  name: string
  host: string
  enabled: boolean
  business_email: string | null
  auto_receipt: boolean
  whatsapp: string | null
  whatsapp_region: string | null
}

interface RawMediaRow {
  id: number
  site_id: number | null
  filename: string | null
  mime_type: string | null
  filesize: number | null
  is_public: boolean
  language: string | null
  version: string | null
}

interface RawInquiryRow {
  id: number
  site_id: number
  reference: string
  locale: string | null
  name: string
  email: string
  company: string | null
  country: string | null
  phone: string | null
  message: string | null
  customization_type: 'oem' | 'odm' | 'undecided' | null
  estimated_quantity: number | null
  items: unknown
  source_url: string | null
  consent_at: string | Date | null
  processing_status: string | null
  created_at: string | Date
}

function parseArgs(argv: string[]): ExportArgs {
  let outPath = './migration-bundle.json'
  let siteSlug: string | undefined
  let instance = 'sentra-payload-prod'

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out' && argv[i + 1])
      outPath = argv[++i]
    else if (argv[i] === '--site' && argv[i + 1])
      siteSlug = argv[++i]
    else if (argv[i] === '--instance' && argv[i + 1])
      instance = argv[++i]
  }

  return { outPath, siteSlug, instance }
}

function hashFile(filePath: string): { sha256: string, size: number } {
  if (!existsSync(filePath))
    return { sha256: '', size: 0 }
  const buf = readFileSync(filePath)
  return {
    sha256: createHash('sha256').update(buf).digest('hex'),
    size: statSync(filePath).size,
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const dbUrl = process.env.LEGACY_DATABASE_URL
  const mediaDir = process.env.LEGACY_MEDIA_DIR ?? ''
  if (!dbUrl)
    throw new Error('缺少环境变量 LEGACY_DATABASE_URL（只读连接旧站 PostgreSQL）')

  const ds = new DataSource({ type: 'postgres', url: dbUrl })
  await ds.initialize()

  try {
    const runner = ds.createQueryRunner()
    await runner.connect()
    await runner.query('BEGIN TRANSACTION READ ONLY')

    try {
      const siteRows = (
        args.siteSlug
          ? await runner.query('SELECT * FROM sites WHERE slug = $1 ORDER BY id', [args.siteSlug])
          : await runner.query('SELECT * FROM sites ORDER BY id')
      ) as RawSiteRow[]

      const siteIds = siteRows.map(r => Number(r.id))
      const sites = siteRows.map(r => ({
        legacyId: String(r.id),
        slug: r.slug,
        name: r.name,
        host: r.host,
        enabled: Boolean(r.enabled),
        publicLocales: ['en', 'zh-CN'],
        businessEmail: r.business_email,
        autoReceipt: Boolean(r.auto_receipt),
        whatsapp: r.whatsapp,
        whatsappRegion: r.whatsapp_region,
        trustedDomains: [],
      }))

      const mediaRows = (
        siteIds.length > 0
          ? await runner.query(
              'SELECT * FROM media WHERE site_id IS NULL OR site_id = ANY($1::int[]) ORDER BY id',
              [siteIds],
            )
          : []
      ) as RawMediaRow[]

      const media = mediaRows.map((r) => {
        const filename = r.filename ?? ''
        const hashed = mediaDir && filename
          ? hashFile(path.join(mediaDir, filename))
          : { sha256: '', size: Number(r.filesize ?? 0) }
        return {
          legacyId: String(r.id),
          siteLegacyId: r.site_id !== null ? String(r.site_id) : null,
          filename,
          legacyPublicPath: `/api/media/file/${filename}`,
          mimeType: r.mime_type ?? 'application/octet-stream',
          fileSize: hashed.size,
          sha256: hashed.sha256,
          altI18n: {},
          isPublic: Boolean(r.is_public),
          locale: r.language,
          version: r.version,
        }
      })

      const inquiryRows = (
        siteIds.length > 0
          ? await runner.query(
              'SELECT * FROM inquiries WHERE site_id = ANY($1::int[]) ORDER BY id',
              [siteIds],
            )
          : []
      ) as RawInquiryRow[]

      const inquiries = inquiryRows.map(r => ({
        legacyId: String(r.id),
        siteLegacyId: String(r.site_id),
        reference: r.reference,
        locale: r.locale ?? 'en',
        name: r.name,
        email: r.email,
        company: r.company,
        country: r.country,
        phone: r.phone,
        message: r.message ?? '',
        customizationType: r.customization_type ?? null,
        estimatedQuantity: r.estimated_quantity != null ? Number(r.estimated_quantity) : null,
        items: Array.isArray(r.items) ? (r.items as LegacyMigrationBundle['inquiries'][number]['items']) : [],
        sourceUrl: r.source_url,
        consentAt: r.consent_at ? new Date(r.consent_at).toISOString() : null,
        processingStatus: r.processing_status === 'processed' ? 'processed' as const : 'pending' as const,
        createdAt: new Date(r.created_at).toISOString(),
      }))

      await runner.query('COMMIT')

      const bundle: LegacyMigrationBundle = {
        schemaVersion: '2.0',
        exportedAt: new Date().toISOString(),
        legacyInstance: args.instance,
        sites,
        categories: [],
        products: [],
        skus: [],
        siteProducts: [],
        media,
        externalLinks: [],
        inquiries,
      }

      writeFileSync(args.outPath, JSON.stringify(bundle, null, 2), 'utf8')
      process.stdout.write(
        `导出完成：${args.outPath}（sites=${sites.length}, media=${media.length}, inquiries=${inquiries.length}）\n`,
      )
    }
    finally {
      await runner.release()
    }
  }
  finally {
    await ds.destroy()
  }
}

void main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
