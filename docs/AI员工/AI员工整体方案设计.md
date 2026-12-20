# AI 员工整体方案设计

> 基于 DeepSeek Harness（DSH）与 DeepSeek Computer Use 的「AI 员工」子系统整体方案。
> 本文档是 AI 员工模块的总设计（八步清单第 1 步产出），阶段推进中如实现偏离本文，先改文档再改代码。

## 1. 背景与目标

### 1.1 背景与定义

TradeFlow 是外贸一站式增长与经营平台，现有九大业务模块（pim / crm / mail / order / growth / cms / analytics / notification / system）覆盖站内经营闭环。本方案引入 **DeepSeek Harness（dsh）**——DeepSeek AI 于 2026-07 开源的插件化 agent 运行时（MIT，Node.js，Cordis 驱动，「一切皆插件」：模型适配器、工具注册表、会话日志、agent loop 均为可替换插件），以及 DeepSeek 官方 **Computer Use** 能力（V4-Flash-Vision 视觉模型 + 截图→动作循环），在 TradeFlow 中构建「**AI 员工**」子系统：

> AI 员工 = 具有平台身份、绑主授权、可长期承接任务的智能体。在站内以工具调用方式处理业务（询盘分诊、跟单催办），在站外以 computer use 方式操作第三方平台（国际站后台、1688、WhatsApp 等），全程受权限体系与审批门禁约束。

### 1.2 目标

1. AI 员工作为一等公民融入 n-1 底座：身份、权限、审计、操作日志**零新机制复用**；
2. 用户在管理后台即可派单、看过程（逐帧回放）、批动作，AI 干活透明可追责；
3. 对外不可逆动作（发送消息、下单、改价）必须人工审批，AI 起草、人拍板；
4. dsh 处于 developer preview（官方明示破坏性变更在途），集成边界必须保证**dsh 迭代不冲击业务代码**。

### 1.3 术语

| 术语 | 含义 |
| --- | --- |
| DSH / dsh | DeepSeek Harness，开源 agent 运行时（`@deepseek-ai/dsh`） |
| 控制平面 | TradeFlow server 内 `modules/ai`，管身份、任务、审批、预算、审计 |
| 执行平面 | agent loop 的载体：阶段一为 worker 进程内自研 loop，阶段二起为 dsh sidecar |
| 操作平面 | 站内工具（MCP server）与站外浏览器沙箱（Chromium） |
| 审批门禁 | 不可逆动作执行前冻结任务、等待主人批准的机制 |

## 2. 技术选型与结论

| 事项 | 选型 | 依据 |
| --- | --- | --- |
| 模型配置 | 复用增长运营 `growth_ai_provider`（baseUrl / 模型 / 加密 apiKey 落库管理） | 已有管理界面与密钥加密设施，员工卡 `model_provider_id` 可空 = 默认启用模型 |
| 模型 | DeepSeek API（V4.1 Flash 主力；视觉任务用 V4-Flash-Vision） | 国内直连无障碍（服务器在上海，Claude/OpenAI 直连不可行）；多模态 Agent 评测表现对标一线；官方 Computer Use 指南配套 |
| Agent 运行时 | 阶段一 worker 进程内自研最小 loop；阶段二起 dsh sidecar 容器 | dsh 为 developer preview，先立控制平面骨架再引入；dsh 有 MCP client + 模型适配器可换 + append-only 会话流，恰好构成集成接口 |
| 工具桥 | MCP（TradeFlow 做 MCP server，dsh / 自研 loop 做 client） | 协议标准化；工具集按 AI 员工权限动态裁剪；换 harness 不换工具层 |
| 站外操作 | Playwright + **chrome-headless-shell**（容器内无头） | 见下「浏览器基线结论」 |
| 部署形态 | 服务端沙箱（非用户本机桌面） | 已确认：AI 员工在服务器替用户操作站外网站 |

### 2.1 浏览器基线结论（Chromium，已评审）

