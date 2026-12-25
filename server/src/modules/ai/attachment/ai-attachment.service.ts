/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: AI 多模态附件解析与短期缓存服务：支持 Excel/CSV/TSV 表格、纯 TS PDF 文本流、文本文档与图片魔数/宽高解析
 */
import { Injectable, OnModuleDestroy } from '@nestjs/common'
import { parse as parseCsv } from 'csv-parse/sync'
import { Workbook } from 'exceljs'
import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'
import { inflateRawSync, inflateSync } from 'node:zlib'

import { businessError } from '../../../common/exceptions/business-error'

export type AiAttachmentKind = 'spreadsheet' | 'pdf' | 'document' | 'image'

export interface AiParsedAttachmentVo {
  id: string
  fileName: string
  mimeType: string
  size: number
  kind: AiAttachmentKind
  summary: string
  sheetNames?: string[]
  columns?: string[]
  rowCount?: number
  previewRows?: Record<string, string>[]
  pageCount?: number
  excerpt?: string
  width?: number
  height?: number
  previewDataUrl?: string
}

/** 上传文件最小抽象（避免依赖 @types/multer 全局命名空间） */
export interface AiUploadedFile {
  originalname: string
  mimetype: string
  size: number
  buffer: Buffer
}

export interface CachedAiAttachment {
  meta: AiParsedAttachmentVo
  ownerUserId: string
  extractedText: string
  imageDataUrl?: string
  expiresAt: number
}

export type ResolvedAiAttachment = CachedAiAttachment

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
export const PERSISTED_IMAGE_PREVIEW_MAX_BYTES = 256 * 1024
const MAX_EXTRACTED_TEXT_CHARS = 12_000
const MAX_EXCERPT_CHARS = 360
const MAX_PREVIEW_ROWS = 5
const MAX_MARKDOWN_TABLE_ROWS = 120
const ATTACHMENT_TTL_MS = 30 * 60 * 1000
const CACHE_SWEEP_INTERVAL_MS = 5 * 60 * 1000

const SPREADSHEET_EXTS = new Set(['.xlsx', '.csv', '.tsv'])
const PDF_EXTS = new Set(['.pdf'])
const DOCUMENT_EXTS = new Set(['.txt', '.md', '.json', '.yaml', '.yml'])
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp'])

const SUPPORTED_FORMATS_LABEL = '.xlsx、.csv、.tsv、.pdf、.txt、.md、.json、.yaml、.yml、.png、.jpg、.jpeg、.webp'
const PDF_SCAN_FALLBACK_NOTICE = '检测到扫描件或纯图版 PDF，未提取到可复制文本流，建议导出表格或直接粘贴产品参数截图以便视觉识别'

/** 写入 PostgreSQL ai_messages.content 时剥离超 256KB 的图片 Base64 Data URL，保持 jsonb 轻量 */
export function toPersistedAttachmentMeta(meta: AiParsedAttachmentVo): AiParsedAttachmentVo {
  const copy: AiParsedAttachmentVo = { ...meta }
  if (copy.kind === 'image' && copy.size > PERSISTED_IMAGE_PREVIEW_MAX_BYTES) {
    delete copy.previewDataUrl
  }
  return copy
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024)
    return `${bytes} B`
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** 兼容 Multer 默认将 UTF-8 文件名按 latin1 解码导致的中文乱码 */
function normalizeFileName(rawName: string): string {
  const trimmed = rawName.trim()
  if (!trimmed)
    return 'attachment'
  const base = trimmed.split(/[/\\]/).pop() ?? trimmed
  let allLatin1 = true
  let hasHighByte = false
  for (let i = 0; i < base.length; i++) {
    const code = base.charCodeAt(i)
    if (code > 0xFF) {
      allLatin1 = false
      break
    }
    if (code >= 0x80)
      hasHighByte = true
  }
  if (allLatin1 && hasHighByte) {
    const decoded = Buffer.from(base, 'latin1').toString('utf8')
    if (!decoded.includes('\uFFFD'))
      return decoded
  }
  return base
}

