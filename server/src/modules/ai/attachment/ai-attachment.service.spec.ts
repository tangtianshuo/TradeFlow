import { afterEach, beforeEach, describe, expect, it } from '@jest/globals'
import { Workbook } from 'exceljs'
import { deflateSync } from 'node:zlib'

import { AiAttachmentService, toPersistedAttachmentMeta } from './ai-attachment.service'

const OWNER_A = '00000000-0000-4000-8000-000000000001'
const OWNER_B = '00000000-0000-4000-8000-000000000002'

/** 构造最小合法 PNG Buffer（含自定义宽高与载荷字节数） */
function buildMockPng(width: number, height: number, extraPayloadBytes = 16): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
  const ihdrLen = Buffer.alloc(4)
  ihdrLen.writeUInt32BE(13, 0)
  const ihdrType = Buffer.from('IHDR', 'ascii')
  const ihdrData = Buffer.alloc(13)
  ihdrData.writeUInt32BE(width, 0)
  ihdrData.writeUInt32BE(height, 4)
  ihdrData[8] = 8 // bit depth
  ihdrData[9] = 6 // RGBA
  const crcPlaceholder = Buffer.alloc(4)
  const payload = Buffer.alloc(extraPayloadBytes, 0xAB)
  return Buffer.concat([signature, ihdrLen, ihdrType, ihdrData, crcPlaceholder, payload])
}

