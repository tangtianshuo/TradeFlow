/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（crm）纯工具函数：载荷归一化哈希、邮箱域名提取、业务单号生成与附件安全特征扫描
 */
import { createHash, randomBytes } from 'node:crypto'

import {
  PUBLIC_EMAIL_DOMAINS,
  SHARED_MAILBOX_PREFIXES,
} from './crm.constants'

/** 递归按字典序序列化 JSON，保证同一业务载荷在不同字段顺序下哈希一致 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || value === undefined)
    return 'null'
  if (typeof value !== 'object')
    return JSON.stringify(value)
  if (Array.isArray(value))
    return `[${value.map(item => canonicalJsonStringify(item)).join(',')}]`

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, val]) => val !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const serialized = entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJsonStringify(v)}`)
  return `{${serialized.join(',')}}`
}

/** 计算提交载荷 SHA-256 摘要（用于表单同键幂等校验） */
export function computePayloadHash(payload: unknown): string {
  return createHash('sha256').update(canonicalJsonStringify(payload)).digest('hex')
}

/** 归一化邮箱并提取企业域名及是否共享邮箱标志 */
export function parseEmailIdentity(rawEmail: string | null | undefined): {
  email: string | null
  localPart: string | null
  domain: string | null
  corporateDomain: string | null
  isSharedMailbox: boolean
} {
  const normalized = rawEmail?.trim().toLowerCase() ?? ''
  if (!normalized?.includes('@')) {
    return {
      email: null,
      localPart: null,
      domain: null,
      corporateDomain: null,
      isSharedMailbox: false,
    }
  }

  const atIndex = normalized.lastIndexOf('@')
  const localPart = normalized.slice(0, atIndex).trim()
  const domain = normalized.slice(atIndex + 1).trim()
  if (!localPart || !domain) {
    return {
      email: null,
      localPart: null,
      domain: null,
      corporateDomain: null,
      isSharedMailbox: false,
    }
  }

  const corporateDomain = PUBLIC_EMAIL_DOMAINS.has(domain) ? null : domain
  const isSharedMailbox = SHARED_MAILBOX_PREFIXES.has(localPart)

  return {
    email: `${localPart}@${domain}`,
    localPart,
    domain,
    corporateDomain,
    isSharedMailbox,
  }
}

/** 归一化电话或 WhatsApp 号码 */
export function normalizePhoneValue(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? ''
  if (!trimmed)
    return null
  const compact = trimmed.replace(/[\s\-()]/g, '')
  return compact || null
}

/** 生成业务编号（如 INQ-20261211-XXXX / OPP-... / ACC-... / HND-...） */
export function generateBizNo(prefix: string, date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  const suffix = randomBytes(3).toString('hex').toUpperCase()
  return `${prefix}-${y}${m}${d}-${suffix}`
}

const FORBIDDEN_EXTENSIONS = new Set<string>([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.msi',
  '.vbs',
  '.js',
  '.mjs',
  '.cjs',
  '.scr',
  '.com',
  '.jar',
  '.php',
  '.py',
  '.rb',
])

const ALLOWED_EXTENSIONS = new Set<string>([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.zip',
  '.stp',
  '.step',
  '.iges',
  '.igs',
  '.dwg',
  '.dxf',
])

export interface AttachmentScanResult {
  safe: boolean
  reason: string
  detectedType: string
}

/** 校验附件扩展名、魔数与可执行/脚本恶意特征 */
export function scanAttachmentBuffer(fileName: string, buffer: Buffer): AttachmentScanResult {
  if (buffer.length === 0)
    return { safe: false, reason: '附件内容为空', detectedType: 'empty' }

  const lowerName = fileName.trim().toLowerCase()
  const dotIdx = lowerName.lastIndexOf('.')
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : ''

  if (!ext || FORBIDDEN_EXTENSIONS.has(ext))
    return { safe: false, reason: `禁止的高危文件扩展名：${ext || '无扩展名'}`, detectedType: 'forbidden_ext' }

  if (!ALLOWED_EXTENSIONS.has(ext))
    return { safe: false, reason: `不支持的附件扩展名：${ext}`, detectedType: 'unsupported_ext' }

  // 检测 PE/ELF/Mach-O/Shebang 可执行魔数
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a)
    return { safe: false, reason: '检测到 Windows PE 可执行文件头 (MZ)', detectedType: 'pe_executable' }

  if (
    buffer.length >= 4
    && buffer[0] === 0x7f
    && buffer[1] === 0x45
    && buffer[2] === 0x4c
    && buffer[3] === 0x46
  ) {
    return { safe: false, reason: '检测到 ELF 可执行文件头', detectedType: 'elf_executable' }
  }

  const headSample = buffer.subarray(0, Math.min(buffer.length, 2048)).toString('utf8').toLowerCase()
  if (headSample.startsWith('#!/'))
    return { safe: false, reason: '检测到脚本 Shebang 头', detectedType: 'script_shebang' }

  if (headSample.includes('<script') || headSample.includes('<?php'))
    return { safe: false, reason: '检测到内嵌脚本特征 (<script / <?php)', detectedType: 'script_payload' }

  // 对常见二进制文档/图片校验魔数匹配
  if (ext === '.pdf' && !buffer.subarray(0, 5).toString('ascii').startsWith('%PDF-'))
    return { safe: false, reason: 'PDF 文件魔数不匹配', detectedType: 'magic_mismatch' }

  if ((ext === '.jpg' || ext === '.jpeg') && !(buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff))
    return { safe: false, reason: 'JPEG 文件魔数不匹配', detectedType: 'magic_mismatch' }

  if (
    ext === '.png'
    && !(
      buffer.length >= 8
      && buffer[0] === 0x89
      && buffer[1] === 0x50
      && buffer[2] === 0x4e
      && buffer[3] === 0x47
    )
  ) {
    return { safe: false, reason: 'PNG 文件魔数不匹配', detectedType: 'magic_mismatch' }
  }

  if (
    (ext === '.docx' || ext === '.xlsx' || ext === '.zip')
    && !(buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04)
  ) {
    return { safe: false, reason: 'ZIP/Office 文档魔数不匹配', detectedType: 'magic_mismatch' }
  }

  return { safe: true, reason: '安全扫描通过', detectedType: ext.slice(1) }
}