评估过 ego-lite（citrolabs）类「AI Agent 专用浏览器」替代方案，结论：**不替换，维持 chrome-headless-shell**。理由：ego 的差异化在于「有头 + 继承宿主 Chrome 登录态 + 人机并行」，其前提（宿主浏览器、真人环境）在服务端容器内均不存在；且 ego 为 Chromium 内核 + 应用层，容器内需 Xvfb 虚拟显示，内存更重；其 skill 为 host-only 形态，非容器化部署形态。ego 验证的「本地共驾」思路（AI 驱动用户本机已登录浏览器）记入远期观察项，不在本方案范围。防御措施：computer use 工具插件只暴露窄接口（navigate / click / type / scroll / screenshot），不感知底层浏览器实现，后续可换 stealth 补丁、Camoufox 等实现。

## 3. 总体架构

四个平面，分工原则：**TradeFlow 管「谁、干什么、干到哪步要人签字」；执行平面管「怎么干成」；MCP server 管「能碰什么」；浏览器沙箱管「站外怎么碰」。**

```mermaid
flowchart TB
    UI["呈现平面 web/:5180<br/>AI 员工菜单：员工管理 / 任务列表 / 任务详情回放 / 审批"]

    subgraph control["控制平面 server/:3000 · modules/ai"]
        API[["ai REST 接口<br/>员工卡 / 任务 / 审批 / 凭据"]]
        REG["权限注册 · 预算频控 · 审计"]
        MCPS["MCP Server（站内工具）<br/>order.query / crm.lookup_customer / mail.draft_reply …"]
    end

    subgraph exec["执行平面（worker 进程 / dsh sidecar）"]
        LOOP["Agent Loop<br/>阶段一：自研最小循环（worker 内 Outbox handler）<br/>阶段二起：dsh 容器承接"]
    end

    subgraph action["操作平面"]
        DS["DeepSeek API<br/>V4.1 Flash / V4-Flash-Vision"]
        BR["浏览器沙箱容器（阶段三）<br/>Playwright + chrome-headless-shell"]
        EXT["站外平台<br/>国际站 / 亚马逊 / 1688 / WhatsApp"]
    end

    UI -->|REST| API
    API --> REG
    API -->|"派单 → Outbox 事件"| LOOP
    LOOP -->|"工具调用（按员工权限裁剪）"| MCPS
    MCPS -->|"Service 层执行"| REG
    LOOP & LOOP2[""] -->|"对话 / 视觉推理"| DS
    LOOP -->|"截图 → 动作循环"| BR
    BR --> EXT
```

### 3.1 执行触发链路（复用 PG Outbox）

AI 任务是分钟级长任务，**不进** `AsyncTaskQueue`（并发 4 / 队容 200，适合短任务，长任务会占死槽位）。触发与执行沿用现有 Outbox + worker 基建：

1. server 接口受理派单，`ai_task` 落库 + 写 Outbox 事件（同事务）；
2. worker 进程消费事件，拉起 agent loop（阶段一：`modules/ai` 导出的 Outbox handler，装配方式同 order 模块先例）；
3. loop 执行中把会话事件流回写 `ai_task_event`；遇不可逆动作挂起任务等审批（Outbox 天然支持挂起恢复）；
4. 完成后回写结果，触发下游通知（复用 notification 模块）。

## 4. 关键设计决策

### 决策 1：AI 员工是「一等公民身份」，不是聊天窗口

- `system_user` 增加 `is_ai` 布尔列（默认 false）：每个 AI 员工持有一条服务账号，**禁止走登录接口**（口令随机不可知 + 登录链路拒绝 is_ai 账号）；
- AI 调站内 API 走同一 JWT + 权限 Guard 链 → `AuditSubscriber` 记录的操作人即「AI 员工·××」，现有操作日志页直接可查；
- 失效机制免费复用：禁用 / 删除 AI 员工服务账号，其令牌经逐请求存在性校验**即时失效**；
- 「最后超管保护」「重置密码」等既有逻辑天然覆盖（AI 账号不可能是超管）；
- **授权约束（delegation）**：AI 员工的权限点 ⊆ 其主人的权限点集合，授予时校验；主人禁用 / 离职则其 AI 员工一并停用。
- **衔接实现（落地定稿）**：每张员工卡联动一个**专属角色**（`system_roles.code = ai_worker:<username>`，随卡自动维护、禁止手工分配），授权点经 `system_role_permission` 绑定——权限 Guard 链 / 菜单 / 操作日志全链路零改动，无需独立授权表。

