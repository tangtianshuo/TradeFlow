/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Storefront API 基础地址解析、统一响应解包、URL 协议校验与富文本白名单安全清洗工具
 */

import type { ApiEnvelope } from '~/types/storefront'

export class StorefrontApiError extends Error {
  statusCode: number
  code?: number

  constructor(message: string, statusCode = 500, code?: number) {
    super(message)
    this.name = 'StorefrontApiError'
    this.statusCode = statusCode
    this.code = code
  }
}

/** 解包 TradeFlow 统一响应信封 `{ code, message, data }`，兼容已解包响应 */
export function unwrapApiResponse<T>(raw: ApiEnvelope<T> | T): T {
  if (raw && typeof raw === 'object' && 'code' in raw && typeof (raw as ApiEnvelope<T>).code === 'number') {
    const envelope = raw as ApiEnvelope<T>
    if (envelope.code !== 0) {
      throw new StorefrontApiError(envelope.message || 'API Error', 400, envelope.code)
    }
    return envelope.data as T
  }
  return raw as T
}

/** 从 `$fetch` / HTTP 异常中提取人类可读错误文案 */
export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (!err || typeof err !== 'object')
    return fallback
  const record = err as {
    data?: { message?: string }
    response?: { _data?: { message?: string } }
    message?: string
  }
  return (
    record.data?.message
    || record.response?._data?.message
    || record.message
    || fallback
  )
}

/** 安全解码 URI 组件，捕获畸形 `%` 序列触发的 URIError 并原样回退，防止 SSR 500 */
export function safeDecodeURIComponent(value: string): string {
  if (!value)
    return ''
  try {
    return decodeURIComponent(value)
  }
  catch {
    return value
  }
}

/** HTML 特殊字符转义（&、<、>、"、'），用于拼接 HTML 片段或属性值前阻断反射/存储型 XSS */
export function escapeHtml(value: string): string {
  if (!value)
    return ''
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#39;')
}

/** 安全序列化 JSON-LD，统一将 `<` 转义为 `\u003c`，防止大写 `</SCRIPT>` 或 `<!--` 闭合逃逸 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c')
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
  colon: ':',
  sol: '/',
  tab: '\t',
  newline: '\n',
  nbsp: ' ',
}

function decodeHtmlEntitiesOnce(input: string): string {
  return input
    .replace(/&#x0*([0-9a-f]+);?/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16)
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10FFFF)
        return ''
      return String.fromCodePoint(cp)
    })
    .replace(/&#0*([0-9]+);?/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10)
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10FFFF)
        return ''
      return String.fromCodePoint(cp)
    })
    .replace(/&([a-z]+);/gi, (full, name: string) => {
      const lower = name.toLowerCase()
      return Object.hasOwn(NAMED_HTML_ENTITIES, lower) ? NAMED_HTML_ENTITIES[lower]! : full
    })
}

/** 解码属性与 URL 中的十进制/十六进制/命名 HTML 字符实体（最多迭代 3 轮防多重编码绕过） */
export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&'))
    return input
  let current = input
  for (let pass = 0; pass < 3; pass += 1) {
    const next = decodeHtmlEntitiesOnce(current)
    if (next === current)
      break
    current = next
  }
  return current
}

export interface SanitizeUrlOptions {
  allowRelative?: boolean
  allowMailto?: boolean
  allowTel?: boolean
  allowHash?: boolean
}

/**
 * 校验并归一化安全 URL：
 * - 先解码 HTML 实体并剥离 ASCII 控制字符，拦截 `jav&#x61;script:`、`data:`、`vbscript:` 等伪协议
 * - 默认仅允许 `https://` 与 `http://`；按选项放行站内单斜杠相对路径（拒绝 `//`）、`mailto:`、`tel:`、`#`
 */