function extractExcelCellText(value: unknown): string {
  if (value === null || value === undefined)
    return ''
  if (typeof value === 'string')
    return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value).trim()
  if (value instanceof Date)
    return value.toISOString()
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => {
          if (!part || typeof part !== 'object')
            return ''
          const text = (part as { text?: unknown }).text
          return typeof text === 'string' ? text : ''
        })
        .join('')
        .trim()
    }
    if ('result' in obj && obj.result !== undefined)
      return extractExcelCellText(obj.result)
    if ('text' in obj && typeof obj.text === 'string')
      return obj.text.trim()
    if ('hyperlink' in obj && typeof obj.hyperlink === 'string')
      return obj.hyperlink.trim()
  }
  return ''
}

function deduplicateHeaders(rawHeaders: string[]): string[] {
  const counts = new Map<string, number>()
  return rawHeaders.map((raw, idx) => {
    const base = raw.trim() || `col_${idx + 1}`
    const seen = counts.get(base) ?? 0
    counts.set(base, seen + 1)
    return seen === 0 ? base : `${base}_${seen + 1}`
  })
}

function escapeMarkdownCell(cell: string): string {
  return cell.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim()
}

function buildMarkdownTable(columns: string[], rows: Record<string, string>[]): string {
  if (columns.length === 0)
    return ''
  const headerLine = `| ${columns.map(escapeMarkdownCell).join(' | ')} |`
  const dividerLine = `| ${columns.map(() => '---').join(' | ')} |`
  const bodyLines = rows.map(row =>
    `| ${columns.map(col => escapeMarkdownCell(row[col] ?? '')).join(' | ')} |`,
  )
  return [headerLine, dividerLine, ...bodyLines].join('\n')
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars)
    return text
  return `${text.slice(0, maxChars)}\n...(已截断，原文共 ${text.length} 字符)`
}

/** 解码 PDF 括号字符串中的转义序列及 UTF-16BE / UTF-8 字节 */
function decodePdfLiteralBytes(rawBytes: string): string {
  if (rawBytes.length >= 2 && rawBytes.charCodeAt(0) === 0xFE && rawBytes.charCodeAt(1) === 0xFF) {
    let out = ''
    for (let i = 2; i + 1 < rawBytes.length; i += 2) {
      const code = (rawBytes.charCodeAt(i) << 8) | rawBytes.charCodeAt(i + 1)
      if (code !== 0)
        out += String.fromCharCode(code)
    }
    return out
  }
  let hasHigh = false
  for (let i = 0; i < rawBytes.length; i++) {
    if (rawBytes.charCodeAt(i) >= 0x80) {
      hasHigh = true
      break
    }
  }
  if (hasHigh) {
    const utf8 = Buffer.from(rawBytes, 'latin1').toString('utf8')
    if (!utf8.includes('\uFFFD'))
      return utf8
  }
  return rawBytes
}

/** 解码 PDF 十六进制文本串（支持 <FEFF...> UTF-16BE 与常规单字节/UTF-8 编码） */
function decodePdfHexString(rawHex: string): string {
  const cleaned = rawHex.replace(/\s+/g, '')
  if (cleaned.length === 0)
    return ''
  const padded = cleaned.length % 2 === 1 ? `${cleaned}0` : cleaned
  if (padded.length >= 4 && padded.slice(0, 4).toUpperCase() === 'FEFF') {
    let out = ''
    for (let i = 4; i + 3 < padded.length; i += 4) {
      const code = Number.parseInt(padded.slice(i, i + 4), 16)
      if (!Number.isNaN(code) && code !== 0)
        out += String.fromCharCode(code)
    }
    return out
  }
  const buf = Buffer.from(padded, 'hex')
  const utf8 = buf.toString('utf8')
  if (!utf8.includes('\uFFFD'))
    return utf8.replace(/\0/g, '')
  return buf.toString('latin1').replace(/\0/g, '')
}

