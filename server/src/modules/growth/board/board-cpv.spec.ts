import { describe, expect, it } from '@jest/globals'

import { cpvPatterns, normalizeCpv } from './board-cpv'

describe('CPV 归一及层级筛选', () => {
  it('剥离校验位，短码只归本级，保留前导零', () => {
    expect(normalizeCpv('03000000-1')).toBe('03000000')
    expect(normalizeCpv('35')).toBe('35000000')
    expect(normalizeCpv('331')).toBe('33100000')
    expect(normalizeCpv('35111300x')).toBeNull()
  })
  it('父子去重，保留两位大类中的零，精确模式保留子码', () => {
    const input = '35111300,35111320,35111320,30000000'
    expect(cpvPatterns(input, false)).toEqual(['351113%', '30%'])
    expect(cpvPatterns(input, true)).toEqual(['35111300', '35111320', '30000000'])
  })
})