export function sanitizeSafeUrl(
  rawUrl: string | undefined | null,
  options: SanitizeUrlOptions = {},
): string {
  if (typeof rawUrl !== 'string')
    return ''
   
  const decoded = decodeHtmlEntities(rawUrl).replace(/[\u0000-\u001F\u007F]+/g, '').trim()
  if (!decoded)
    return ''

  const schemeProbe = decoded.replace(/\s+/g, '').toLowerCase()
  if (
    schemeProbe.startsWith('javascript:')
    || schemeProbe.startsWith('data:')
    || schemeProbe.startsWith('vbscript:')
    || schemeProbe.startsWith('file:')
    || schemeProbe.startsWith('blob:')
  ) {
    return ''
  }

  if (/^https?:\/\/[a-z0-9[\]]/i.test(decoded))
    return decoded
  if (options.allowMailto && /^mailto:[^<>]+$/i.test(decoded))
    return decoded
  if (options.allowTel && /^tel:[+\d\s().-]+$/i.test(decoded))
    return decoded
  if (
    options.allowRelative
    && decoded.startsWith('/')
    && !decoded.startsWith('//')
    && !decoded.startsWith('/\\')
  ) {
    return decoded
  }
  if (options.allowHash && decoded.startsWith('#'))
    return decoded

  return ''
}

const ALLOWED_RICH_TEXT_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'code',
  'pre',
  'span',
  'div',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'a',
  'img',
  'hr',
])

const VOID_RICH_TEXT_TAGS = new Set(['br', 'img', 'hr'])

const RAWTEXT_DROP_TAGS = new Set(['script', 'style'])

const CONTAINER_DROP_TAGS = new Set([
  'svg',
  'math',
  'iframe',
  'object',
  'embed',
  'applet',
  'noscript',
  'template',
  'head',
  'title',
  'textarea',
  'xmp',
])

const TAG_ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'title', 'target', 'rel', 'class']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading', 'class']),
  th: new Set(['colspan', 'rowspan', 'class']),
  td: new Set(['colspan', 'rowspan', 'class']),
}

const DEFAULT_ALLOWED_ATTRS = new Set(['class'])

function findTagEndIndex(html: string, startIndex: number): number {
  let quote: string | null = null
  for (let i = startIndex; i < html.length; i += 1) {
    const ch = html[i]!
    if (quote) {
      if (ch === quote)
        quote = null
    }
    else if (ch === '"' || ch === '\'') {
      quote = ch
    }
    else if (ch === '>') {
      return i
    }
  }
  return -1
}

