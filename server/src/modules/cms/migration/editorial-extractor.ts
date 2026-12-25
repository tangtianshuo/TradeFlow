/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 从旧站源码抽取硬编码的 SafetyBackpack 采购指南与 4 组双语 FAQ（8 个公开 URL），转换为标准 LegacyEditorialPageRecord
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type * as TsModule from 'typescript'

import { CMS_PAGE_TYPE } from '../cms.constants'
import type { LegacyEditorialPageRecord } from './bundle-schema'

interface RawGuideLocale {
  title: string
  description: string
  sections?: { title: string, body: string }[]
}

interface RawGuide {
  slug: string
  en: RawGuideLocale
  'zh-CN': RawGuideLocale
}

interface RawFaqQuestion {
  en: { question: string, answer: string }
  'zh-CN': { question: string, answer: string }
}

interface RawFaq {
  slug: string
  en: { title: string, description: string }
  'zh-CN': { title: string, description: string }
  questions?: RawFaqQuestion[]
}

function renderGuideSections(sections: { title: string, body: string }[] = []): string {
  return sections.map(s => `## ${s.title}\n\n${s.body}`).join('\n\n')
}

function renderFaqQuestions(questions: RawFaqQuestion[] = [], locale: 'en' | 'zh-CN'): string {
  return questions
    .map(q => `### ${q[locale].question}\n\n${q[locale].answer}`)
    .join('\n\n')
}

/** 将外部 ESM/TS 数据文件安全转译为 CJS 并在隔离作用域中求值，不受外部 package.json "type":"module" 限制 */
function loadTsDataModule(filePath: string): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ts = require('typescript') as typeof TsModule
  const source = readFileSync(filePath, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  })
  const modExports: Record<string, unknown> = {}
  const mod = { exports: modExports }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const fn = new Function('exports', 'module', outputText) as (
    exportsObj: Record<string, unknown>,
    moduleObj: { exports: Record<string, unknown> },
  ) => void
  fn(modExports, mod)
  return mod.exports
}

/** 从旧站 apps/platform/src/lib 目录抽取硬编码采购指南与双语 FAQ 页面 */
export function extractHardcodedEditorialPages(
  legacyLibDir: string,
  siteLegacyId: string,
): LegacyEditorialPageRecord[] {
  const pages: LegacyEditorialPageRecord[] = []
  let sortOrder = 100

  const guidesPath = path.join(legacyLibDir, 'procurement-guides.ts')
  if (existsSync(guidesPath)) {
    const mod = loadTsDataModule(guidesPath) as { procurementGuides?: RawGuide[] }
    for (const guide of mod.procurementGuides ?? []) {
      pages.push({
        legacyId: `guide:${guide.slug}`,
        siteLegacyId,
        slug: `/resources/${guide.slug}`,
        pageType: CMS_PAGE_TYPE.LANDING,
        titleI18n: { en: guide.en.title, 'zh-CN': guide['zh-CN'].title },
        seoI18n: {
          en: { title: guide.en.title, description: guide.en.description },
          'zh-CN': { title: guide['zh-CN'].title, description: guide['zh-CN'].description },
        },
        bodyI18n: {
          en: renderGuideSections(guide.en.sections),
          'zh-CN': renderGuideSections(guide['zh-CN'].sections),
        },
        sortOrder: sortOrder++,
      })
    }
  }

  const faqsPath = path.join(legacyLibDir, 'equipment-faqs.ts')
  if (existsSync(faqsPath)) {
    const mod = loadTsDataModule(faqsPath) as { equipmentFaqs?: RawFaq[] }
    for (const faq of mod.equipmentFaqs ?? []) {
      pages.push({
        legacyId: `faq:${faq.slug}`,
        siteLegacyId,
        slug: `/resources/${faq.slug}`,
        pageType: CMS_PAGE_TYPE.LANDING,
        titleI18n: { en: faq.en.title, 'zh-CN': faq['zh-CN'].title },
        seoI18n: {
          en: { title: faq.en.title, description: faq.en.description },
          'zh-CN': { title: faq['zh-CN'].title, description: faq['zh-CN'].description },
        },
        bodyI18n: {
          en: renderFaqQuestions(faq.questions, 'en'),
          'zh-CN': renderFaqQuestions(faq.questions, 'zh-CN'),
        },
        sortOrder: sortOrder++,
      })
    }
  }

  return pages
}