### 决策 2：工具桥走 MCP，不自研 RPC

TradeFlow 实现 MCP server（随 `modules/ai` 提供，SSE 传输），把业务能力暴露为**受权限校验的工具**。工具实现内部仍走 Service 层，不绕过业务校验；同一 MCP server 按当前 AI 员工的权限点动态裁剪工具清单。dsh 破坏性变更被 sidecar 边界挡住；将来更换执行平面（dsh / Claude Code / Codex 均支持 MCP），工具层零改动。

阶段一工具清单（均为只读或草稿类，对外发送类必须经审批门禁）：

| 工具 | 能力 | 风险级 |
| --- | --- | --- |
| `order.query` / `order.detail` | 查订单与履约状态 | 只读 |
| `crm.lookup_customer` / `crm.history` | 查客户档案与往来历史 | 只读 |
| `pim.search_products` / `pim.detail` | 查商品与价格 | 只读 |
| `mail.draft_reply` | 起草邮件为**草稿**（不发送） | 草稿 |
| `mail.send` | 发送邮件 | 不可逆 → 审批 |
| `task.report` | 输出任务结论报告 | 写任务 |

### 决策 3：computer use 三重约束

1. **沙箱隔离**：headless Chromium 跑独立容器——不挂宿主文件系统、出口网络白名单、每平台会话隔离（独立 user-data-dir），Playwright trace + 视频全程留档；
2. **凭据保管库**：站外平台凭据 AES-GCM 加密落 `ai_credential`（密钥经 env 注入，独立于 DB 口令），注入浏览器时解密、API 永不回显明文；
3. **审批门禁**：动作分级——只读放行；**不可逆动作（发送消息 / 下单 / 改价 / 删改）冻结任务**，审批卡片展示「将执行的动作 + 当前页面截图」，批准后继续。AI 起草、人拍板。

prompt injection 防线：站外网页内容只以**截图（视觉）**进模型，不进可执行文本指令；工具调用白名单 + 审批门禁兜底。

### 决策 4：任务模型对齐 dsh 会话事件流

dsh 核心设计为 append-only session log（resume / fork / replay / Web UI 全基于单一事件流）。TradeFlow 侧完全对齐：`ai_task_event` 持久化每条会话事件（文本 / 工具调用 / 截图引用 / 动作），任务详情页即**可逐帧回放的工作录像**——既是用户体验（看 AI 干活），也是审计刚需（出问题追责到步）。

### 决策 5：触发三通道

- **手动派单**：任务列表「派单」；
- **定时**：调度器按 cron 生成任务（如每日 9 点汇总昨日询盘）；
- **事件驱动**：复用 PG Outbox——新询盘落库 → outbox 事件 → AI 员工自动领单起草回复（进审批队列，**不直接发客户**）。

## 5. 段位登记决定（八步清单第 0 步）

| 项 | 登记 |
| --- | --- |
| 模块注册名 / 权限前缀 | `ai:` |
| 表前缀 | `ai_` |
| 错误码模块段 | **011**（数值 `1100x00yyy`），子域划分见 §9 |
| 种子固定 id 段 | `…0901`~`…0999` |

同步动作：实现时在《统一响应与异常处理设计》段位表与本文档登记一致。

## 6. 数据模型

全部继承 `BaseEntity`（uuid 主键 + 审计列 + 软删），表名蛇形，唯一索引用部分唯一索引（`WHERE deleted_at IS NULL`）。

```mermaid
erDiagram
    system_user ||--o| ai_worker : "服务账号（is_ai=1）"
    system_user ||--o{ ai_worker : "主人绑定"
    ai_worker ||--o{ ai_task : "承接"
    ai_worker ||--o{ system_role_permission : "专属角色授权"
    ai_worker ||--o{ ai_credential : "持有"
    ai_task ||--o{ ai_task_event : "会话事件流"
    ai_task ||--o{ ai_approval : "不可逆动作审批"
```

