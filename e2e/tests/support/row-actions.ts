// 行内操作按钮支撑件：适配 N1Table 操作列按钮动态收纳（RowActions，表格组件设计 §8）。
// 按钮直接可见时原位交互；被收纳时先点「更多操作」展开 popover 再交互——用例无需感知当前
// 收纳态（用户管理 / 通道抽屉的列宽与按钮总宽仅差 1~2px，字体环境微变即翻转收纳）。
// vxe 4.22+ 对主表格的 fixed 列 cell 恒定注入 visibility:hidden（占位不渲染交互区），
// 可点按钮实际位于 fixed-right 克隆表格的同行（与主行按序一一对应）——主行定位不到时
// 自动映射克隆行完成交互，用例仍以含业务文本的主行（filter hasText 唯一可命中）作入参。
// 限于普通行内按钮：el-dropdown 触发器（应用页「更多」）收纳进 popover 后的展开交互
// 未经验证，仍由用例原位点击（应用页 200px 当前三按钮全可见不收纳）
import type { Locator, Page } from '@playwright/test'

/** 收纳 popover 的隐藏按钮列表（全局唯一，teleport 至 body） */
function popList(page: Page): Locator {
  return page.locator('.n1-row-actions-pop__list')
}

/**
 * 定位与主行对应的 fixed-right 克隆行（vxe 主行 / 克隆行按同一数据同序渲染，一一对应）。
 * 克隆行查找限定在行所属表格内（页面上可能同时存在主表与抽屉 / 弹窗内的多个表格）。
 * 表格无 fixed 列或克隆行缺失时返回 null，调用方回退主行定位
 */
async function cloneRowOf(_page: Page, row: Locator): Promise<Locator | null> {
  const index = await row.evaluate((el) => {
    const parent = el.parentElement
    return parent ? Array.from(parent.children).indexOf(el) : -1
  }).catch(() => -1)
  if (index < 0)
    return null
  const tableRoot = row.locator('xpath=ancestor::div[contains(@class,"vxe-table")]').first()
  const cloneRow = tableRoot.locator('.vxe-table--fixed-right-wrapper .vxe-body--row').nth(index)
  if (await cloneRow.count() === 0)
    return null
  return cloneRow
}

/**
 * 定位行内操作按钮（不点击，供 disabled 等状态断言）：
 * 直接可见返回行内定位器；被收纳则先展开「更多操作」返回 popover 内定位器。
 * 主行按钮不可见（vxe fixed 列占位机制）时自动落到 fixed-right 克隆行定位
 */
export async function rowActionButton(page: Page, row: Locator, name: string): Promise<Locator> {
  // 两个候选行：vxe fixed 克隆行（可交互区，优先）+ 用例传入的主行（无 fixed 列表格的回退）。
  // 主行按钮被 vxe 注入 visibility:hidden，getByRole 默认排除 hidden 元素，故克隆行须在前
  const cloneRow = await cloneRowOf(page, row)
  const candidates = cloneRow ? [cloneRow, row] : [row]
  for (const candidate of candidates) {
    const direct = candidate.getByRole('button', { name, exact: true })
    const more = candidate.getByRole('button', { name: '更多操作' })
    // 先等行渲染定型再判定：目标按钮直见、或被收纳时外壳出「更多操作」，二者必居其一。
    // 不等就判 isVisible 会把「行未渲染」（goto 后表格数据异步加载）误判为「被收纳」
    await direct.or(more).first().waitFor({ state: 'attached' })
    if (await direct.isVisible()) {
      return direct
    }
    if (await more.isVisible()) {
      await more.click()
      const inPop = popList(page).getByRole('button', { name, exact: true })
      await inPop.waitFor({ state: 'visible' })
      return inPop
    }
    // 该行既无直见按钮也无「更多」外壳（如主行的 fixed 列占位）→ 尝试下一候选行
  }
  // 理论不可达：主行 + 克隆行必有其一渲染出按钮或收纳外壳
  throw new Error(`行内操作按钮「${name}」在主行与克隆行均未渲染`)
}

/** 点击行内操作按钮（收纳感知 + vxe fixed 克隆行适配） */
export async function clickRowAction(page: Page, row: Locator, name: string): Promise<void> {
  await (await rowActionButton(page, row, name)).click()
}
