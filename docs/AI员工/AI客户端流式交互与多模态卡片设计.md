# AI 客户端流式交互与多模态卡片设计

## 1. 需求背景

随着「独立站运维与商品运营专员」等 AI 员工接入 `DeepSeek-V4.1-Flash`（`deepseek-flash`，支持思维链推理与图文多模态输入）及 14 项站群运维、商品动态规格上架、独立站内容维护工具，第一版轻量聊天面板暴露出三大体验瓶颈：

1. **同步阻塞无过程反馈**：发送消息依赖同步 `POST /api/ai/conversations/:id/messages`，多轮工具调用耗时 `6~30s`，期间用户看不到思维链推理、看不到正在执行哪项工具、也看不到逐字流式输出。
2. **纯文本无结构化卡片**：消息全部通过 `<pre>` 纯文本展示，既不支持 Markdown 表格/代码块排版，也无法将站群健康巡检、30 分钟受控预览链接、Outbox 队列诊断、商品高自定义规格摘要、文件解析预览及后台执行任务进度转化为可一键交互的业务类型卡片。
3. **不支持文件上传解析与会话内直派任务**：运营日常高频需要将 Excel/CSV 产品规格表、PDF 说明书/目录、Markdown/JSON 参数文档或产品实物/铭牌图片直接拖入对话框交由 AI 解析建档，并在对话流内一键转派异步执行任务（`AiTask`）且实时观测步骤进度，同时需要支持「右侧悬浮侧栏 ↔ 宽屏双栏工作台 / 独立全屏路由页」无缝切换。

---

## 2. 方案选型与架构对比

### 2.1 流式反馈通道选型

| 方案 | 说明 | 取舍与结论 |
|---|---|---|
| **方案 A（采用）：`POST` 请求级 SSE 流（`fetch` + `ReadableStream`）+ 全局通知 SSE 双轨协同** | 对话回复走 `POST /api/ai/conversations/:id/messages/stream` 直接返回 `text/event-stream`，实时推送 `reasoning_delta` / `tool_start` / `tool_end` / `text_delta` / `done`；后台异步任务（`AiTask`）跨进程事件继续复用全局 `GET /api/ai/stream`（PostgreSQL `LISTEN/NOTIFY`）并扩展 `task.progress` 帧。 | **最佳方案**：天然保留 JWT + HMAC-SHA256 请求体签名校验，支持携带大段文本与附件引用，单连接生命周期与本轮推理严格绑定，断线重连互不干扰。 |
| 方案 B：全部复用全局单条 `EventSource` 推送 token delta | `POST` 立即返回 `202`，所有 token delta 经 `pg_notify` 广播至 `GET /api/ai/stream`。 | PostgreSQL `NOTIFY` 载荷限 `8000 bytes`，高频 token 级 `pg_notify` 会造成无谓的数据库连接锁争用与序列化开销，不适合逐字流。 |
| 方案 C：引入 WebSocket 网关 | 新建 Socket.IO /原生 WS 通道承载双向消息。 | 引入额外连接状态与 Nginx Upgrade 配置复杂度，违反现有无状态 HTTP + SSE 极简架构。 |

---

## 3. 详细方案设计

### 3.1 多模态文件上传与结构化解析（`AiAttachmentService`）

新增端点：`POST /api/ai/attachments/parse`（`multipart/form-data`，`@SkipSignature()` + `@RequirePermissions('ai:chat:send')`，单文件上限 `10MB`，图片上限 `4MB`）：

1. **支持格式与解析引擎**：
   - **表格类（`.xlsx` / `.csv` / `.tsv`）**：复用后端已安装的 `exceljs` 与 `csv-parse`，提取工作表清单、表头列名、总行数、前 30 行结构化记录预览（`previewRows`）及供模型完整消费的 Markdown 表格摘要（上限 `12,000` 字符）。
   - **PDF 文档（`.pdf`）**：内置纯 Node/TypeScript PDF 文本流提取器（支持未压缩流与 `FlateDecode` zlib 压缩内容流、`Tj/TJ` 文本算子及 UTF-16BE `<FEFF...>` 编码解码，Alpine 容器零原生二进制依赖），提取页数与正文摘要；扫描件纯图 PDF 自动给出清晰提示建议上传截图走视觉识别。
   - **文本与规格配置（`.txt` / `.md` / `.json` / `.yaml` / `.yml`）**：UTF-8 安全解码与结构化键值摘要提取。
   - **产品与规格图片（`.png` / `.jpg` / `.jpeg` / `.webp`）**：校验文件魔数（Magic Bytes）与真实图像宽高，生成 Base64 Data URL 存入进程级带租户归属（`ownerUserId`）的 30 分钟 TTL 缓存（`AiAttachmentService`）。
