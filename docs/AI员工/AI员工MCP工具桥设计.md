# AI 员工 MCP 工具桥设计

> 状态：实现中（2026-12-17）。
> 上游文档：[AI员工整体方案设计](./AI员工整体方案设计.md)（决策 2：工具桥走 MCP）、[阶段二执行平面与代码沙箱设计](./阶段二执行平面与代码沙箱设计.md)（子阶段拆分，本文档为子阶段 B）。

## 1. 背景与目标

阶段一自研 agent loop 的工具调用是进程内直调（`AiToolRegistry` 直接装配仓储与 Service），工具层没有标准化协议出口。整体方案决策 2 的既定路线是「TradeFlow 做 MCP server，dsh / 自研 loop 做 client」——协议标准化的目标是**换执行平面（harness）不换工具层**：将来任何支持 MCP 的客户端（dsh、Claude Code、Codex 或其他自研执行体）都能以同一契约接入站内工具。

子阶段 B 交付三件事：

| 交付物 | 内容 |
| --- | --- |
| MCP server 端点 | 站内工具以 MCP 协议标准化输出，按调用员工权限动态裁剪 |
| Skill 声明工具挂载 | 技能包可声明随挂工具，形成能力打包单元与工具目录协议 |
| 前端技能编辑联动 | 技能编辑器工具多选（目录来自 server，单一事实源） |

## 2. 架构与关键取舍

### 2.1 工具实现源唯一：registry 不动，新增协议输出层

```mermaid
flowchart LR
    subgraph W["worker 进程"]
        LOOP["agent loop<br/>（任务执行）"] --> REG
        LIGHT["轻对话直答<br/>（悬浮球单聊）"] --> REG
    end
    subgraph A["API 进程"]
        REG["AiToolRegistry<br/>（工具实现源：权限裁剪 + 实时重查 + 数据范围）"]
        MCP["McpService<br/>（协议层：JSON-RPC 分发 + 鉴权）"]
        EP["POST /api/ai/mcp"]
        MCP --> REG
        EP --> MCP
    end
    CLIENT["外部 MCP client<br/>（子阶段 C harness 等）"] --> EP
```

**取舍：loop 保持进程内直调，不改走 HTTP 自环 MCP client。** 理由：

1. 单一实现源已保证一致性——loop（worker 进程）与 MCP server（API 进程）运行的是同一份 `AiToolRegistry` 代码，权限裁剪、执行时实时重查、数据范围注入天然一致，不存在「两处实现漂移」问题；
2. HTTP 自环让 loop 新增对 API 进程可用性的网络依赖与跨进程鉴权凭据管理（服务账号登录态），而功能上无可观察的用户价值；
3. 「换 harness 不换工具层」的真正验证场景是子阶段 C：外部 harness 作为标准 MCP client 直连本端点（`tools/list` / `tools/call`），届时零改造承接。

同理，**不做 loop 消费外部 MCP server**（接第三方 MCP 工具源）：当前没有真实工具生态需求驱动（YAGNI），待有明确接入诉求再评估。

### 2.2 无状态单端点

MCP 2025-06-18 规范的 Streamable HTTP 传输允许无状态服务器。本端点**不建 session、不做 SSE 流式响应**：每次 `tools/list`、`tools/call` 都是独立请求、独立鉴权、实时权限裁剪——与「执行时实时校验，撤权即时生效」的既有语义天然一致。`initialize` 仅做协议版本协商与能力宣告。

## 3. MCP 协议契约

### 3.1 端点与鉴权

```
POST /api/ai/mcp
Authorization: Bearer <AI_MCP_TOKEN>     ← 内网共享令牌，恒时比对（timingSafeEqual）
X-AI-Worker-Id: <workerId>               ← 以哪个 AI 员工身份调用（必填）
X-AI-Task-Id: <taskId>                   ← 任务上下文（可选，run_script 需要）
Content-Type: application/json
```

- `@Public()` + `@SkipSignature()` 豁免全局 JWT 与签名守卫，端点自行鉴权；
- `AI_MCP_TOKEN` 未配置 → 端点整体 404（能力自动隐藏，与代码沙箱开关同一模式）；
- token 不匹配 → HTTP 401；`X-AI-Worker-Id` 缺失/员工不存在或停用 → HTTP 403。

### 3.2 身份与任务上下文

`X-AI-Worker-Id` 声明调用身份：服务端按该员工实时执行 `executionAccess`（本人 + 服务账号 + 专属角色 + 主人权限交集四重校验），工具清单与数据范围全部以此为准。**威胁模型**：token + workerId 同时泄漏即可以该员工身份调用查询工具；token 为内网共享密钥（与沙箱 `AI_SANDBOX_TOKEN` 同级），预期仅内网可达。升级路径（每员工独立 token / 短期签发 JWT）留待子阶段 C 接入外部 harness 时按部署形态决定。