| 表 | 关键列 | 说明 |
| --- | --- | --- |
| `ai_worker` | name / avatar / role_desc（职责描述）/ skills（技能清单）/ owner_user_id / user_id（服务账号）/ model_config / monthly_budget / status | 员工卡；主人权限上限校验在 service |
| `ai_task` | worker_id / title / goal（目标）/ status / trigger_type（manual / cron / event）/ biz_ref（来源业务单据）/ result_summary / token_input / token_output / cost | 任务单，状态机见 §7 |
| `ai_task_event` | task_id / seq / event_type（text / tool_call / screenshot / action / approval / error）/ payload / screenshot_ref | append-only 事件流，回放数据源 |
| `ai_approval` | task_id / action_snapshot（动作快照）/ screenshot_ref / status（pending / approved / rejected）/ approver_id / decided_at | 审批单 |
| `ai_credential` | worker_id / platform / encrypted_payload / key_version | 凭据保管库，永不回显明文 |
| （无独立授权表） | 授权经员工专属角色 `system_roles.code = ai_worker:<username>` + `system_role_permission` 承接 | 随员工卡自动维护，权限链零改动 |
| `system_user`（改） | + `is_ai boolean default false` | AI 服务账号标记，登录接口拒绝 is_ai |

## 7. 任务状态机

```mermaid
stateDiagram-v2
    [*] --> draft : 派单（手动 / 定时 / 事件）
    draft --> planning : worker 领取（Outbox）
    planning --> running : 计划就绪
    running --> running : 工具调用 / computer use 步进
    running --> awaiting_approval : 触达不可逆动作（冻结 + 快照）
    awaiting_approval --> running : 批准
    awaiting_approval --> cancelled : 拒绝
    running --> completed : 目标达成（产出报告）
    running --> failed : 预算超限 / 步数超限 / 异常
    draft --> cancelled : 撤单
    planning --> failed
    completed --> [*]
    failed --> [*]
    cancelled --> [*]
```

约束：`awaiting_approval` 超时（默认 24h）自动 `cancelled` 并通知主人；`running` 步数上限（默认 50 步）与预算上限兜底防失控。

## 8. computer use 执行与审批时序（阶段三）

```mermaid
sequenceDiagram
    participant T as ai_task（worker）
    participant L as Agent Loop
    participant B as 浏览器沙箱容器
    participant M as V4-Flash-Vision
    participant A as 审批人

    L->>B: 启动会话（注入凭据 / 白名单网络）
    L->>B: navigate(目标页)
    loop 步进循环（≤50 步）
        B->>L: 截图 + 页面元信息
        L->>M: 截图 + 任务上下文（Computer Use 指南格式）
        M-->>L: 动作（click / type / scroll / navigate）
        L->>B: 执行动作（trace 持续留档）
        L->>T: 事件回写 ai_task_event
    end
    L->>T: 触达不可逆动作 → awaiting_approval（快照 + 截图）
    A->>T: 审批卡片（动作 + 截图）→ 批准 / 拒绝
    T-->>L: 恢复执行
    L->>T: completed + trace / 视频归档
```

## 9. 权限点与错误码

### 9.1 权限点（`ai:` 前缀，三段冒号小写）

| 权限串 | 中文名 |
| --- | --- |
| `ai:worker:query` | AI 员工查询 |
| `ai:worker:save` | AI 员工新增编辑 |
| `ai:worker:delete` | AI 员工删除 |
| `ai:worker:grant` | AI 员工授权 |
| `ai:task:query` | AI 任务查询 |
| `ai:task:create` | AI 任务派单 |
| `ai:task:cancel` | AI 任务撤单 |
| `ai:approval:query` | AI 审批查询 |
| `ai:approval:handle` | AI 审批处理 |
| `ai:credential:manage` | AI 凭据管理 |

Controller 写接口一律挂权限 + `@OperateLog`；查询挂 query 权限；MCP 工具内部按 AI 员工被授予的权限点二次校验。

### 9.2 错误码（011 段，数值 `1100x00yyy`）

