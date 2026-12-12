/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 页面区块内容多语言解析辅助函数，避免各区块组件重复提取逻辑
 */

import type { StorefrontLocale, StorefrontPageBlock } from '~/types/storefront'

export function resolveBlockContent(
  block: StorefrontPageBlock,
  locale: StorefrontLocale,
): Record<string, unknown> {
  if (block.content && typeof block.content === 'object' && Object.keys(block.content).length > 0) {
    return block.content
  }
  if (block.contentI18n && typeof block.contentI18n === 'object') {
    return (
      block.contentI18n[locale]
      ?? block.contentI18n.en
      ?? block.contentI18n['zh-CN']
      ?? Object.values(block.contentI18n)[0]
      ?? {}
    )
  }
  return {}
}
