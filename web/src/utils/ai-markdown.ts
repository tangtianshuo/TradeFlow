/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 零重依赖、防 XSS 的轻量 GFM Markdown 安全渲染器（先全量 HTML 实体转义，再受控解析代码块/表格/标题/列表/引用/行内语法）
 */

/** 全量 HTML 实体转义，阻断任意原始标签与属性闭合注入 */
export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 校验并净化超链接地址：仅放行 http:// 与 https://，并剔除转义引号/尖括号截断尾缀 */
function sanitizeHttpUrl(escapedUrl: string): { url: string, trailing: string } | null {
  if (!/^https?:\/\//i.test(escapedUrl))
    return null

  // 遇到 HTML 转义边界（&quot; / &#39; / &lt; / &gt;）立即截断，将边界及后续字符归还正文
  const entityBoundary = /(&quot;|&#39;|&lt;|&gt;)/.exec(escapedUrl)
  let candidate = entityBoundary ? escapedUrl.slice(0, entityBoundary.index) : escapedUrl
  let trailing = entityBoundary ? escapedUrl.slice(entityBoundary.index) : ''

  // 剥离末尾常见标点（兼顾配对括号 URL）
  while (candidate.length > 8) {
    const last = candidate[candidate.length - 1]
    if (last && /[.,;:!?\]}]/.test(last)) {
      trailing = last + trailing
      candidate = candidate.slice(0, -1)
      continue
    }
    if (last === ')') {
      const opens = (candidate.match(/\(/g) ?? []).length
      const closes = (candidate.match(/\)/g) ?? []).length
      if (closes > opens) {
        trailing = `)${trailing}`
        candidate = candidate.slice(0, -1)
        continue
      }
    }
    break
  }

  if (!/^https?:\/\/[^\s]+$/i.test(candidate))
    return null

  return { url: candidate, trailing }
}

/** 解析强调语法（加粗 **text**） */
function parseEmphasis(escapedText: string): string {
  return escapedText.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
}

/**
 * 解析单行（已 HTML 转义）内的行内元素：
 * 1. 行内代码 `code`（占位保护，内部不做加粗与链接识别）
 * 2. Markdown 链接 [label](https://...)
 * 3. 裸 http(s):// 链接（自动在中文标点/空白/HTML 实体边界停驻）
 * 4. 加粗 **bold**
 */
function parseInline(escapedLine: string): string {
  const placeholders: string[] = []
  const stash = (html: string): string => {
    const idx = placeholders.length
    placeholders.push(html)
    return `\u0000T${idx}\u0000`
  }

  // 1. 行内代码
  let text = escapedLine.replace(/`([^`\n]+)`/g, (_, code: string) => {
    return stash(`<code class="ai-md-inline-code">${code}</code>`)
  })

  // 2. Markdown 超链接 [label](url)
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, rawUrl: string) => {
    const clean = sanitizeHttpUrl(rawUrl)
    const renderedLabel = parseEmphasis(label)
    if (!clean)
      return renderedLabel
    const link = `<a class="ai-md-link" href="${clean.url}" target="_blank" rel="noopener noreferrer">${renderedLabel}</a>`
    return `${stash(link)}${clean.trailing}`
  })

  // 3. 裸 URL（避开已转成占位符的片段，并在空白与中日韩全角字符/标点前截断）
  text = text.replace(/(^|[^A-Za-z0-9/])(https?:\/\/[^\s\u0000\u3000-\u303F\uFF00-\uFFEF\u4E00-\u9FFF]+)/g, (full, prefix: string, rawUrl: string) => {
    const clean = sanitizeHttpUrl(rawUrl)
    if (!clean)
      return full
    const link = `<a class="ai-md-link" href="${clean.url}" target="_blank" rel="noopener noreferrer">${clean.url}</a>`
    return `${prefix}${stash(link)}${clean.trailing}`
  })

  // 4. 加粗
  text = parseEmphasis(text)

  // 5. 还原占位符
  return text.replace(/\u0000T(\d+)\u0000/g, (_, idxStr: string) => placeholders[Number(idxStr)] ?? '')
}

/** 判断是否为 GFM 表格对齐分隔行（如 | --- | :---: | ---: |） */
function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|') || !trimmed.includes('-'))
    return false
  const cells = splitTableRow(trimmed)
  if (cells.length === 0)
    return false
  return cells.every(cell => /^:?-{2,}:?$/.test(cell.trim()))
}

/** 切分 GFM 表格行单元格 */
function splitTableRow(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|'))
    trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|'))
    trimmed = trimmed.slice(0, -1)
  return trimmed.split('|').map(cell => cell.trim())
}

/** 解析表格列对齐属性 */
function parseTableAlignments(separatorLine: string): ('left' | 'center' | 'right' | null)[] {
  return splitTableRow(separatorLine).map((cell) => {
    const c = cell.trim()
    const left = c.startsWith(':')
    const right = c.endsWith(':')
    if (left && right)
      return 'center'
    if (right)
      return 'right'
    if (left)
      return 'left'
    return null
  })
}

function isBlockBoundary(lines: string[], index: number): boolean {
  const line = lines[index] ?? ''
  const trimmed = line.trim()
  if (trimmed === '')
    return true
  if (/^\s*```/.test(line))
    return true
  if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line))
    return true
  if (/^\s*#{1,4}\s+.+/.test(line))
    return true
  if (/^\s*&gt;\s?/.test(line))
    return true
  if (/^\s*[-*+]\s+.+/.test(line))
    return true
  if (/^\s*\d+\.\s+.+/.test(line))
    return true
  if (line.includes('|') && index + 1 < lines.length && isTableSeparatorLine(lines[index + 1] ?? ''))
    return true
  return false
}

