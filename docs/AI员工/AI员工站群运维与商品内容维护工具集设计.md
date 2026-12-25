# AI 员工站群运维与商品内容维护工具集设计

## 1. 需求背景

随着双品牌独立站（`poenyhome` 与 `safetybackpack`）全面迁入 TradeFlow 统一架构，运营与运维团队需要配置基于最新 **DeepSeek-V4.1-Flash（`deepseek-flash`）** 模型的专职 AI 员工，承担三大核心职责：

1. **站群与后台运维巡检**：巡检各独立站运行状态、主域与别名域 DNS/SSL 证书健康度、触发域名异步探测、检查后台 Outbox 异步任务队列积压/失败项、执行发布前安全联检与生成受控草稿预览链接。
2. **产品上架与动态规格维护**：检索与查看商品主档（SPU）、动态双语技术参数表、多变体 SKU 及规格属性，支持通过结构化工具新建或维护 SPU 主档、动态技术参数、SKU 变体属性，并将商品分配、绑定分类、配置 SKU 白名单与单品 FAQ 上架至独立站草稿层。
3. **独立站内容维护**：查询与维护站点独立分类树（含双语选购指南与横向型号对比参数清单）、非破坏性更新独立站首页轮播图（`heroSlides`）及 OEM/ODM 与店铺转化配置、维护商品授信外链。

同时，实测 DeepSeek 最新 `deepseek-flash`（`DeepSeek-V4.1-Flash`）默认运行于思维链（Thinking Mode）模式，在返回 `tool_calls` 时附带 `reasoning_content` 字段，且官方接口强制要求多轮工具调用回传 `role: "assistant"` 消息时原样携带 `reasoning_content`，否则第 2 轮对话将返回 HTTP 400。

---

## 2. 方案设计

### 2.1 `DeepseekClient` 思维链多轮工具调用兼容

- 在 `LoopMessage` 与 `ChatResult`（`server/src/modules/ai/executor/deepseek.client.ts`）中扩展可选字段 `reasoningContent?: string | null`。
- `DeepseekClient.chat()` 解析 `choice?.message?.reasoning_content ?? null`；`AgentLoopService` 与 `LightChatService` 在向会话历史压入 `assistant` 工具调用消息时完整保留 `reasoningContent`；`serializeMessages()` 在 `reasoningContent` 存在时回传 `reasoning_content`，实现与 `deepseek-flash` 多步工具循环的无缝兼容。

### 2.2 权限同构的 14 项运维、商品与独立站工具集（`AiToolRegistry`）

所有工具严格通过既有业务 Service 层执行（复用全部 DTO 规则、`SiteScopeService` 多租户站点隔离与不可变 SKU 版本快照机制），并按员工专属角色实时持有的权限码动态裁剪：

| 领域 | 工具名 | 所需权限点 | 能力与安全边界 |
| --- | --- | --- | --- |
| **运维巡检** | `inspect_sites_ops` | `cms:site:query` | 查询授权站点的运行状态、域名 DNS/TLS 证书健康度、告警汇总及生效发布信息 |
| **运维巡检** | `trigger_domain_verify` | `cms:domain:manage` | 对指定站点域名入队 DNS 与 TLS 证书探测任务 |
| **运维巡检** | `inspect_outbox_tasks` | `system:outbox:query` | 查询 Outbox 异步队列各状态计数及最近失败/重试中任务明细 |
| **预览与发布** | `precheck_and_preview_site` | `cms:site:preview` | 执行站点发布前联检并生成 30 分钟受控草稿预览链接（支持指定单品 `siteSlug` 直达） |
| **预览与发布** | `publish_site_release` | `cms:site:publish` | 联检通过后冻结不可变目录快照并发布上线（轻对话直答禁用，仅限任务派单且显式传 `confirmPublish: true`） |
| **商品与规格** | `search_products` | `pim:product:query` | 按关键词检索 SPU（返回中英名称、型号、主材质、参数条数、SKU 数与状态） |
| **商品与规格** | `get_product_detail` | `pim:product:query` | 按 `productId` 或 `spuCode` 查看完整双语图文、动态技术参数表、卖点、下属 SKU 变体与各站上架状态 |
| **商品与规格** | `save_product_spu` | `pim:product:update` | 新增或更新 SPU 主档（双语标题/摘要/描述、型号、主材质、应用场景、动态技术参数表与首屏卖点），仅写草稿主档 |
| **商品与规格** | `save_product_sku` | `pim:sku:update` | 新增或更新 SKU（单位、MOQ、参考单价、状态及双语变体属性），自动同步 `_parameters` 与不可变版本快照 |
| **站点上架** | `list_site_products` | `pim:site-product:query` | 按站点编码或 ID 分页查询站点商品、URL Slug、上架状态与白名单 SKU |
| **站点上架** | `upsert_site_product_listing` | `pim:site-product:update` | 将商品分配至独立站并维护 `siteSlug`、站点分类绑定、SKU 白名单顺序、公开语种、主推标记、单品 FAQ 与上下架 |
| **独立站内容** | `list_site_categories` | `cms:category:query` | 查询独立站分类树、双语描述、选购指南与横向对比参数清单 |
| **独立站内容** | `save_site_category` | `cms:category:manage` | 新增或更新站点分类（双语名称/描述、选购指南、横向对比规格参数、父级与排序） |
| **独立站内容** | `manage_site_content` | `cms:site:update` | 读取或非破坏性合并更新独立站首页轮播图（`heroSlides`）、OEM/ODM 说明、店铺浮标与联系方式 |

### 2.3 管理端员工卡模型显式选择（`web/`）

- 修复 `getAiProviderListApi`（`web/src/api/growth/ai-draft.ts`）兼容后端分页结构 `{ list, total }`；
- 在 `WorkerSaveDialog.vue` 中补充 **「绑定模型」** 下拉选择器（展示已启用的 `GrowthAiProvider`，留空使用系统默认模型），便于管理员直观查看与绑定 `DeepSeek-V4.1-Flash (deepseek-flash)`。

---

## 3. 安全与审计约束

1. **草稿层与线上层严格分离**：所有商品、SKU、分类、轮播图写工具仅修改后台草稿数据库，不影响首尔线上访客；线上快照发布工具 `publish_site_release` 在单聊轻对话（`LightChatService`）中默认隔离不暴露，仅在正式任务流（`AgentLoopService`）且联检无阻断项时允许执行。
2. **密钥零明文落地**：DeepSeek API Key 经 `GrowthAiProviderService` 使用 `CredentialsCryptoService`（AES-256-GCM）加密存储于数据库，接口返回恒为掩码，严禁写入代码仓库或日志。

---

## 4. 验收标准

1. `DeepseekClient` 多轮工具调用保留 `reasoning_content` 单测及新增 14 项运维/商品/独立站工具单测全绿，前后端构建 0 错误。
2. 上海生产库完成 `DeepSeek-V4.1-Flash (deepseek-flash)` 模型提供商加密配置、专职 AI 员工卡（含专属服务账号、角色授权与 3 项专业技能包）装配，并实测单聊问答与多步异步派单任务调用真实工具链成功产出巡检与商品维护报告。
