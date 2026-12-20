# AI 助手悬浮球与群聊深化设计

> 在 AI 员工模块（阶段一已上线：员工卡 / 任务 / 审批 / 凭据 / 自研 agent loop）之上，构建全局悬浮球 + 群聊侧边栏交互形态：单聊 / 群聊、统一路由 Agent 派单、后台运行与实时气泡、Skill 能力系统。
> 本文档是该能力的总设计（实现偏离时先改本文档再改代码）；阶段一路线见 [AI员工整体方案设计](AI员工整体方案设计.md)。

## 1. 背景与目标

阶段一的任务操作路径是「任务中心列表页 → 派单弹窗 → 详情页」，交互重、入口深，不适合高频轻量协作。本设计将 AI 员工升级为**常驻协作形态**：

1. **悬浮球**：全局常驻、立体球体、可拖拽；任务运行时有状态环，事件发生时弹出气泡通知；
2. **侧边栏（群聊模式）**：点击悬浮球以动效展开为右侧浮动面板，IM 式会话——单聊 AI 员工、组建群聊，由**路由 Agent（调度员）**统一派单，结果汇总回对话框；
3. **后台运行**：侧边栏关闭后任务照常执行（现有 Outbox 异步架构天然支持），悬浮球气泡实时播报状态；
4. **Skill 系统**：员工可装载技能（结构化指令包），支持生成与安装，能力可持续扩展。

设计原则：**复用优先、边界清晰、动效服务信息**。任务执行、审批门禁、预算治理、事件回放全部沿用阶段一资产，本设计不重造执行内核，只新增「会话交互层 + 路由调度 + 实时通道 + 技能注入」。

## 2. 总体架构

```mermaid
flowchart TB
    subgraph web["呈现层（web :5180）"]
        ORB["悬浮球 AiFloatingOrb<br/>立体球体 · 状态环 · 角标 · 气泡"]
        PANEL["侧边栏 AiAssistantPanel<br/>会话列表 / 消息流 / 任务卡片 / 审批卡"]
        ORB <-->|"FLIP 展开/收起动效"| PANEL
    end

    subgraph sse["实时通道"]
        SSE["GET /api/ai/stream（SSE）<br/>message.created / task.changed / approval.pending"]
    end

    subgraph chat["会话域（modules/ai/chat/）"]
        CONV["会话 / 成员 / 消息"]
        ROUTER["路由 Agent（调度员）<br/>轻量 LLM 路由 → 派单 JSON"]
        LIGHT["轻对话直答<br/>（单聊，不建任务）"]
    end

    subgraph skill["技能域（modules/ai/skill/）"]
        SKILL["ai_skill 技能包<br/>instructions 注入 system prompt"]
        GEN["技能生成器<br/>LLM 起草 → 人工确认安装"]
    end

    subgraph exec["执行平面（阶段一资产，不动）"]
        TASK["ai_task 状态机 + Outbox 派发"]
        LOOP["agent loop（worker 进程）"]
        APPROVAL["审批门禁"]
    end

    PANEL -->|"发消息"| CONV
    CONV -->|"单聊轻对话"| LIGHT
    CONV -->|"群聊/明确任务"| ROUTER
    ROUTER -->|"派单（建 ai_task）"| TASK
    TASK --> LOOP
    TASK --> APPROVAL
    LOOP -.->|"注入技能"| SKILL
    GEN --> SKILL
    TASK -.->|"终态回贴消息"| CONV
    CONV --> SSE
    SSE --> ORB
    SSE --> PANEL
```

**职责边界**：会话域管「人怎么跟 AI 说话」；路由 Agent 管「话变成谁的活」；执行平面管「活怎么干成」（完全复用）；技能域管「员工会什么」；悬浮球/侧边栏管「人怎么看、怎么收到」。

## 3. 悬浮球与侧边栏交互设计

### 3.1 悬浮球视觉与状态

