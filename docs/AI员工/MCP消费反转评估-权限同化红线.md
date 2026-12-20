# loop 消费外部 MCP 反转评估（权限同化红线）

> 对应批次：NovaDataHub《功能演进整体规划》C8（文档先行激活 YAGNI 口子，须过审再动工）｜创建 2026-12-20
> 结论先行：**同意放开「AI 员工消费外部 MCP」的口子，但权限同化红线不放开——员工权限 = 主人权限 ∩ 平台 scope，二者取交集，永不并集。**

## 1. 反转诉求

AI 员工（loop）此前工具面仅限内部系统（CRM / 获客中心 / 指挥）。C7 后平台暴露标准 MCP 五只读工具，AI 获客需要直接引用平台企业 / 流程数据——外部 MCP 消费由「回避」转「接入」。

## 2. 红线评估

| 红线 | 口径 | 评估 |
| --- | --- | --- |
| 挂载即扩能力 | 员工挂载 MCP 工具**不得**获得主人没有的能力 | 保持：员工可用工具 ⊆ 主人可用工具 |
| 权限同化 | 员工权限 = 主人权限 × 平台 appid scope **取交集** | **不放开并集口径**——并集即破防（低权限员工经 MCP 提权） |
| 凭据不可见 | `flow-internal` secret 经凭据保管库注入，对 AI 员工上下文不可见 | 保持：secret 只在 MCP 客户端进程，不进提示词 / 回放 / 日志 |
| 只读封顶 | 平台五工具只读（C7 白名单） | 保持：无写路径、无订阅（C7 顺延项随之不可用） |
| 数据直写 | 外部数据不得直写 CRM / 指挥工具 | 保持：平台数据只进证据 / 审核链（与 C4 互认口径一致） |

## 3. 双重裁剪实现口径

```mermaid
flowchart LR
    A[员工主人权限<br/>growth:prospect:*] --> C[可用工具裁剪<br/>主人 ∩ appid scope]
    B[平台 appid scope<br/>processes / companies / datasets] --> C
    C --> D[AiToolRegistry<br/>datahub_* 前缀只读映射]
```

- 工具命名 `datahub_search_processes` 等 `datahub_` 前缀，注册进 AiToolRegistry 时标注只读
- 挂载校验：员工主人缺少对应平台数据权限 → 该工具不注册（403 语义在注册期前置，不在调用期才拦）
- 调用记账：平台 `data_api_log` 与 TradeFlow AI 预算账本**双边各记一条**（同调用双账本对账口径，数字一致）

## 4. 回放与脱敏

- 任务回放流含工具调用记录（工具名 / 参数摘要 / 返回行数），**不含平台 secret 与 token 原文**
- 平台侧 `data_api_log` 的 `param_digest` / `token_fingerprint` 口径复用（C7 §5）

## 5. 过审前提

1. 本评估文档双仓评审通过（平台侧与 TradeFlow 侧各一节确认）
2. C4 交付物就位（datahub-client + 凭据保管库）——TradeFlow 仓当前未收口的获客开发完成后实施