| 子域 | 段 | 示例 |
| --- | --- | --- |
| 员工卡 | 001（`1100100001`+） | 员工不存在 / 服务账号创建失败 / 授权越出主人权限 |
| 任务 | 002（`1100200001`+） | 任务不存在 / 状态机非法迁移 / 步数超限 / 预算超限 |
| 审批 | 003（`1100300001`+） | 审批单不存在 / 非待审状态 / 无权审批 |
| 凭据 | 004（`1100400001`+） | 凭据不存在 / 解密失败 / 平台重复 |
| 执行器 | 005（`1100500001`+） | 模型调用失败 / 浏览器沙箱不可用 / dsh sidecar 不可达 |

## 10. 接口清单（阶段一核心 REST，前缀 `/api/ai`）

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/ai/worker` | `ai:worker:query` | 员工卡分页 |
| POST / PUT / DELETE | `/ai/worker/:id?` | `ai:worker:save` / `ai:worker:delete` | 新建（联动建 is_ai 服务账号）/ 编辑 / 软删（联动停用账号） |
| POST | `/ai/worker/:id/grant` | `ai:worker:grant` | 批量授予权限点（校验 ⊆ 主人） |
| GET | `/ai/task` | `ai:task:query` | 任务分页（按员工 / 状态 / 触发源筛选） |
| POST | `/ai/task` | `ai:task:create` | 派单（落库 + Outbox 事件，同事务） |
| GET | `/ai/task/:id` | `ai:task:query` | 任务详情 + 事件流（回放） |
| POST | `/ai/task/:id/cancel` | `ai:task:cancel` | 撤单 |
| GET | `/ai/approval` | `ai:approval:query` | 待我审批列表 |
| POST | `/ai/approval/:id/handle` | `ai:approval:handle` | 批准 / 拒绝（写 `ai_approval` + Outbox 恢复事件） |
| POST | `/ai/credential` | `ai:credential:manage` | 凭据录入（加密落库，响应不含明文） |

任务事件实时推送（任务详情页回放）阶段一用轮询，阶段二升级 SSE；不单独建 WebSocket 通道。

## 11. 前端页面设计（web/src/views/ai/）

| 页面 | 路由 name（PascalCase） | 内容 |
| --- | --- | --- |
| 员工管理 | `AiWorker` | 员工卡列表（N1Table）+ 新建/编辑弹窗 + 权限授予弹窗（复用角色分配交互） |
| 任务中心 | `AiTask` | 任务列表（N1Table，状态 / 触发源 / 耗时 / 花费列）+ 派单弹窗 + 撤单 |
| 任务详情 | `AiTaskDetail`（hidden） | 左侧对话流 / 右侧步骤时间线；截图帧点击放大；审批卡片（动作 + 截图 + 批准拒绝按钮）；trace 下载 |
| 凭据管理 | `AiCredential` | 平台凭据录入（密码框只写不显）；列表仅显平台 / 归属 / 更新时间 |

路由挂 `meta.permission`（query 权限）；按钮 `v-hasPermi`；组件只消费 `--n1-*` token；权限点中文名登记 `utils/permission.ts` 的 `DOMAIN_LABELS`。

## 12. 部署形态与资源预算

生产为上海服务器 Docker Compose（postgres + RustFS + app / worker / storefront，2C/3.6G 内存，与 deskcommcrm 同机共存，内存敏感）。

| 阶段 | 新增容器 | 内存预算 | 现有机器可承载 |
| --- | --- | --- | --- |
| 一 | 无（loop 在 worker 进程内，外呼 DeepSeek API） | ~0（worker 内新增 handler） | ✅ |
| 二 | dsh sidecar（headless 模式） | ~512MB（mem_limit 硬限） | ⚠️ 需压缩其余角色 mem_limit 后评估，超限则升配 |
| 三 | 浏览器沙箱（chrome-headless-shell + Playwright） | ~768MB / 实例，**并发限 1** | ❌ 建议：浏览器沙箱独立机器部署，或先升配服务器 |

镜像构建沿用现有 npmmirror 构建参数；Playwright 浏览器下载配国内镜像源（`PLAYWRIGHT_DOWNLOAD_HOST`）；DeepSeek API 国内直连。dsh 镜像锁 digest 版本，升级走「替换执行平面」流程并回归全量用例。

## 13. 分阶段实施路线

| 阶段 | 范围 | 验收标准 |
| --- | --- | --- |
| 一：控制平面（不依赖 dsh） | `modules/ai` 骨架（八步清单全量）：段位登记、权限点、六表迁移（含 system_user.is_ai）、REST 接口、worker 内自研 agent loop（直调 DeepSeek API + 站内工具 + MCP server）、任务回放页、权限同化 | 「询盘分诊员」剧本走通：新询盘 → 自动起草回复草稿 → 主人审批 → 归档；`pnpm check` 全绿 + 真库迁移跑通 |
| 二：执行平面升级 dsh | dsh sidecar 容器化（headless）、MCP 工具桥接入、长程任务（多步规划 / 子 agent）由 dsh 承接；控制平面不动 | 同一剧本在 dsh 执行平面跑通；dsh 版本锁定；故障可回退阶段一 loop |
| 三：computer use | 浏览器沙箱容器、凭据保管库启用、审批门禁、trace 归档；试点一个平台**只读**场景（如国际站后台数据回填） | 只读任务全流程 + 一次审批门禁演练（人为注入不可逆动作验证冻结） |

先做纯读与站内草稿类（低风险高价值），对外发送类最后上。

## 14. 边界与不做清单

1. **不给 AI 员工任何直连数据库的工具**——站内能力一律经 MCP 工具走 Service 层校验；
2. 不做多租户隔离（当前单体部署形态）；
3. 不做用户本机桌面控制 / 本地共驾（ego 形态留观察项）；
4. 不承诺站外平台操作成功率——反爬不可控，试点从只读场景起步；
5. 不做模型微调与私有化部署（走官方 API）；
6. 阶段一不做 computer use（无浏览器依赖）；
7. 不为 AI 员工单独建 WebSocket 通道（轮询 / SSE 足够）。

## 15. 风险与对策

| 风险 | 等级 | 对策 |
| --- | --- | --- |
| dsh developer preview 破坏性变更 | 高 | 锁版本；sidecar 边界隔离；阶段一不依赖它，回退路径常在 |
| prompt injection（站外内容操纵 AI） | 高 | 站外内容只进截图不进文本指令；工具白名单；不可逆动作必审批 |
| 站外平台反爬检测 | 中 | 只读优先；headless=new + stealth 补丁备选；成功率不承诺 |
| 凭据泄漏 | 高 | AES-GCM 加密 + 密钥独立 + API 永不回显 + 审计全覆盖 |
| 服务器内存不足 | 中 | 分阶段引入容器；mem_limit 硬限；阶段三独立机器 / 升配 |
| 模型成本失控 | 中 | 员工卡月度预算 + 任务步数上限 + 超限熔断（V4-Flash 单价低，成本可控） |
| AI 误操作业务数据 | 高 | 工具分级 + 审批门禁 + 操作日志（AI 操作人可查）+ 任务可回放 |

## 16. 八步清单执行对照

| 步 | 内容 | 状态 |
| --- | --- | --- |
| 1 | 本设计文档（含段位登记） | ✅ 本文 |
| 2 | `modules/ai` 骨架 + `app.module.ts` 装配 | 阶段一 |
| 3 | `permissions.ts` 权限点登记（§9.1） | 阶段一 |
| 4 | `error-codes.ts` 011 段登记（§9.2，同步统一响应文档段位表） | 阶段一 |
| 5 | 六表实体 + 迁移（§6；种子：默认员工卡固定 id `…0901`） | 阶段一 |
| 6 | worker / task / approval / credential 四域后端 + Outbox handler | 阶段一 |
| 7 | 前端四页 + `router/modules/ai.ts` + 图标 / 域中文名登记 | 阶段一 |
| 8 | 单测（service 分支）+ e2e（装配 / 权限 / 审批闭环）+ 浏览器 e2e + `pnpm check` 全绿 + 文档回填（权限设计清单 / 统一段位表 / CLAUDE.md / docs 索引） | 阶段一 |

## 修订记录

| 日期 | 修订 |
| --- | --- |
| 2026-12-16 | 首版：整体方案定稿（技术选型含浏览器基线评审结论，Chromium 维持） |
| 2026-12-16 | 阶段一实现回填：授权表简化为专属角色 + role_permission（五表方案）；模型配置复用 growth_ai_provider；任务派发执行链落 Outbox handler（`ai.task.dispatch`） |