- **形态**：直径 56px 圆球，默认停靠右下角（距边 24px），可拖拽换位（pointer events + 视口边界约束 + 位置持久化 localStorage）；
- **立体感**（纯 CSS 三层构造，无贴图）：
  - 主体：品牌色径向渐变（`radial-gradient(circle at 30% 25%, 高光白 0→28%, 主色 45%→100%)`）；
  - 内阴影：底部环境反光（`inset 0 -8px 12px rgba(0,0,0,.28)`）；
  - 外投影：双层（近影清晰 + 远影大而淡），hover 抬升 2px 加深，active 压缩 96%；
- **状态机**：

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> running : 有任务 running / planning
    running --> idle : 全部任务终态
    idle --> attention : 有待审批 / 未读消息
    running --> attention : 待审批产生
    attention --> idle : 全部已读已批
```

| 状态 | 视觉 |
| --- | --- |
| `idle` | 静态球体，轻微呼吸光（box-shadow 亮度 4s 循环） |
| `running` | 外环 conic-gradient 旋转描边（1.6s linear infinite）+ 内核微光脉冲 |
| `attention` | 右上角角标（数字，红点底），球体一次弹跳（scale 1→1.12→1） |

### 3.2 展开与收起动效（FLIP）

- **展开（球 → 侧边栏）**：目标面板为右侧浮动玻璃拟态面板（宽 440px，高 `calc(100vh - 32px)`，右侧留 16px，`backdrop-filter: blur(20px)`，不挤压主布局）；
  1. 记录球体当前 rect 与面板目标 rect；
  2. 面板容器从球的 rect 出发：`transform: translate + scale` 过渡到目标 rect（360ms，`cubic-bezier(0.22, 1, 0.36, 1)` 弹性曲线）；
  3. 形变同步：`border-radius` 50% → 16px，球体高光渐变淡出、面板玻璃背景淡入（crossfade）；
  4. 内容入场：会话列表项、消息流按 40ms 步进 stagger（淡入 + 上移 8px）；
- **收起（侧边栏 → 球）**：反向 FLIP——消息流先淡出（120ms），面板收缩回球 rect（320ms），末端球体回弹（overshoot 8%），气泡恢复挂载；
- 实现为单组件双态（orb / panel 共享容器做 transform 动画），不依赖 View Transitions API（兼容性稳）。

### 3.3 气泡通知（后台运行的可感知层）

- 悬浮球上方弹出气泡卡片（宽 280px，带小尾巴，scale 0.9→1 弹入，4s 自动收起，多条按队列轮播，同任务事件防抖合并为一条「XX 任务进行中 · 第 N 步」）；
- 触发源（SSE 推送）：任务领取 / 开始执行 / 待审批 / 完成 / 失败 / 群聊新回复；
- 点击气泡 = 展开侧边栏并定位到对应会话（任务卡片消息高亮）。

## 4. 会话模型：单聊、群聊与路由 Agent

### 4.1 会话与消息类型

- **单聊**（user ↔ 1 worker）：轻对话场景——用户消息直接进**轻对话直答**（员工一轮 LLM + 只读工具，**不建任务**，token 计入员工用量统计）；用户表达明确执行意图（「帮我起草…」「跑一遍…」）时员工回复建议转派单（一键转派）；
- **群聊**（user + N workers，N ≥ 2）：干活场景——用户消息一律先经**路由 Agent** 决策派单；
- **消息类型**（`ai_message.content_type`）：

| 类型 | 发起方 | 展示 |
| --- | --- | --- |
| `text` | user / worker / router | 普通气泡 |
| `task_card` | system（派单产生） | 任务卡片：标题 + 实时状态徽标 + 步进摘要 + 「查看回放」入口（跳任务详情页） |
| `approval` | system（审批冻结时） | 审批卡片：产出快照 + 批准/拒绝按钮（聊天内直接决议，权限 `ai:approval:handle`） |
| `notice` | system | 系统通知（成员加入、员工停用等） |

### 4.2 路由 Agent（调度员）

- **形态**：一个内置特殊员工（「调度员」，系统预置、不可删除），持轻量模型配置；不是独立的执行引擎，而是「读群上下文 → 出派单 JSON」的一次 LLM 调用（结构化输出，附关键词/技能匹配的规则降级，模型不可用时可用）；
- **输入**：群内最近 N 条消息（含各员工回复摘要）+ 群成员员工卡（名称/职责/技能清单）+ 用户最新消息；
- **输出**（严格 JSON，校验失败走规则降级）：`{ assignees: [workerId], parallel: bool, title, goal, rationale }`——单人派单或多人并行；
- **派单动作**：按 `goal` 建 `ai_task`（复用现有状态机；`conversation_id` 回填任务来源），群内贴 `router` 派单通知 + 每个承接员工一张 `task_card`；
- **结果汇总**：任务终态（completed / awaiting_approval / failed）经 Outbox 事件回贴会话——completed 贴 worker 结果摘要消息 + task_card 更新状态；awaiting_approval 贴审批卡片；failed 贴错误摘要。

```mermaid
sequenceDiagram
    participant U as 用户（群聊输入框）
    participant C as 会话域
    participant R as 路由 Agent（调度员）
    participant T as ai_task / Outbox
    participant W as 员工 loop（worker 进程）
    participant A as 审批

    U->>C: 发送「整理这批询盘并起草回复」
    C->>R: 群上下文 + 成员卡 + 消息
    R-->>C: 派单 JSON（询盘分诊员 单人）
    C->>T: 建 ai_task（draft，conversation_id 回填）
    C->>U: router 派单通知 + task_card（执行中）
    T->>W: Outbox 派发 → loop 执行
    W-->>T: report_result（产出）
    T->>C: 终态事件 → 贴结果消息 + 卡片状态更新
    alt requireApproval
        T->>A: 冻结待审批
        C->>U: approval 卡片（聊天内批准/拒绝）
    end