2. **落库轻量化与多模态注入**：
   - `ai_messages.content.attachments` 仅持久化轻量元数据与结构化解析摘要（不把数 MB 原始 Base64 大图塞入 PostgreSQL `jsonb`，对于图片仅保留元数据与缩略 Data URL / 缓存引用）；
   - 单聊推理时，`LightChatService` 自动将文档/表格解析出的结构化上下文拼入模型消息，并将图片附件按 OpenAI Vision 标准 `content: [{ type: 'text' }, { type: 'image_url' }]` 直传 `deepseek-flash` 多模态视觉引擎；
   - 会话内一键转派异步任务（`AiTask`）时，系统自动将附件的结构化解析全文注入任务 `goal` 上下文，使后台 `tradeflow-worker` 无需二次读盘即可按表格/文档执行批量商品建档与上架。

### 3.2 流式推理协议（`DeepseekClient.chatStream` + `POST /api/ai/conversations/:id/messages/stream`）

1. **`DeepseekClient.chatStream`**：
   - 请求 `POST {baseUrl}/chat/completions` 开启 `stream: true, stream_options: { include_usage: true }`；
   - 支持 `LoopMessage.content` 为纯文本或多模态 `ContentPart[]`；
   - 跨 TCP 分片行缓冲解析 SSE `data:` 帧，实时回调：
     - `reasoning`（`delta.reasoning_content`）→ 累加并完整保留至 `ChatResult.reasoningContent`，确保多轮 `tool_calls` 回传不丢失；
     - `text`（`delta.content`）→ 实时流式推送给前端；
     - `tool_calls`（按 `index` 聚合 `id` / `function.name` / `function.arguments`）。
2. **对话流式 SSE 帧契约**：
   - `event: user_message`：`{ userMessage }`（用户消息与附件摘要已落库回执）
   - `event: reasoning_delta`：`{ delta }`（思维链增量）
   - `event: tool_start`：`{ stepId, tool, label, argsSummary }`（工具开始执行）
   - `event: tool_end`：`{ stepId, tool, label, status, durationMs, resultSummary, cards }`（工具执行完毕并即时派生结构化业务卡片）
   - `event: text_delta`：`{ delta }`（正文 Markdown 增量）
   - `event: done`：`{ reply }`（最终持久化到 `ai_messages` 的完整回复对象，含 `text`、`reasoning`、`steps`、`cards` 与 Token 统计）
   - `event: error`：`{ message, reply }`（异常兜底并落系统提示消息）

### 3.3 六大业务类型卡片体系（Zero-DDL `ai_messages.content` 扩展）

保持 `ai_messages` 表结构零破坏性迁移，在 `content`（`jsonb`）中规范化承载 `attachments`、`reasoning`、`steps` 与 `cards: AiTypedCard[]`：

| 卡片类型 `card.kind` | 触发来源 | 核心视觉要素与快捷交互动作 |
|---|---|---|
| `file_parse`（文件解析摘要卡） | 用户上传 Excel/CSV/PDF/文档/图片 | 文件类型徽标、文件大小、工作表/行数/页数/分辨率统计、前 5 行表格预览或文本摘录、「一键按此文件派单上架/处理」快捷动作 |
| `site_ops`（站群运维状态卡） | `inspect_sites_ops` 工具返回 | 站点总数/正常/告警概览指标条，各独立站（`poenyhome`、`safetybackpack`）主域名、DNS/TLS 健康绿标/黄标、最近发布时间、跳转「站群管理」按钮 |
| `site_preview`（发布联检与草稿预览卡） | `precheck_and_preview_site` 工具返回 | 联检通过/阻断状态徽章、阻断项与告警项计数、有效期提示、**「打开 30 分钟草稿预览 ↗」** 与「复制预览链接」按钮 |
| `outbox_health`（异步队列诊断卡） | `inspect_outbox_tasks` 工具返回 | 各状态任务计数胶囊（已成功/死信/失败/执行中）、异常任务明细列表、跳转「异步任务监控」按钮 |
| `product_spec`（商品与动态规格卡） | `get_product_detail` / `search_products` / `list_site_products` | SPU 编码、中英文名称、品牌与主材质标签、核心前排动态技术参数胶囊（如 `Capacity: 500 mL`）、SKU 数量与各站上架状态、一键「派单维护此商品」 |
| `task_card`（后台任务执行进度卡） | 会话内一键派单 `POST /api/ai/conversations/:id/dispatch-task` 或群聊路由派单 | 任务状态胶囊（待领取/规划中/执行中/待审批/已完成/失败）、已执行步数与最新工具动作实时刷新、完成后内联展开结论摘要与「查看完整事件回放」跳转 |

