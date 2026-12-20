import { describe,expect,it } from 'vitest'

import { estimate,rate,type Metrics } from './follow'

describe('获客成本与转化口径',()=>{
  it('无分母、零转化和正常百分比分开显示',()=>{
    expect(rate(0,0)).toBe('—')
    expect(rate(0,3)).toBe('0.0%')
    expect(rate(2,3)).toBe('66.7%')
  })
  it('各平台分别乘单价，未核账预留不入账，缺单价不当作零',()=>{
    const usage:Metrics['usage']=[{ source:'hunter',credits:1.5,unsettled:2 },{ source:'tavily',credits:2,unsettled:0 }]
    expect(estimate(usage,{ hunter:0.2 },1)).toBeNull()
    expect(estimate(usage,{ hunter:0.2,tavily:0.3 },1)).toBe(1.9)
    expect(estimate(usage,{ hunter:0,tavily:0 },0)).toBe(0)
  })
})