```

- **@ 提及**：输入框支持 `@` 选成员强制指定承接人（路由直接采纳，跳过 LLM 决策）；`/skill` 斜杠命令快速查看/启用员工技能。

### 4.3 权限与计费边界

- 会话可见性：用户可见自己创建的会话；向会话添加员工时校验「员工 ⊆ 我的可授权员工」（delegation 语义复用）；
- 聊天接口挂新权限点（`ai:chat:query` / `ai:chat:send`），操作日志只记动作不记正文；
- 轻对话 token 记入 `ai_message`（worker 消息携带 usage），员工月度用量 = 任务花费 + 轻对话花费之和，预算熔断同样生效（轻对话超限返回提示而非静默失败）。

## 5. 实时通道与后台运行

- **后台运行无需新机制**：任务在 worker 进程异步执行（Outbox 架构），侧边栏/页面关闭均不影响——这一点是现有架构的天然属性，本设计只补「可感知」；
- **SSE 端点**：`GET /api/ai/stream`——鉴权采用一次性 ticket（`POST /api/ai/stream-ticket` 换 60s 短票，EventSource 以 `?ticket=` 连接，规避 EventSource 无法自定义 header）；
- **事件**：`message.created` / `task.status_changed` / `approval.pending` / `conversation.updated`，载荷只含 id 与摘要（详情拉取）；
- **实现**：NestJS SSE + 进程内事件总线（单机单体形态够用；多实例部署时升级 Redis pub/sub，接口不变）；
- **前端**：`assistant` store 持有 EventSource（登录态建立连接、登出断开、断线自动重连），驱动三处消费：悬浮球角标、气泡队列、侧边栏消息流实时插入。

## 6. Skill 系统

### 6.1 Skill 模型（第一版：Prompt 型技能）

- **定义**：技能 = 结构化指令包——`{ name, title, description, instructions（Markdown 说明书）, paramSchema?, version, source }`；员工装载后，执行时 instructions 注入 system prompt 的「技能说明书」段，员工按说明书行事（配合现有只读工具）；
- **第一版不含**自定义可执行脚本与外部工具挂载（防任意代码执行面）；工具扩展走阶段二 MCP（skill 届时可声明工具挂载，机制天然承接）；
- **注入策略**：员工 system prompt = 人设（roleDesc）+ 边界 + **启用技能的 instructions**（单员工技能上限 8 个防 prompt 膨胀；超限在分配时拦截）+ 任务上下文。

### 6.2 生成与安装

```mermaid
flowchart LR
    A[用户描述需求] --> B[技能生成器<br/>一次 LLM 调用产出 instructions 草稿]
    B --> C[安装预览页<br/>用户编辑确认（防注入的人工闸）]
    C --> D[(ai_skill 落库<br/>source=generated)]
    E[内置模板库<br/>询盘回复 / 跟单催办 / 周报汇总] --> D
    F[导入 .md 文件] --> D
    D --> G[分配给员工<br/>ai_worker_skill 启用]
    G --> H[执行时注入 system prompt]