describe('AiAttachmentService（多模态文件上传解析与租户隔离缓存）', () => {
  let service: AiAttachmentService

  beforeEach(() => {
    service = new AiAttachmentService()
  })

  afterEach(() => {
    service.onModuleDestroy()
  })

  it('应解析带 UTF-8 BOM 的 CSV 表格，提取表头、行数、previewRows 与 Markdown 文本', async () => {
    const csvContent = '\uFEFFspuCode,nameEn,nameZh,capacity\nSPU-450A,Vacuum Flask,保温杯,450 mL\nSPU-600B,Travel Mug,随行杯,600 mL\n'
    const buf = Buffer.from(csvContent, 'utf8')

    const vo = await service.parse(
      {
        originalname: 'products.csv',
        mimetype: 'text/csv',
        size: buf.length,
        buffer: buf,
      },
      OWNER_A,
    )

    expect(vo.kind).toBe('spreadsheet')
    expect(vo.columns).toEqual(['spuCode', 'nameEn', 'nameZh', 'capacity'])
    expect(vo.rowCount).toBe(2)
    expect(vo.previewRows).toHaveLength(2)
    expect(vo.previewRows?.[0]).toEqual({
      spuCode: 'SPU-450A',
      nameEn: 'Vacuum Flask',
      nameZh: '保温杯',
      capacity: '450 mL',
    })

    const [cached] = service.resolveForOwner([vo.id], OWNER_A)
    expect(cached.extractedText).toContain('| spuCode | nameEn | nameZh | capacity |')
    expect(cached.extractedText).toContain('| SPU-450A | Vacuum Flask | 保温杯 | 450 mL |')
  })

  it('应解析多工作表 XLSX 文件，提取 sheetNames、表头与前 5 行预览', async () => {
    const wb = new Workbook()
    const ws1 = wb.addWorksheet('保温杯规格')
    ws1.addRow(['SPU', '材质', '容量'])
    for (let i = 1; i <= 7; i++) {
      ws1.addRow([`SPU-00${i}`, '316 Stainless Steel', `${300 + i * 50} mL`])
    }
    const ws2 = wb.addWorksheet('配件清单')
    ws2.addRow(['配件编码', '说明'])
    ws2.addRow(['ACC-01', '硅胶杯套'])

    const arrayBuf = await wb.xlsx.writeBuffer()
    const buf = Buffer.from(arrayBuf)

    const vo = await service.parse(
      {
        originalname: 'specs.xlsx',
        mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: buf.length,
        buffer: buf,
      },
      OWNER_A,
    )

    expect(vo.kind).toBe('spreadsheet')
    expect(vo.sheetNames).toEqual(['保温杯规格', '配件清单'])
    expect(vo.columns).toEqual(['SPU', '材质', '容量'])
    expect(vo.rowCount).toBe(8)
    expect(vo.previewRows).toHaveLength(5)
    expect(vo.previewRows?.[0]).toMatchObject({ SPU: 'SPU-001', 材质: '316 Stainless Steel' })

    const [cached] = service.resolveForOwner([vo.id], OWNER_A)
    expect(cached.extractedText).toContain('### 工作表：保温杯规格')
    expect(cached.extractedText).toContain('### 工作表：配件清单')
  })

  it('应解析 FlateDecode 压缩流与 UTF-16BE 十六进制文本的 PDF 文档，并识别纯图版扫描件', async () => {
    // '保温杯' UTF-16BE: 4FDD 6E29 676F
    const streamSource = 'BT /F1 12 Tf 72 720 Td (Model: SPU-DRINK-500ml ) Tj <FEFF4FDD6E29676F> Tj T* [(Material: ) -200 (316 Stainless Steel)] TJ ET'
    const compressed = deflateSync(Buffer.from(streamSource, 'latin1'))
    const pdfHeader = Buffer.from(
      '%PDF-1.4\n1 0 obj << /Type /Pages /Count 2 >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n4 0 obj << /Filter /FlateDecode /Length '
      + String(compressed.length)
      + ' >>\nstream\r\n',
      'latin1',
    )
    const pdfFooter = Buffer.from('\r\nendstream\nendobj\n%%EOF', 'latin1')
    const pdfBuffer = Buffer.concat([pdfHeader, compressed, pdfFooter])

    const vo = await service.parse(
      {
        originalname: 'catalog.pdf',
        mimetype: 'application/pdf',
        size: pdfBuffer.length,
        buffer: pdfBuffer,
      },
      OWNER_A,
    )

    expect(vo.kind).toBe('pdf')
    expect(vo.pageCount).toBe(2)
    expect(vo.excerpt).toContain('SPU-DRINK-500ml')
    expect(vo.excerpt).toContain('保温杯')
    expect(vo.excerpt).toContain('Material: 316 Stainless Steel')

    // 扫描件/无文本流 PDF 提示校验
    const scannedPdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF', 'latin1')
    const scannedVo = await service.parse(
      {
        originalname: 'scan.pdf',
        mimetype: 'application/pdf',
        size: scannedPdf.length,
        buffer: scannedPdf,
      },
      OWNER_A,
    )
    expect(scannedVo.summary).toContain('检测到扫描件或纯图版 PDF')
    const [scannedCached] = service.resolveForOwner([scannedVo.id], OWNER_A)
    expect(scannedCached.extractedText).toContain('检测到扫描件或纯图版 PDF')
  })

  it('应校验 PNG 魔数、提取宽高，并对超 256KB 图片在落库元信息中剥离 previewDataUrl', async () => {
    const smallPng = buildMockPng(1280, 960, 64)
    const smallVo = await service.parse(
      {
        originalname: 'flask.png',
        mimetype: 'image/png',
        size: smallPng.length,
        buffer: smallPng,
      },
      OWNER_A,
    )

    expect(smallVo.kind).toBe('image')
    expect(smallVo.width).toBe(1280)
    expect(smallVo.height).toBe(960)
    expect(smallVo.previewDataUrl).toMatch(/^data:image\/png;base64,/)
    expect(toPersistedAttachmentMeta(smallVo).previewDataUrl).toBe(smallVo.previewDataUrl)

    // 大于 256KB 的图片：上传接口返回即时预览，落库脱敏剥离
    const mediumPng = buildMockPng(1920, 1080, 270 * 1024)
    const mediumVo = await service.parse(
      {
        originalname: 'hd.png',
        mimetype: 'image/png',
        size: mediumPng.length,
        buffer: mediumPng,
      },
      OWNER_A,
    )
    expect(mediumVo.previewDataUrl).toMatch(/^data:image\/png;base64,/)
    expect(toPersistedAttachmentMeta(mediumVo).previewDataUrl).toBeUndefined()

    // 超 4MB 图片拦截
    const hugePng = buildMockPng(4000, 3000, 4 * 1024 * 1024 + 100)
    await expect(
      service.parse(
        { originalname: 'huge.png', mimetype: 'image/png', size: hugePng.length, buffer: hugePng },
        OWNER_A,
      ),
    ).rejects.toThrow('图片附件大小不能超过 4MB')

    // 伪造扩展名但魔数不匹配拦截
    const fakePng = Buffer.from('not-an-image-payload', 'utf8')
    await expect(
      service.parse(
        { originalname: 'fake.png', mimetype: 'image/png', size: fakePng.length, buffer: fakePng },
        OWNER_A,
      ),
    ).rejects.toThrow('图片文件头校验失败')
  })

  it('应拦截非法扩展名并严格执行跨用户归属隔离', async () => {
    await expect(
      service.parse(
        {
          originalname: 'payload.exe',
          mimetype: 'application/octet-stream',
          size: 16,
          buffer: Buffer.from('MZ1234567890'),
        },
        OWNER_A,
      ),
    ).rejects.toThrow('不支持的文件格式')

    const docBuf = Buffer.from('# 产品说明\n- 容量：500mL', 'utf8')
    const docVo = await service.parse(
      { originalname: 'readme.md', mimetype: 'text/markdown', size: docBuf.length, buffer: docBuf },
      OWNER_A,
    )
    expect(docVo.kind).toBe('document')
    expect(service.resolveForOwner([docVo.id], OWNER_A)).toHaveLength(1)

    // 跨用户读取同一 attachmentId 必须拒绝
    expect(() => service.resolveForOwner([docVo.id], OWNER_B)).toThrow('附件已过期或不存在')
  })
})