/** 从单个 PDF 内容流（BT...ET 或含文本算子块）扫描提取可读文本 */
function extractTextFromPdfContentStream(streamText: string): string {
  const btBlocks: string[] = []
  const btRegex = /\bBT\b([\s\S]*?)\bET\b/g
  let match = btRegex.exec(streamText)
  while (match !== null) {
    if (match[1])
      btBlocks.push(match[1])
    match = btRegex.exec(streamText)
  }

  const targets = btBlocks.length > 0
    ? btBlocks
    : (/\b(?:Tj|TJ)\b/.test(streamText) ? [streamText] : [])

  const lines: string[] = []

  for (const block of targets) {
    let currentLine = ''
    let i = 0
    const len = block.length

    const readLiteral = (): string => {
      i += 1 // 跳过起始 '('
      let depth = 1
      let raw = ''
      while (i < len && depth > 0) {
        const ch = block[i]
        if (ch === '\\') {
          i += 1
          if (i >= len)
            break
          const next = block[i]
          if (next === 'n') {
            raw += '\n'
            i += 1
          }
          else if (next === 'r') {
            raw += '\r'
            i += 1
          }
          else if (next === 't') {
            raw += '\t'
            i += 1
          }
          else if (next === 'b') {
            raw += '\b'
            i += 1
          }
          else if (next === 'f') {
            raw += '\f'
            i += 1
          }
          else if (next === '(' || next === ')' || next === '\\') {
            raw += next
            i += 1
          }
          else if (next === '\r') {
            i += 1
            if (block[i] === '\n')
              i += 1
          }
          else if (next === '\n') {
            i += 1
          }
          else if (next >= '0' && next <= '7') {
            let oct = next
            i += 1
            for (let k = 0; k < 2 && i < len && block[i] >= '0' && block[i] <= '7'; k++) {
              oct += block[i]
              i += 1
            }
            raw += String.fromCharCode(Number.parseInt(oct, 8) & 0xFF)
          }
          else {
            raw += next
            i += 1
          }
          continue
        }
        if (ch === '(') {
          depth += 1
          raw += ch
          i += 1
          continue
        }
        if (ch === ')') {
          depth -= 1
          if (depth > 0)
            raw += ch
          i += 1
          continue
        }
        raw += ch
        i += 1
      }
      return decodePdfLiteralBytes(raw)
    }

    const readHex = (): string => {
      const end = block.indexOf('>', i + 1)
      if (end < 0) {
        i = len
        return ''
      }
      const hexContent = block.slice(i + 1, end)
      i = end + 1
      return decodePdfHexString(hexContent)
    }

    while (i < len) {
      const ch = block[i]
      if (ch === '%') {
        // 跳过行注释
        while (i < len && block[i] !== '\n' && block[i] !== '\r')
          i += 1
        continue
      }
      if (ch === '(') {
        currentLine += readLiteral()
        continue
      }
      if (ch === '<' && block[i + 1] !== '<') {
        currentLine += readHex()
        continue
      }
      if (ch === '[') {
        i += 1
        while (i < len && block[i] !== ']') {
          const itemCh = block[i]
          if (itemCh === '(') {
            currentLine += readLiteral()
          }
          else if (itemCh === '<' && block[i + 1] !== '<') {
            currentLine += readHex()
          }
          else if (itemCh === '-' || (itemCh >= '0' && itemCh <= '9') || itemCh === '.') {
            let numStr = ''
            while (i < len && /[-0-9.]/.test(block[i])) {
              numStr += block[i]
              i += 1
            }
            const kerning = Number.parseFloat(numStr)
            if (!Number.isNaN(kerning) && kerning <= -120 && !currentLine.endsWith(' '))
              currentLine += ' '
          }
          else {
            i += 1
          }
        }
        if (block[i] === ']')
          i += 1
        continue
      }
      if (/[A-Za-z*']/.test(ch)) {
        let token = ''
        while (i < len && /[A-Za-z0-9*'_]/.test(block[i])) {
          token += block[i]
          i += 1
        }
        if (token === 'T*' || token === 'Td' || token === 'TD' || token === '\'') {
          if (currentLine.trim()) {
            lines.push(currentLine.trim())
            currentLine = ''
          }
        }
        continue
      }
      i += 1
    }
    if (currentLine.trim())
      lines.push(currentLine.trim())
  }

  return lines.join('\n')
}

function parsePngDimensions(buffer: Buffer): { width?: number, height?: number } {
  if (buffer.length < 24)
    return {}
  const ihdr = buffer.subarray(12, 16).toString('ascii')
  if (ihdr !== 'IHDR')
    return {}
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  return width > 0 && height > 0 ? { width, height } : {}
}

function parseJpegDimensions(buffer: Buffer): { width?: number, height?: number } {
  let offset = 2
  while (offset + 4 < buffer.length) {
    if (buffer[offset] !== 0xFF) {
      offset += 1
      continue
    }
    while (offset < buffer.length && buffer[offset] === 0xFF)
      offset += 1
    if (offset >= buffer.length)
      break
    const marker = buffer[offset]
    offset += 1

    if (marker === 0xD8 || marker === 0xD9 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7))
      continue

    if (offset + 2 > buffer.length)
      break
    const segLen = buffer.readUInt16BE(offset)
    if (segLen < 2)
      break

    const isSof = (marker >= 0xC0 && marker <= 0xC3)
      || (marker >= 0xC5 && marker <= 0xC7)
      || (marker >= 0xC9 && marker <= 0xCB)
      || (marker >= 0xCD && marker <= 0xCF)

    if (isSof && offset + 7 <= buffer.length) {
      const height = buffer.readUInt16BE(offset + 3)
      const width = buffer.readUInt16BE(offset + 5)
      if (width > 0 && height > 0)
        return { width, height }
    }
    offset += segLen
  }
  return {}
}

function parseWebpDimensions(buffer: Buffer): { width?: number, height?: number } {
  if (buffer.length < 30)
    return {}
  const chunkType = buffer.subarray(12, 16).toString('ascii')
  if (chunkType === 'VP8 ' && buffer[23] === 0x9D && buffer[24] === 0x01 && buffer[25] === 0x2A) {
    const width = buffer.readUInt16LE(26) & 0x3FFF
    const height = buffer.readUInt16LE(28) & 0x3FFF
    return width > 0 && height > 0 ? { width, height } : {}
  }
  if (chunkType === 'VP8L' && buffer[20] === 0x2F) {
    const b1 = buffer[21]
    const b2 = buffer[22]
    const b3 = buffer[23]
    const b4 = buffer[24]
    const width = 1 + (((b2 & 0x3F) << 8) | b1)
    const height = 1 + (((b4 & 0x0F) << 10) | (b3 << 2) | ((b2 & 0xC0) >> 6))
    return width > 0 && height > 0 ? { width, height } : {}
  }
  if (chunkType === 'VP8X') {
    const width = 1 + buffer.readUIntLE(24, 3)
    const height = 1 + buffer.readUIntLE(27, 3)
    return width > 0 && height > 0 ? { width, height } : {}
  }
  return {}
}

@Injectable()
export class AiAttachmentService implements OnModuleDestroy {
  private readonly cache = new Map<string, CachedAiAttachment>()
  private readonly sweepTimer: NodeJS.Timeout

  constructor() {
    this.sweepTimer = setInterval(() => this.sweepExpired(), CACHE_SWEEP_INTERVAL_MS)
    this.sweepTimer.unref()
  }

  onModuleDestroy(): void {
    clearInterval(this.sweepTimer)
    this.cache.clear()
  }

  /** 解析上传文件并存入 30 分钟进程级带租户归属的内存缓存 */
  async parse(file: AiUploadedFile | undefined, ownerUserId: string): Promise<AiParsedAttachmentVo> {
    if (!file || file.buffer.length === 0)
      throw businessError('上传文件不能为空')
    if (file.buffer.length > MAX_ATTACHMENT_BYTES)
      throw businessError('单个附件大小不能超过 10MB')

    const fileName = normalizeFileName(file.originalname)
    const ext = extname(fileName).toLowerCase()

    let parsed: {
      meta: AiParsedAttachmentVo
      extractedText: string
      imageDataUrl?: string
    }

    if (SPREADSHEET_EXTS.has(ext)) {
      parsed = await this.parseSpreadsheet(file.buffer, fileName, ext, file.mimetype)
    }
    else if (PDF_EXTS.has(ext)) {
      parsed = this.parsePdf(file.buffer, fileName)
    }
    else if (DOCUMENT_EXTS.has(ext)) {
      parsed = this.parseDocument(file.buffer, fileName, ext, file.mimetype)
    }
    else if (IMAGE_EXTS.has(ext)) {
      parsed = this.parseImage(file.buffer, fileName)
    }
    else {
      throw businessError(`不支持的文件格式（${ext || '未知扩展名'}），目前支持：${SUPPORTED_FORMATS_LABEL}`)
    }

    this.cache.set(parsed.meta.id, {
      meta: parsed.meta,
      ownerUserId,
      extractedText: parsed.extractedText,
      imageDataUrl: parsed.imageDataUrl,
      expiresAt: Date.now() + ATTACHMENT_TTL_MS,
    })

    return parsed.meta
  }

  /** 按归属用户校验并读取缓存附件（过期、不存在或跨用户访问均拒绝） */
  resolveForOwner(ids: string[], ownerUserId: string): CachedAiAttachment[] {
    if (ids.length === 0)
      return []
    const now = Date.now()
    const resolved: CachedAiAttachment[] = []
    for (const id of ids) {
      const record = this.cache.get(id)
      if (!record || record.expiresAt <= now) {
        if (record)
          this.cache.delete(id)
        throw businessError('附件已过期或不存在，请重新上传')
      }
      if (record.ownerUserId !== ownerUserId)
        throw businessError('附件已过期或不存在，请重新上传')
      resolved.push(record)
    }
    return resolved
  }

  private sweepExpired(): void {
    const now = Date.now()
    for (const [id, item] of this.cache.entries()) {
      if (item.expiresAt <= now)
        this.cache.delete(id)
    }
  }

  private async parseSpreadsheet(
    buffer: Buffer,
    fileName: string,
    ext: string,
    rawMime: string,
  ): Promise<{ meta: AiParsedAttachmentVo, extractedText: string }> {
    const id = randomUUID()
    if (ext === '.xlsx') {
      const workbook = new Workbook()
      try {
        await workbook.xlsx.load(buffer)
      }
      catch {
        throw businessError('Excel 表格文件损坏或格式无效，请确认是标准 .xlsx 文件')
      }

      const sheetNames = workbook.worksheets.map(ws => ws.name)
      let primaryColumns: string[] = []
      const previewRows: Record<string, string>[] = []
      let totalRowCount = 0
      let remainingMdRows = MAX_MARKDOWN_TABLE_ROWS
      const mdSections: string[] = []

      for (const sheet of workbook.worksheets) {
        const nonEmptyRows: { colValues: Map<number, string>, maxCol: number }[] = []
        sheet.eachRow({ includeEmpty: false }, (row) => {
          const colValues = new Map<number, string>()
          let maxCol = 0
          row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
            if (colNumber > 64)
              return
            const val = extractExcelCellText(cell.value)
            if (val.length > 0) {
              colValues.set(colNumber, val)
              if (colNumber > maxCol)
                maxCol = colNumber
            }
          })
          if (colValues.size > 0)
            nonEmptyRows.push({ colValues, maxCol })
        })

        if (nonEmptyRows.length === 0)
          continue

        const headerEntry = nonEmptyRows[0]
        const colNumbers: number[] = []
        const rawHeaders: string[] = []
        const maxHeaderCol = Math.max(
          headerEntry.maxCol,
          ...nonEmptyRows.slice(1, 10).map(r => r.maxCol),
        )
        for (let col = 1; col <= maxHeaderCol; col++) {
          const hText = headerEntry.colValues.get(col) ?? ''
          const hasDataBelow = nonEmptyRows.slice(1).some(r => (r.colValues.get(col) ?? '').length > 0)
          if (hText.length > 0 || hasDataBelow) {
            colNumbers.push(col)
            rawHeaders.push(hText || `列${col}`)
          }
        }
        const columns = deduplicateHeaders(rawHeaders)
        if (primaryColumns.length === 0)
          primaryColumns = columns

        const sheetRows: Record<string, string>[] = []
        for (let rIdx = 1; rIdx < nonEmptyRows.length; rIdx++) {
          const entry = nonEmptyRows[rIdx]
          const record: Record<string, string> = {}
          for (let cIdx = 0; cIdx < columns.length; cIdx++) {
            record[columns[cIdx]] = entry.colValues.get(colNumbers[cIdx]) ?? ''
          }
          sheetRows.push(record)
          if (previewRows.length < MAX_PREVIEW_ROWS && columns === primaryColumns)
            previewRows.push(record)
        }

        totalRowCount += sheetRows.length

        if (remainingMdRows > 0) {
          const slice = sheetRows.slice(0, remainingMdRows)
          remainingMdRows -= slice.length
          const tableMd = buildMarkdownTable(columns, slice)
          mdSections.push(
            workbook.worksheets.length > 1
              ? `### 工作表：${sheet.name}（共 ${sheetRows.length} 行）\n${tableMd}`
              : tableMd,
          )
        }
      }

      const rawExtracted = mdSections.length > 0
        ? mdSections.join('\n\n')
        : '（空 Excel 工作簿，未检测到有效数据行）'
      const extractedText = truncateText(rawExtracted, MAX_EXTRACTED_TEXT_CHARS)
      const summary = primaryColumns.length > 0
        ? `${sheetNames.length} 个工作表 · ${primaryColumns.length} 列 · ${totalRowCount} 行数据`
        : `${sheetNames.length} 个工作表 · 空表格`

      return {
        meta: {
          id,
          fileName,
          mimeType: rawMime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          size: buffer.length,
          kind: 'spreadsheet',
          summary,
          sheetNames,
          columns: primaryColumns,
          rowCount: totalRowCount,
          previewRows,
        },
        extractedText,
      }
    }

    // CSV / TSV 解析
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '')
    if (!text.trim())
      throw businessError('表格文件内容为空')

    let matrix: string[][]
    try {
      matrix = parseCsv(text, {
        delimiter: ext === '.tsv' ? '\t' : ',',
        relax_column_count: true,
        skip_empty_lines: true,
        trim: false,
      })
    }
    catch {
      throw businessError('CSV/TSV 表格格式解析失败，请检查分隔符或引号闭合')
    }

    if (matrix.length === 0)
      throw businessError('表格文件未包含有效表头')

    const columns = deduplicateHeaders(matrix[0].map(cell => cell.trim()))
    const allRows: Record<string, string>[] = []
    for (let i = 1; i < matrix.length; i++) {
      const cells = matrix[i]
      let hasVal = false
      const record: Record<string, string> = {}
      for (let c = 0; c < columns.length; c++) {
        const val = (cells[c] ?? '').trim()
        record[columns[c]] = val
        if (val.length > 0)
          hasVal = true
      }
      if (hasVal)
        allRows.push(record)
    }

    const previewRows = allRows.slice(0, MAX_PREVIEW_ROWS)
    const tableMd = buildMarkdownTable(columns, allRows.slice(0, MAX_MARKDOWN_TABLE_ROWS))
    const extractedText = truncateText(tableMd, MAX_EXTRACTED_TEXT_CHARS)
    const summary = `${columns.length} 列 · ${allRows.length} 行数据（${formatByteSize(buffer.length)}）`

    return {
      meta: {
        id,
        fileName,
        mimeType: ext === '.tsv' ? 'text/tab-separated-values' : (rawMime || 'text/csv'),
        size: buffer.length,
        kind: 'spreadsheet',
        summary,
        columns,
        rowCount: allRows.length,
        previewRows,
      },
      extractedText,
    }
  }

  private parsePdf(
    buffer: Buffer,
    fileName: string,
  ): { meta: AiParsedAttachmentVo, extractedText: string } {
    const head = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('latin1')
    if (!head.includes('%PDF-'))
      throw businessError('无效的 PDF 文件：缺少 %PDF- 文件头')

    const raw = buffer.toString('latin1')
    const pageMatches = raw.match(/\/Type\s*\/Page\b/g)
    const pageCount = Math.max(1, pageMatches?.length ?? 0)

    const pieces: string[] = []
    const streamRegex = /(?<![A-Za-z])stream(\r\n|\n|\r)/g
    let match = streamRegex.exec(raw)
    while (match !== null) {
      const streamKeywordIdx = match.index
      const dataStart = streamKeywordIdx + match[0].length
      const endIdx = raw.indexOf('endstream', dataStart)
      if (endIdx < 0)
        break

      const dictWindow = raw.slice(Math.max(0, streamKeywordIdx - 512), streamKeywordIdx)
      const isImageStream = /\/Subtype\s*\/Image\b/.test(dictWindow) || /\/DCTDecode\b/.test(dictWindow)
      if (!isImageStream) {
        let dataEnd = endIdx
        if (raw[dataEnd - 2] === '\r' && raw[dataEnd - 1] === '\n')
          dataEnd -= 2
        else if (raw[dataEnd - 1] === '\n' || raw[dataEnd - 1] === '\r')
          dataEnd -= 1

        const rawChunk = buffer.subarray(dataStart, Math.max(dataStart, dataEnd))
        const isFlate = /\/FlateDecode\b|\/Fl\b/.test(dictWindow)
        let contentLatin1: string | null = null

        if (isFlate) {
          try {
            contentLatin1 = inflateSync(rawChunk).toString('latin1')
          }
          catch {
            try {
              contentLatin1 = inflateRawSync(rawChunk).toString('latin1')
            }
            catch {
              contentLatin1 = null
            }
          }
        }
        else {
          contentLatin1 = rawChunk.toString('latin1')
        }

        if (contentLatin1) {
          const piece = extractTextFromPdfContentStream(contentLatin1)
          if (piece.trim())
            pieces.push(piece)
        }
      }

      streamRegex.lastIndex = endIdx + 9
      match = streamRegex.exec(raw)
    }

    if (pieces.length === 0) {
      const fallbackPiece = extractTextFromPdfContentStream(raw)
      if (fallbackPiece.trim())
        pieces.push(fallbackPiece)
    }

    const cleaned = pieces
      .join('\n')
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]+/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()

    const visibleChars = cleaned.replace(/\s+/g, '').length
    const id = randomUUID()

    if (visibleChars < 20) {
      return {
        meta: {
          id,
          fileName,
          mimeType: 'application/pdf',
          size: buffer.length,
          kind: 'pdf',
          summary: `共 ${pageCount} 页 · ${PDF_SCAN_FALLBACK_NOTICE}`,
          pageCount,
          excerpt: PDF_SCAN_FALLBACK_NOTICE,
        },
        extractedText: PDF_SCAN_FALLBACK_NOTICE,
      }
    }

    const extractedText = truncateText(cleaned, MAX_EXTRACTED_TEXT_CHARS)
    const excerpt = cleaned.slice(0, MAX_EXCERPT_CHARS)
    return {
      meta: {
        id,
        fileName,
        mimeType: 'application/pdf',
        size: buffer.length,
        kind: 'pdf',
        summary: `共 ${pageCount} 页 · 提取 ${visibleChars} 字符（${formatByteSize(buffer.length)}）`,
        pageCount,
        excerpt,
      },
      extractedText,
    }
  }

  private parseDocument(
    buffer: Buffer,
    fileName: string,
    ext: string,
    rawMime: string,
  ): { meta: AiParsedAttachmentVo, extractedText: string } {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '')
    if (!text.trim())
      throw businessError('文档内容为空')

    const lineCount = text.split(/\r\n|\n|\r/).length
    const charCount = text.length
    let structHint = ''

    if (ext === '.json') {
      try {
        const parsed: unknown = JSON.parse(text)
        if (Array.isArray(parsed))
          structHint = `JSON 数组（${parsed.length} 项） · `
        else if (parsed && typeof parsed === 'object')
          structHint = `JSON 对象（${Object.keys(parsed).length} 个顶层字段） · `
      }
      catch {
        structHint = 'JSON 文本 · '
      }
    }

    const extractedText = truncateText(text, MAX_EXTRACTED_TEXT_CHARS)
    const excerpt = text.trim().slice(0, MAX_EXCERPT_CHARS)

    return {
      meta: {
        id: randomUUID(),
        fileName,
        mimeType: rawMime || 'text/plain',
        size: buffer.length,
        kind: 'document',
        summary: `${structHint}${lineCount} 行 · ${charCount} 字符`,
        excerpt,
      },
      extractedText,
    }
  }

  private parseImage(
    buffer: Buffer,
    fileName: string,
  ): { meta: AiParsedAttachmentVo, extractedText: string, imageDataUrl: string } {
    if (buffer.length > MAX_IMAGE_BYTES)
      throw businessError('图片附件大小不能超过 4MB')

    let mimeType: string | null = null
    let dims: { width?: number, height?: number } = {}

    // PNG: 89 50 4E 47
    if (
      buffer.length >= 8
      && buffer[0] === 0x89
      && buffer[1] === 0x50
      && buffer[2] === 0x4E
      && buffer[3] === 0x47
    ) {
      mimeType = 'image/png'
      dims = parsePngDimensions(buffer)
    }
    // JPEG: FF D8 FF
    else if (
      buffer.length >= 4
      && buffer[0] === 0xFF
      && buffer[1] === 0xD8
      && buffer[2] === 0xFF
    ) {
      mimeType = 'image/jpeg'
      dims = parseJpegDimensions(buffer)
    }
    // WEBP: RIFF....WEBP
    else if (
      buffer.length >= 12
      && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
      && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      mimeType = 'image/webp'
      dims = parseWebpDimensions(buffer)
    }

    if (!mimeType)
      throw businessError('图片文件头校验失败，请上传真实的 PNG、JPEG 或 WebP 图片')

    const imageDataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`
    const dimLabel = dims.width && dims.height ? `${dims.width}×${dims.height} · ` : ''
    const summary = `图片 · ${dimLabel}${formatByteSize(buffer.length)}`
    const extractedText = `[图片附件：${fileName}${dims.width && dims.height ? `，分辨率 ${dims.width}×${dims.height}` : ''}，大小 ${formatByteSize(buffer.length)}]`

    return {
      meta: {
        id: randomUUID(),
        fileName,
        mimeType,
        size: buffer.length,
        kind: 'image',
        summary,
        ...(dims.width ? { width: dims.width } : {}),
        ...(dims.height ? { height: dims.height } : {}),
        previewDataUrl: imageDataUrl,
      },
      extractedText,
      imageDataUrl,
    }
  }
}