```

- **生成器**：独立的受控 LLM 调用（系统级固定指令：产出结构化 skill JSON——title/description/instructions），草稿必须经**安装预览页人工确认**才落库（skill 属 prompt 注入源，只允许主人/管理员创建，不接受外部自动安装）；
- **版本演进**：编辑已分配的 skill 产生新 version（旧版本号留存），生效即时（下次任务注入新版）；
- **治理**：技能分配校验 delegation（只能分配给「我的」员工）；skill 内容与员工回复一并进任务事件流（回放可见技能影响）。

## 7. 数据模型增量（011 段续延）

```mermaid
erDiagram
    ai_conversation ||--o{ ai_conversation_member : "成员"
    ai_conversation ||--o{ ai_message : "消息"
    ai_message ||--o| ai_task : "task_card 引用"
    ai_task }o--|| ai_conversation : "来源会话（可空）"
    ai_worker ||--o{ ai_worker_skill : "装载"
    ai_skill ||--o{ ai_worker_skill : "被装载"
    ai_worker ||--o{ ai_message : "worker 发言"
```

| 新表 | 关键列 | 说明 |
| --- | --- | --- |
| `ai_conversation` | type（1 单聊 / 2 群聊）/ title / owner_user_id / last_message_at | 会话 |
| `ai_conversation_member` | conversation_id / member_type（user / worker）/ member_id | 成员（唯一索引去重） |
| `ai_message` | conversation_id / seq / sender_type / sender_id / content_type / content（jsonb）/ task_ref（可空）/ token_input / token_output | 消息（seq 会话内递增） |
| `ai_skill` | name / title / description / instructions / version / source / status / created_by | 技能包 |
| `ai_worker_skill` | worker_id / skill_id / enabled（唯一索引 worker+skill） | 装载关系 |
| `ai_task`（改） | + `conversation_id uuid null` | 任务来源会话（路由派单回填） |

错误码续延 011 段新子域：006 会话 / 007 消息 / 008 技能 / 009 路由（`1100x00yyy` 规则不变）。

## 8. 后端与前端增量清单

### 后端（modules/ai/ 新增两域 + 通道）

| 域 | 内容 |
| --- | --- |
| `chat/` | 会话 CRUD、成员管理、消息分页（会话内 seq 倒序）、发送入口（单聊直答 / 群聊进路由）、任务终态回贴（Outbox handler 挂钩） |
| `router/` | 路由 Agent（调度员工卡 + 派单 JSON 输出 + 规则降级）、@ 提及直派 |
| `skill/` | 技能 CRUD、生成器（受控 LLM 调用）、分配/启用、模板库种子 |
| `stream/` | stream-ticket 签发 + SSE 端点 + 进程内事件总线（任务/消息事件发布点接入现有终态与审批节点） |
| agent-loop（改） | system prompt 组装注入启用技能；轻对话直答服务（复用 client 与只读工具） |

新接口（前缀 `/api/ai`）：`conversations` CRUD + 成员 + `messages` 分页/发送、`router`（内部）、`skills` CRUD/生成/分配、`stream-ticket` / `stream`。权限点新增：`ai:chat:query` / `ai:chat:send` / `ai:skill:manage`（三段冒号，注册表自动扩容）。

### 前端（web/src/）

```text
components/AiAssistant/
  AiFloatingOrb.vue            # 球体（状态环/角标/气泡/拖拽）
  AiAssistantPanel.vue         # 侧边栏容器（FLIP 双态动画、玻璃拟态）
  conversation/
    ConversationList.vue       # 会话列表 + 新建单聊/群聊
    MessageThread.vue          # 消息流（气泡 / task_card / approval / notice）
    Composer.vue               # 输入框（@提及、/skill、转派建议一键转派）
    TaskCard.vue  ApprovalCard.vue
stores/assistant.ts             # 会话/消息/SSE/未读/球状态（EventSource 生命周期管理）
api/ai/chat.ts  api/ai/skill.ts
layouts/default 挂载 <AiFloatingOrb/>（经槽位注册表，可业务覆盖）
```

## 9. 安全与边界

1. **SSE 鉴权**：一次性 ticket（60s、单次消费）规避 EventSource 无法带 header；连接按 userId 隔离推送；
2. **prompt 注入防线**：skill 仅主人/管理员经人工确认创建（生成器草稿必过安装预览页）；群聊中员工互相不可见对方原始 system prompt；站外内容依旧只进截图不进文本指令（阶段三沿用）；
3. **会话数据隐私**：消息正文不进操作日志（日志只记「发送/创建会话」动作）；任务回放照常审计执行过程；
4. **预算治理**：轻对话计入员工月度用量，超限返回友好提示；路由 Agent 与技能生成器的模型调用计入调度员/系统配置的模型用量；
5. **不做清单**：不做员工间私聊（AI↔AI 自由对话）、不做聊天消息编辑撤回（IM 完整性不做）、不做语音输入、不做自定义可执行脚本型 skill（工具扩展走 MCP）。

## 10. 里程碑拆分

| 里程碑 | 范围 | 验收标准 |
| --- | --- | --- |
| M1 悬浮球 + 单聊 | 球体（立体感/状态环/拖拽）+ FLIP 展开/收起 + 会话模型 + 单聊轻对话直答 + SSE 通道 + 气泡通知 | 关侧边栏派一单，气泡播报「执行中→待审批」，点气泡定位会话；单聊问答走通 |
| M2 群聊 + 路由 Agent | 群聊会话、调度员工卡、路由派单 JSON（含规则降级）、task_card 实时状态、结果回贴、聊天内审批卡 | 群内一句话 → 正确派单 → 结果汇总回群 → 聊天内完成审批 |
| M3 Skill 系统 | ai_skill 模型 + 注入 + 内置模板 3 个 + 管理页 + 分配 | 装载「跟单催办」技能的员工产出明显携带技能口径；分配超上限拦截 |
| M4 生成器 + 打磨 | 技能生成器 + 安装预览页 + 动效细节打磨（stagger/回弹/气泡轮播） | 描述需求生成技能 → 人工确认安装 → 分配 → 生效 |

## 修订记录

| 日期 | 修订 |
| --- | --- |
| 2026-12-16 | 首版：悬浮球/群聊侧边栏/路由 Agent/后台运行/Skill 系统深化设计 |
| 2026-12-16 | M1 落地：悬浮球（立体球体/状态环/角标/气泡/拖拽）+ FLIP 展开收起 + 单聊会话域（三表迁移 1797500000000）+ 轻对话直答（步限 6/预算共管）+ SSE 通道（一次性 ticket）+ 任务状态事件推送；工具授权裁剪（authorized 双重校验 + 主人数据范围注入）随并行迭代合入 |
| 2026-12-16 | M2/M3/M4 落地：群聊会话 + 路由 Agent（@提及直采/LLM 结构化/规则降级三层）+ 任务终态回贴群聊 + 聊天内审批卡 + Skill 系统（ai_skills/ai_worker_skills + 内置模板 3 个种子 + agent-loop 指令注入 + 管理/分配页 + 生成器起草-人工确认安装） |