/**
 * 将 Markdown 文本安全渲染为 HTML 字符串（零 XSS）
 */
export function renderSafeMarkdown(md: string): string {
  if (!md)
    return ''

  // 清除控制占位字符并全量 HTML 实体转义
  const escaped = escapeHtml(String(md).replace(/\u0000/g, '').replace(/\r\n?/g, '\n'))
  const lines = escaped.split('\n')
  const blocks: string[] = []

  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()

    // 空行
    if (trimmed === '') {
      i += 1
      continue
    }

    // 1. 围栏代码块 ```lang ... ```（支持流式输出中尚未闭合的代码块）
    const fenceMatch = /^\s*```([A-Za-z0-9_+-]*)\s*$/.exec(line)
    if (fenceMatch) {
      const lang = fenceMatch[1] || 'code'
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i] ?? '')) {
        codeLines.push(lines[i] ?? '')
        i += 1
      }
      if (i < lines.length)
        i += 1
      blocks.push(
        `<div class="ai-md-code-block" data-lang="${lang}">`
        + `<div class="ai-md-code-header"><span class="ai-md-code-lang">${lang}</span></div>`
        + `<pre class="ai-md-pre"><code>${codeLines.join('\n')}</code></pre>`
        + '</div>',
      )
      continue
    }

    // 2. GFM 表格
    if (line.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1] ?? '')) {
      const headers = splitTableRow(line)
      const aligns = parseTableAlignments(lines[i + 1] ?? '')
      i += 2
      const bodyRows: string[][] = []
      while (i < lines.length) {
        const rowLine = lines[i] ?? ''
        if (rowLine.trim() === '' || !rowLine.includes('|') || /^\s*```/.test(rowLine))
          break
        bodyRows.push(splitTableRow(rowLine))
        i += 1
      }
      const thHtml = headers
        .map((cell, colIdx) => {
          const align = aligns[colIdx]
          const style = align ? ` style="text-align:${align}"` : ''
          return `<th${style}>${parseInline(cell)}</th>`
        })
        .join('')
      const tbodyHtml = bodyRows
        .map((row) => {
          const tds = headers
            .map((_, colIdx) => {
              const align = aligns[colIdx]
              const style = align ? ` style="text-align:${align}"` : ''
              return `<td${style}>${parseInline(row[colIdx] ?? '')}</td>`
            })
            .join('')
          return `<tr>${tds}</tr>`
        })
        .join('')
      blocks.push(
        '<div class="ai-md-table-wrap"><table class="ai-md-table">'
        + `<thead><tr>${thHtml}</tr></thead>`
        + `<tbody>${tbodyHtml}</tbody>`
        + '</table></div>',
      )
      continue
    }

    // 3. 水平分割线
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      blocks.push('<hr class="ai-md-hr" />')
      i += 1
      continue
    }

    // 4. 标题 # ~ ####
    const headingMatch = /^\s*(#{1,4})\s+(.+?)\s*$/.exec(line)
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 1
      const content = headingMatch[2] ?? ''
      blocks.push(`<h${level} class="ai-md-h ai-md-h${level}">${parseInline(content)}</h${level}>`)
      i += 1
      continue
    }

    // 5. 引用块 >
    if (/^\s*&gt;\s?/.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^\s*&gt;\s?/.test(lines[i] ?? '')) {
        quoteLines.push(parseInline((lines[i] ?? '').replace(/^\s*&gt;\s?/, '')))
        i += 1
      }
      blocks.push(`<blockquote class="ai-md-quote">${quoteLines.join('<br />')}</blockquote>`)
      continue
    }

    // 6. 无序列表
    if (/^\s*[-*+]\s+.+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*+]\s+.+/.test(lines[i] ?? '')) {
        const itemText = (lines[i] ?? '').replace(/^\s*[-*+]\s+/, '')
        items.push(`<li>${parseInline(itemText)}</li>`)
        i += 1
      }
      blocks.push(`<ul class="ai-md-list ai-md-ul">${items.join('')}</ul>`)
      continue
    }

    // 7. 有序列表
    if (/^\s*\d+\.\s+.+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+\.\s+.+/.test(lines[i] ?? '')) {
        const itemText = (lines[i] ?? '').replace(/^\s*\d+\.\s+/, '')
        items.push(`<li>${parseInline(itemText)}</li>`)
        i += 1
      }
      blocks.push(`<ol class="ai-md-list ai-md-ol">${items.join('')}</ol>`)
      continue
    }

    // 8. 普通段落（连续非块边界行合并，换行转 <br />）
    const paraLines: string[] = []
    while (i < lines.length && !isBlockBoundary(lines, i)) {
      paraLines.push(parseInline(lines[i] ?? ''))
      i += 1
    }
    blocks.push(`<p class="ai-md-p">${paraLines.join('<br />')}</p>`)
  }

  return blocks.join('')
}
