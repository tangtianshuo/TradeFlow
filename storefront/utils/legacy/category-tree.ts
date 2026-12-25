/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原站分类树与后代节点递归展开工具（适配 TradeFlow 字符串 UUID 主键，内置防环保护防止脏数据死循环）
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
    const visited = new Set<string>([node.id])
    let cursor = parent
    let hasCycle = false
    while (cursor) {
      if (visited.has(cursor.id)) {
        hasCycle = true
        break
      }
      visited.add(cursor.id)
      cursor = cursor.parentId === null ? undefined : nodes.get(cursor.parentId)
    }

    if (parent && !hasCycle)
      parent.children.push(node)
    else
      roots.push(node)
  }
  return roots
}

export function flattenCategories(
  nodes: LegacyCategoryNode[],
  depth = 0,
  visited = new Set<string>(),
): { category: LegacyCatalogCategory, depth: number }[] {
  const result: { category: LegacyCatalogCategory, depth: number }[] = []
  for (const category of nodes) {
    if (visited.has(category.id))
      continue
    visited.add(category.id)
    result.push(
      { category, depth },
      ...flattenCategories(category.children, depth + 1, visited),
    )
  }
  return result
}

export function categoryDescendants(
  nodes: LegacyCategoryNode[],
  slug: string,
  visited = new Set<string>(),
): LegacyCatalogCategory[] {
  for (const node of nodes) {
    if (visited.has(node.id))
      continue
    visited.add(node.id)
    if (node.slug === slug)
      return flattenCategories([node]).map(({ category }) => category)
    const descendants = categoryDescendants(node.children, slug, visited)
    if (descendants.length > 0)
      return descendants
  }
  return []
}