`X-AI-Task-Id` 携带任务上下文：`run_script` 建审批单必须有任务归属（脚本审批卡挂在任务回放流上）；服务端校验任务存在且属于该员工。无任务上下文调用 `run_script` 返回可读错误（提示执行平面应携带任务标识）。

### 3.3 JSON-RPC 方法

| method | 请求 params | 响应 result |
| --- | --- | --- |
| `initialize` | `{ protocolVersion, clientInfo }` | `{ protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'tradeflow-ai-mcp', version } }` |
| `notifications/initialized` | —— | 202 空体（通知不应答） |
| `tools/list` | —— | `{ tools: [{ name, description, inputSchema }] }`（按员工权限裁剪） |
| `tools/call` | `{ name, arguments }` | `{ content: [{ type: 'text', text }], structuredContent, isError }` |

版本协商：客户端版本在支持列表（`2025-06-18`、`2025-03-26`）内 → 回显同版本；不支持 → 以服务器最新支持版响应（客户端自行决定是否继续）。

错误映射：JSON-RPC `-32601`（未知 method）、`-32602`（params 不合法 / 未知工具 / 员工校验失败）、`-32700`（JSON 解析失败）；数组批量请求不支持，返回 `-32600`。

### 3.4 tools/call 执行链与控制流约定

```
校验 token → 校验 workerId（executionAccess 实时） → [taskId 校验]
→ registry.authorized(workerId) 取裁剪后清单 → 定位工具（未知 → -32602）
→ tool.execute(args, ctx)（闭包内已含执行时实时重查 + 数据范围注入）
→ 结果映射 MCP content + structuredContent
```

- 工具正常返回 → `isError: false`，`structuredContent` = 工具结果对象；
- 工具抛普通异常 → `isError: true`，content 文本 = 错误消息；
- `run_script` 送审信号（`ScriptPendingApprovalError`）**不是错误**：返回 `isError: false` + `structuredContent.pendingApproval = true`——这是给外部执行平面的控制流约定：收到该标记意味着任务已冻结待主人审批，应停止本轮工具循环等待恢复（与本端点写任务事件流配合，主人在任务详情页决议）。

### 3.5 审计

- HTTP 层走既有访问日志中间件（方法 / 路径 / 状态 / 耗时）；
- `tools/call` 与 `tools/list` 由 service 用 `Logger` 留一行（workerId / tool / taskId）；
- 携带任务上下文的 `tools/call` 写任务事件流（`tool_call` / `tool_result`），任务回放页可见外部调用全程——与 loop 内调用同格式留档。

## 4. Skill 声明工具挂载

### 4.1 数据模型

`ai_skills` 新增列：

| 列 | 类型 | 语义 |
| --- | --- | --- |
| `tools` | `jsonb`，默认 `'[]'` | 随技能挂载的站内工具名数组（≤8，去重，白名单校验） |

白名单 = `AiToolRegistry.catalog()`（新增工具目录方法，name 与 `authorized` 的权限映射同源抽取）。**技能名与工具解耦校验**：未知工具名在保存侧拒绝（fail-fast，避免「配了但不生效」的静默失效）。

### 4.2 生效语义：声明不提权

**技能声明的工具不改变可见性判定**——工具可见仍由员工权限点交集（及 `run_script` 的代码执行开关门控）决定，挂载声明不绕过权限校验（权限同化红线：AI 员工权限 = 主人权限子集 ∩ 专属角色授权，任何配置通道不得突破）。

挂载声明在本阶段的实际价值：

1. **能力打包语义**：技能包完整描述自己的能力面（说明书 + 工具面），管理员按职责打包；
2. **prompt 提示**：agent loop 组装上下文时为每个启用技能追加「本技能预计使用工具：…」，模型规划工具调用更准；
3. **目录协议先行**：`catalog()` 与保存侧校验构成工具目录协议，子阶段 C 外部 MCP 工具接入时同一声明通道直接生效（外部工具无权限点映射，届时挂载即真实扩能力，本阶段先立通道）；
4. **演进候选**（不在本阶段）：员工卡「工具面」配置——权限点为资格上限、挂载为启用清单的收窄语义（见 §7 演进路线）。

### 4.3 接口增量

| 接口 | 变更 |
| --- | --- |
| `GET /api/ai/skills/tool-catalog` | 新增：工具目录（name / description / 所需权限点 code），供前端技能编辑器与校验 |
| `POST /api/ai/skills`、`PUT /api/ai/skills/:id` | DTO + `tools?: string[]`（≤8、去重、白名单） |
| 技能 VO | + `tools` 字段 |

## 5. 安全与威胁模型汇总

