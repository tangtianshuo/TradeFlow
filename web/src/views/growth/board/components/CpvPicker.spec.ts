import { enableAutoUnmount, mount } from '@vue/test-utils'
import ElementPlus, { ElCascader } from 'element-plus'
import { afterEach, expect, it } from 'vitest'

import { buildCpvTree } from '@/api/growth/board-cpv'

import CpvPicker from './CpvPicker.vue'

enableAutoUnmount(afterEach)

it('品类逐级展开，父子可独立选择，统计刷新后不重建目录', async () => {
  const entries = [
    { code: '24951210', parent: null, zh: '灭火器粉末', en: 'Fire-extinguisher powder' },
    { code: '35111300', parent: null, zh: '灭火器', en: 'Fire extinguishers' },
    { code: '35111320', parent: '35111300', zh: '便携式灭火器', en: 'Portable fire-extinguishers' },
  ]
  const wrapper = mount(CpvPicker, {
    props: { tree: buildCpvTree(entries, [], {}), codes: [], match: 'tree', fullscreen: true },
    global: { plugins: [ElementPlus] },
  })
  const picker = wrapper.getComponent(ElCascader)
  const options = picker.props('options')
  expect(options?.[1]?.children?.[0]?.value).toBe('35111320')
  expect(picker.props('props')).toMatchObject({ multiple: true, checkStrictly: true, emitPath: false })
  await wrapper.setProps({ tree: buildCpvTree(entries, [{ code: '35111320', source: 'DE', n: 12, latest: '2026-12-06' }], {}) })
  expect(picker.props('options')).toBe(options)
  await wrapper.get('.el-cascader__search-input').trigger('click')
  const panel = wrapper.get('.el-cascader-panel')
  await panel.findAll('.el-cascader-node')[1]!.trigger('click')
  expect(panel.findAll('.el-cascader-menu')).toHaveLength(2)
  const child = panel.findAll('.el-cascader-menu')[1]!.get('.el-cascader-node')
  expect(child.text()).toContain('便携式灭火器')
  expect(child.text()).toContain('12')
  await child.trigger('click')
  expect(wrapper.emitted('update:codes')?.at(-1)).toEqual([['35111320']])
})