### 3.4 前端双模工作台与富交互组件

1. **三态空间切换**：
   - **悬浮球（Orb）**：保留立体拖拽、运行旋转光环、未读角标与气泡通知；
   - **右侧标准抽屉（440px）↔ 宽屏双栏工作台（940px）**：面板顶栏新增宽屏切换按钮，宽屏态左侧常驻会话与员工列表、右侧为宽幅卡片与 Markdown 表格阅读区；
   - **独立菜单页面（`/ai/workbench`，「智能对话工作台」）**：在「AI员工」一级菜单下新增全屏对话工作台页面，与悬浮面板共享 `useAssistantStore` 实时流状态。
2. **安全富文本 Markdown + 折叠思维链轨迹 + 多模态输入栏**：
   - 纯前端零 XSS 安全 Markdown 渲染器（转义 HTML 实体后解析标题、加粗、行内代码、带一键复制的围栏代码块、GFM 表格、列表与安全链接）；
   - 流式推理期间实时展开「深度思考与工具调用轨迹」时间轴，回复完成后自动优雅折叠为紧凑摘要条（点击可随时展开核查推理依据与工具耗时）；
   - 输入区支持点击上传、拖拽文件到面板、剪贴板粘贴截图（`Ctrl/Cmd+V`）、快捷指令胶囊，以及**「作为后台任务派单执行」**模式开关/快捷按钮（直接调用 `dispatch-task` 在当前对话内生成实时追踪的任务进度卡）。

---

## 4. 边界与安全约束

1. **文件类型与体积硬限**：严格限制扩展名与魔数白名单（`.xlsx`, `.csv`, `.tsv`, `.pdf`, `.txt`, `.md`, `.json`, `.yaml`, `.yml`, `.png`, `.jpg`, `.jpeg`, `.webp`），拒绝可执行脚本与超大压缩炸弹（文件上限 `10MB`，表格最多提取前 `200` 行入上下文、前端卡片预览前 `5` 行，文本截断 `12,000` 字符）。
2. **租户与主人隔离**：附件缓存记录绑定上传者 `userId`，跨用户不可引用他人的 `attachmentId`；流式对话与会话内派单均严格校验 `conversation.ownerUserId === currentUser.id` 及员工实时工具权限。
3. **XSS 防护与设计 Token 合规**：Markdown 渲染器先做全量 HTML 转义再生成受控标签，仅放行 `http://` 与 `https://` 协议链接；前端全部卡片与工作台样式 100% 使用 `--n1-*` CSS 变量，明暗主题自动适配。

---

## 5. 验收标准

1. 在 AI 客户端发送提问时，前端即时呈现 `deepseek-flash` 思维链流式输出、工具调用起止耗时轨迹与逐字 Markdown 回复，不再空白等待。
2. 触发站群巡检、队列检查、商品详情查询、站点预览生成、文件上传解析与会话内派单时，消息流自动渲染对应的结构化类型卡片，且卡片上的快捷按钮（打开预览链接、复制链接、跳任务回放、一键转派任务）均可正常交互。
3. 支持点击、拖拽或粘贴上传 Excel/CSV、PDF、文本配置与商品图片，实时返回「文件解析摘要卡」，AI 员工能准确读取文件内容或识别图片完成问答与派单建档。
4. 后端与前端单测、TypeScript 类型检查、ESLint 及生产构建全部零错误通过，并部署至上海生产服务器完成实测验证。