| 层 | 防什么 | 机制 |
| --- | --- | --- |
| 端点准入 | 外网直达、无 token 扫描 | 内网部署形态 + Bearer 恒时比对 + 未配置即 404 |
| 身份校验 | 冒用员工身份 | `executionAccess` 实时四重校验（本人/服务账号/专属角色/权限交集） |
| 权限裁剪 | 越权工具调用 | `authorized()` 声明侧裁剪 + 执行闭包内实时重查（撤权即时生效） |
| 数据范围 | 跨站点数据读取 | 工具执行注入主人数据范围上下文（既有机制） |
| 高危门控 | 危险脚本 | `run_script` 全文审批门禁不变，经 MCP 调用与 loop 内调用完全同路径 |
| 审计 | 事后追溯 | 访问日志 + service logger + 任务事件流留档 |

## 6. 数据与配置增量

- 迁移 `1798000000000-AddAiSkillTools`：`ai_skills.tools` jsonb；
- `server/.env.example` / `deploy/uat/server.env.example`：`AI_MCP_TOKEN`（缺省 = MCP 端点禁用）；
- `configuration.ts`：`ai.mcp.token`。

## 7. 演进路线（非本阶段）

| 里程碑 | 内容 |
| --- | --- |
| 子阶段 C | 外部 harness 作为 MCP client 接入本端点（任务上下文契约演练）；届时按需评估 loop 消费外部 MCP 工具源、每员工 token 升级 |
| 员工卡工具面配置 | 权限点为资格上限、显式挂载为启用清单（收窄语义，减少模型工具注意力分散） |
| MCP server 能力扩展 | resources / prompts 能力面按需补充 |

## 8. 测试与验收标准

1. `pnpm check` 全绿 ✅（server 单测含 MCP 协议层 19 项 + 后端 e2e 58 项全过，含 MCP 真链路 5 项）；
2. 单测：MCP 协议分发（握手 / 版本协商 / 未知方法 / 批量拒绝）、鉴权三态（未配置禁用 / 错 token 401 / 员工校验 403）、tools/list 权限裁剪、tools/call 执行与送审信号映射、技能 tools 白名单校验、loop 工具提示注入 ✅；
3. 后端 e2e：MCP 端点真链路（initialize → tools/list → tools/call 全流程 + 鉴权负向）✅；
4. 真机验收 ✅（见 §9）：curl 模拟外部 MCP client 全流程 + 派单任务上下文调用与事件流留档核验 + run_script 送审控制流。

## 9. 真机验收记录（2026-12-17，dev 环境 + 真实 PG 订单数据）

| 步骤 | 验证点 | 结果 |
| --- | --- | --- |
| 1 | initialize 握手：协商 `2025-06-18`、serverInfo / capabilities 回执、裸 JSON-RPC 体（不进统一包装） | ✅ |
| 2 | 错误令牌 HTTP 401 | ✅ |
| 3 | tools/list 按员工实时授权裁剪：仅订单查询权限的员工清单恰为 `['query_orders', 'report_result']`（其余查询工具被裁、未开代码执行无 run_script） | ✅ |
| 4 | tools/call query_orders 携带任务上下文：返回真库 4 笔订单（USD/EUR/JPY），数据范围注入生效 | ✅ |
| 5 | 任务事件流留档：tool_call / tool_result 两条（与 loop 内调用同格式） | ✅ |
| 6 | run_script 无任务上下文：`isError: true` + 明确指引「须由执行平面携带 X-AI-Task-Id 调用」 | ✅ |
| 7 | run_script 带任务上下文（RUNNING 任务）：`isError` 空 + `structuredContent.pendingApproval: true` 控制流标记 | ✅ |
| 8 | 送审落库闭环：任务 RUNNING→AWAITING_APPROVAL（3），审批单 kind=code_execution 含脚本全文，事件流含送审 system 事件 | ✅ |
| 9 | 技能随挂工具：create 带 tools 落库、detail 回读一致 | ✅ |
| 10 | 目录外工具名保存侧拒绝（HTTP 400 fail-fast） | ✅ |

补充说明：

- 步骤 7 前置：审批状态机拒绝为 DRAFT 任务建审批单（「当前任务状态不允许该操作」）——语义正确（审批单只挂执行态任务），验证时经 SQL 将任务推进至 RUNNING 后通过；子阶段 C harness 承接任务时任务已处执行态，该前置天然满足；
- 步骤 6 的执行前提是员工开启 `enableCodeExec`（权限门控先于上下文校验，无代码执行能力的员工清单中本无 run_script，同样返回「未知工具或无权调用」）。

## 修订记录

| 日期 | 修订 |
| --- | --- |
| 2026-12-17 | 首版：子阶段 B 设计与实现（MCP server 端点 / Skill 随挂工具声明 / 目录协议），真机验收通过 |
