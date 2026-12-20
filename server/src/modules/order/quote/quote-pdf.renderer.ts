/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 中英文双语报价单 / 形式发票（PI）PDF 渲染器：pdfkit 渲染为 Buffer，CJK 字体缺失时降级净化
 */
import { Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'

/**
 * pdfkit 0.21 在 Jest CJS 装配期无法静态加载（ESM 语法的主入口），
 * 统一经 render() 内延迟加载：单测全程 mock 渲染器，生产侧由 Node 22 require(esm) 承载。
 */

function loadPdfDocument(): typeof import('pdfkit') {
  return createRequire(__filename)('pdfkit') as typeof import('pdfkit')
}

/** 渲染输入：报价头信息与成交行 */
export interface QuotePdfRenderInput {
  docKind: 'QUOTE' | 'PI'
  templateLang: 'bilingual' | 'en' | 'zh'
  quoteGroupNo: string
  versionNo: number
  issueDate: Date
  validUntil: Date | null
  incoterm: string
  namedPlace: string
  paymentTerms: string
  leadTimeDays: number
  currency: string
  freightAmount: number
  sampleFee: number
  totalAmount: number
  buyerCompanyName: string | null
  ownerName: string | null
  items: {
    lineNo: number
    skuCode: string | null
    itemName: string
    quantity: number
    unit: string
    unitPrice: number
    lineAmount: number
  }[]
}

/** 候选 CJK 字体路径（覆盖 macOS / 常见 Linux 发行版，可经 ORDER_PDF_CJK_FONT 环境变量覆盖） */
const CJK_FONT_CANDIDATES = [
  '/System/Library/Fonts/STHeiti Light.ttc',
  '/System/Library/Fonts/PingFang.ttc',
  '/System/Library/Fonts/Hiragino Sans GB.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
  '/usr/share/fonts/wqy-zenhei/wqy-zenhei.ttc',
]

/**
 * 解析可用的 CJK 字体路径：优先环境变量指定，其次候选路径探测；
 * 全部缺失时返回 null（渲染器降级为 WinAnsi 净化模式，中文以近似占位呈现）。
 */
export function resolveCjkFontPath(envFontPath?: string | null): string | null {
  const candidates = envFontPath?.trim() ? [envFontPath.trim(), ...CJK_FONT_CANDIDATES] : CJK_FONT_CANDIDATES
  return candidates.find(path => existsSync(path)) ?? null
}

/**
 * 内置 Helvetica 仅支持 WinAnsi 编码：无 CJK 字体时将超出 Latin-1 的字符
 * 替换为「?」，避免 pdfkit 直接抛 encode 异常导致导出失败。
 */
export function sanitizePdfText(text: string): string {
  return [...text].map(char => (char.codePointAt(0)! <= 0xff ? char : '?')).join('')
}

@Injectable()
export class QuotePdfRenderer {
  /**
   * 渲染双语报价 / PI 并返回 Buffer 与 SHA-256 校验值。
   * 有 CJK 字体时输出完整中文；缺失时降级为英文标签 + 净化文本，保证导出永不失败。
   */
  async render(input: QuotePdfRenderInput, envFontPath?: string | null): Promise<{ buffer: Buffer, sha256: string }> {
    const fontPath = resolveCjkFontPath(envFontPath ?? process.env.ORDER_PDF_CJK_FONT)
    const t = (en: string, zh: string): string => this.pickLabel(input.templateLang, en, zh, fontPath !== null)
    const write = (text: string): string => (fontPath ? text : sanitizePdfText(text))

    const doc = new (loadPdfDocument())({
      size: 'A4',
      margin: 40,
      bufferPages: true,
    })
    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    const done = new Promise<void>((resolve) => {
      doc.on('end', () => resolve())
    })

    if (fontPath) {
      // TTC 集合需要指定 PostScript 字体名，否则 PDFKit 无法建立字形子集。
      const families: Record<string, string> = {
        'STHeiti Light.ttc': 'STHeitiSC-Light',
        'PingFang.ttc': 'PingFangSC-Regular',
        'Hiragino Sans GB.ttc': 'HiraginoSansGB-W3',
        'NotoSansCJK-Regular.ttc': 'NotoSansCJKsc-Regular',
        'wqy-zenhei.ttc': 'WenQuanYiZenHei',
      }
      const family = process.env.ORDER_PDF_CJK_FAMILY ?? families[fontPath.split('/').pop()!]
      if (family)doc.font(fontPath, family)
      else doc.font(fontPath)
    }

    const titleEn = input.docKind === 'PI' ? 'PROFORMA INVOICE' : 'SALES QUOTATION'
    const titleZh = input.docKind === 'PI' ? '形式发票' : '报价单'
    doc.fillColor('#105c57').fontSize(18).text(write(`${t(titleEn, titleZh)}`), { align: 'center' })
    doc.moveDown(0.5)

    doc.fillColor('#223342').fontSize(10)
    const headerRows: [string, string][] = [
      [t('Quote No.', '报价编号'), `${input.quoteGroupNo}  v${input.versionNo}`],
      [t('Issue Date', '出具日期'), this.formatDate(input.issueDate)],
      [t('Valid Until', '有效期至'), input.validUntil ? this.formatDate(input.validUntil) : '-'],
      [t('Incoterm', '贸易术语'), `${input.incoterm} ${input.namedPlace}`.trim()],
      [t('Payment Terms', '付款条款'), input.paymentTerms || '-'],
      [t('Lead Time', '交货周期'), `${input.leadTimeDays} ${t('days', '天')}`],
      [t('Buyer', '买方'), input.buyerCompanyName ?? '-'],
      [t('Sales', '销售负责人'), input.ownerName ?? '-'],
    ]
    for (const [label, value] of headerRows) {
      doc.text(write(`${label}: ${value}`))
    }

    doc.moveDown(1)
    this.renderItemsTable(doc, input, write, t)

    doc.moveDown(1)
    const money = (n: number): string => `${input.currency} ${n.toFixed(2)}`
    doc.text(write(`${t('Freight', '运费')}: ${money(input.freightAmount)}`))
    doc.text(write(`${t('Sample Fee', '打样费')}: ${money(input.sampleFee)}`))
    doc.fontSize(12).text(write(`${t('Total Amount', '合计金额')}: ${money(input.totalAmount)}`))
    doc.fontSize(10)
    doc.moveDown(1.5)
    doc.fillColor('gray').text(
      write(t('Please reference the document number in your reply.', '回复时请注明单据编号。')),
      { align: 'center' },
    )
    doc.fillColor('black')

    doc.end()
    await done

    const buffer = Buffer.concat(chunks)
    return { buffer, sha256: createHash('sha256').update(buffer).digest('hex') }
  }

  /** 依据模板语言选择标签：双语输出 `EN / 中文`，纯中/英文各自单独输出 */
  private pickLabel(lang: string, en: string, zh: string, hasCjkFont: boolean): string {
    if (lang === 'en') {
      return en
    }
    if (lang === 'zh') {
      return hasCjkFont ? zh : en
    }
    return hasCjkFont ? `${en} / ${zh}` : en
  }

  private renderItemsTable(
    doc: typeof import('pdfkit'),
    input: QuotePdfRenderInput,
    write: (text: string) => string,
    t: (en: string, zh: string) => string,
  ): void {
    const columns: { label: string, width: number, align?: 'right' }[] = [
      { label: t('#', '行号'), width: 30 },
      { label: t('SKU/OEM', '型号'), width: 90 },
      { label: t('Item Name', '品名'), width: 130 },
      { label: t('Qty', '数量'), width: 60, align: 'right' },
      { label: t('Unit', '单位'), width: 45 },
      { label: t('Unit Price', '单价'), width: 75, align: 'right' },
      { label: t('Amount', '金额'), width: 80, align: 'right' },
    ]

    doc.fontSize(9)
    const draw = (cells: string[], header = false) => {
      const height = Math.max(...cells.map((cell, i) => doc.heightOfString(write(cell), { width: columns[i].width - 8 }))) + 16
      if (doc.y + height > doc.page.height - doc.page.margins.bottom) {
        doc.addPage()
        if (!header)draw(columns.map(c => c.label), true)
      }
      let x = doc.page.margins.left
      const y = doc.y
      const width = columns.reduce((sum, c) => sum + c.width, 0)
      if (header)doc.rect(x, y, width, height).fill('#105c57')
      doc.fillColor(header ? 'white' : '#223342')
      cells.forEach((cell, i) => {
        const col = columns[i]
        doc.text(write(cell), x + 4, y + 7, { width: col.width - 8, align: col.align ?? 'left' })
        x += col.width
      })
      doc.x = doc.page.margins.left
      doc.y = y + height
      doc.moveTo(doc.x, doc.y).lineTo(x, doc.y).stroke('#d9e4e3')
    }
    draw(columns.map(c => c.label), true)
    for (const item of input.items)draw([String(item.lineNo), item.skuCode ?? 'OEM', item.itemName, String(item.quantity), item.unit, item.unitPrice.toFixed(4), item.lineAmount.toFixed(2)])
    if (doc.y + 145 > doc.page.height - doc.page.margins.bottom)doc.addPage()
  }

  private formatDate(date: Date): string {
    return date.toISOString().slice(0, 10)
  }
}