function parseTagAttributes(attrSource: string): Map<string, string> {
  const attrs = new Map<string, string>()
  let i = 0
  const len = attrSource.length

  while (i < len) {
    while (i < len && /[\s/]/.test(attrSource[i]!))
      i += 1
    if (i >= len)
      break

    const nameStart = i
    while (i < len && !/[\s=/>"'<]/.test(attrSource[i]!))
      i += 1
    if (i === nameStart) {
      i += 1
      continue
    }

    const attrName = attrSource.slice(nameStart, i).toLowerCase()
    while (i < len && /\s/.test(attrSource[i]!))
      i += 1

    let attrValue = ''
    if (i < len && attrSource[i] === '=') {
      i += 1
      while (i < len && /\s/.test(attrSource[i]!))
        i += 1
      if (i < len) {
        const quote = attrSource[i]!
        if (quote === '"' || quote === '\'') {
          i += 1
          const valStart = i
          while (i < len && attrSource[i] !== quote)
            i += 1
          attrValue = attrSource.slice(valStart, i)
          if (i < len && attrSource[i] === quote)
            i += 1
        }
        else {
          const valStart = i
          while (i < len && !/\s/.test(attrSource[i]!))
            i += 1
          attrValue = attrSource.slice(valStart, i)
        }
      }
    }

    if (!attrs.has(attrName))
      attrs.set(attrName, attrValue)
  }

  return attrs
}

function findMatchingClosingTagEnd(html: string, tagName: string, fromIndex: number): number {
  const lowerHtml = html.toLowerCase()
  const needle = `</${tagName}`
  let searchFrom = fromIndex
  while (searchFrom < lowerHtml.length) {
    const idx = lowerHtml.indexOf(needle, searchFrom)
    if (idx === -1)
      return -1
    const afterName = idx + needle.length
    const nextChar = lowerHtml[afterName]
    if (nextChar === '>' || (nextChar !== undefined && /[\s/]/.test(nextChar))) {
      const closeEnd = html.indexOf('>', afterName)
      return closeEnd === -1 ? html.length : closeEnd + 1
    }
    searchFrom = afterName
  }
  return -1
}

function sanitizeAllowedTagAttributes(tagName: string, rawAttrSource: string): string | null {
  const parsed = parseTagAttributes(rawAttrSource)
  const allowedSet = TAG_ALLOWED_ATTRS[tagName] ?? DEFAULT_ALLOWED_ATTRS
  const serialized: string[] = []

  if (tagName === 'img') {
    const rawSrc = parsed.get('src')
    const safeSrc = sanitizeSafeUrl(rawSrc, { allowRelative: true })
    if (!safeSrc)
      return null
    serialized.push(`src="${escapeHtml(safeSrc)}"`)

    if (parsed.has('alt')) {
      const altText = decodeHtmlEntities(parsed.get('alt') ?? '')
      serialized.push(`alt="${escapeHtml(altText)}"`)
    }
    const width = (parsed.get('width') ?? '').trim()
    if (/^\d{1,4}$/.test(width))
      serialized.push(`width="${width}"`)
    const height = (parsed.get('height') ?? '').trim()
    if (/^\d{1,4}$/.test(height))
      serialized.push(`height="${height}"`)
    const loading = (parsed.get('loading') ?? '').trim().toLowerCase()
    if (loading === 'lazy' || loading === 'eager')
      serialized.push(`loading="${loading}"`)
    const className = (parsed.get('class') ?? '').trim()
    if (className)
      serialized.push(`class="${escapeHtml(decodeHtmlEntities(className))}"`)

    return serialized.length > 0 ? ` ${serialized.join(' ')}` : ''
  }

  if (tagName === 'a') {
    const rawHref = parsed.get('href')
    if (rawHref !== undefined) {
      const safeHref = sanitizeSafeUrl(rawHref, {
        allowRelative: true,
        allowMailto: true,
        allowTel: true,
        allowHash: true,
      })
      if (safeHref)
        serialized.push(`href="${escapeHtml(safeHref)}"`)
    }

    const title = (parsed.get('title') ?? '').trim()
    if (title)
      serialized.push(`title="${escapeHtml(decodeHtmlEntities(title))}"`)

    const target = (parsed.get('target') ?? '').trim().toLowerCase()
    const isBlank = target === '_blank'
    if (isBlank || target === '_self')
      serialized.push(`target="${target}"`)

    if (isBlank) {
      serialized.push('rel="noopener noreferrer"')
    }
    else {
      const rel = (parsed.get('rel') ?? '').trim()
      if (rel && /^[a-z0-9\s-]+$/i.test(rel))
        serialized.push(`rel="${escapeHtml(rel)}"`)
    }

    const className = (parsed.get('class') ?? '').trim()
    if (className)
      serialized.push(`class="${escapeHtml(decodeHtmlEntities(className))}"`)

    return serialized.length > 0 ? ` ${serialized.join(' ')}` : ''
  }

  for (const [name, val] of parsed.entries()) {
    if (name.startsWith('on') || name === 'style' || !allowedSet.has(name))
      continue
    const trimmed = val.trim()
    if ((name === 'colspan' || name === 'rowspan') && /^\d{1,3}$/.test(trimmed)) {
      serialized.push(`${name}="${trimmed}"`)
    }
    else if (name === 'class' && trimmed) {
      serialized.push(`class="${escapeHtml(decodeHtmlEntities(trimmed))}"`)
    }
  }

  return serialized.length > 0 ? ` ${serialized.join(' ')}` : ''
}

/**
 * 严格白名单清洗 CMS 富文本 HTML（纯 TS 状态机解析，SSR 安全）：
 * - 仅保留允许的排版/表格/链接/图片标签，剥离 script/style/svg/math/iframe/object/embed/form 等标签
 * - 按字符扫描属性并白名单重建，彻底阻断 `<img/src=x/onerror=alert(1)>`、引号内 `>`、所有 `on*` 与 `style`
 * - 对 `href`/`src` 先解码 HTML 数字/十六进制实体再做协议白名单校验；`target="_blank"` 强制 `rel="noopener noreferrer"`
 */
export function sanitizeRichTextHtml(html: string): string {
  if (!html)
    return ''

  const out: string[] = []
  let i = 0
  const len = html.length

  while (i < len) {
    const lt = html.indexOf('<', i)
    if (lt === -1) {
      out.push(html.slice(i))
      break
    }

    if (lt > i)
      out.push(html.slice(i, lt))

    // HTML 注释 <!-- ... -->
    if (html.startsWith('<!--', lt)) {
      const commentEnd = html.indexOf('-->', lt + 4)
      if (commentEnd === -1)
        break
      i = commentEnd + 3
      continue
    }

    // DOCTYPE / CDATA / XML 处理指令
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const declEnd = html.indexOf('>', lt + 2)
      if (declEnd === -1)
        break
      i = declEnd + 1
      continue
    }

    let cursor = lt + 1
    let isClosing = false
    if (cursor < len && html[cursor] === '/') {
      isClosing = true
      cursor += 1
    }

    const nameStart = cursor
    while (cursor < len && /[a-z0-9:-]/i.test(html[cursor]!))
      cursor += 1

    if (cursor === nameStart) {
      out.push('&lt;')
      i = lt + 1
      continue
    }

    const nextCh = html[cursor]
    if (nextCh !== undefined && nextCh !== '>' && !/[\s/]/.test(nextCh)) {
      out.push('&lt;')
      i = lt + 1
      continue
    }

    const tagName = html.slice(nameStart, cursor).toLowerCase()
    const tagEnd = findTagEndIndex(html, cursor)
    if (tagEnd === -1) {
      // 未闭合标签/引号直至末尾：按 HTML5 eof-in-tag 丢弃残余未闭合片段
      break
    }

    const rawAttrPart = html.slice(cursor, tagEnd)
    const isSelfClosing = /\/\s*$/.test(rawAttrPart)
    i = tagEnd + 1

    if (!isClosing && RAWTEXT_DROP_TAGS.has(tagName)) {
      const closeAfter = findMatchingClosingTagEnd(html, tagName, i)
      if (closeAfter === -1)
        break
      i = closeAfter
      continue
    }

    if (!isClosing && CONTAINER_DROP_TAGS.has(tagName)) {
      if (!isSelfClosing) {
        const closeAfter = findMatchingClosingTagEnd(html, tagName, i)
        if (closeAfter !== -1)
          i = closeAfter
      }
      continue
    }

    if (!ALLOWED_RICH_TEXT_TAGS.has(tagName))
      continue

    if (isClosing) {
      if (!VOID_RICH_TEXT_TAGS.has(tagName))
        out.push(`</${tagName}>`)
      continue
    }

    const cleanAttrs = sanitizeAllowedTagAttributes(tagName, rawAttrPart)
    if (cleanAttrs === null)
      continue

    out.push(`<${tagName}${cleanAttrs}>`)
  }

  return out.join('')
}

/** 外部接口异常保留 HTTP 语义，不向页面透传内部错误内容。 */
export function storefrontFailure(error: unknown) {
  const failure = error as { statusCode?: number, response?: { status?: number } } | null
  const status = failure?.response?.status ?? failure?.statusCode
  const statusCode = status && status >= 400 && status <= 599 ? status : 503
  return {
    statusCode,
    statusMessage: statusCode === 404 ? 'Not Found' : statusCode === 429 ? 'Too Many Requests' : 'Storefront Request Failed',
  }
}
