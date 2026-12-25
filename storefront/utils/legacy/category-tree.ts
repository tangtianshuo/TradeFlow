/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原站分类树与后代节点递归展开工具（适配 TradeFlow 字符串 UUID 主键）
 */

export interface LegacyCatalogCategory {
  id: string
  slug: string
  name: string
  parentId: string | null
}

export type LegacyCategoryNode = LegacyCatalogCategory & {
  children: LegacyCategoryNode[]
}

export function categoryTree(categories: LegacyCatalogCategory[]): LegacyCategoryNode[] {
  const nodes = new Map(
    categories.map(category => [category.id, { ...category, children: [] } as LegacyCategoryNode]),
  )
  const roots: LegacyCategoryNode[] = []
  for (const node of nodes.values()) {
    const parent = node.parentId === null ? undefined : nodes.get(node.parentId)
    if (parent)
      parent.children.push(node)
    else
      roots.push(node)
  }
  return roots
}

export function flattenCategories(
  nodes: LegacyCategoryNode[],
  depth = 0,
): { category: LegacyCatalogCategory, depth: number }[] {
  return nodes.flatMap(category => [
    { category, depth },
    ...flattenCategories(category.children, depth + 1),
  ])
}

export function categoryDescendants(
  nodes: LegacyCategoryNode[],
  slug: string,
): LegacyCatalogCategory[] {
  for (const node of nodes) {
    if (node.slug === slug)
      return flattenCategories([node]).map(({ category }) => category)
    const descendants = categoryDescendants(node.children, slug)
    if (descendants.length > 0)
      return descendants
  }
  return []
}
