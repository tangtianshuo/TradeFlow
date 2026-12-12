# 活动归因与 AI 草稿及 GSC 设计

> 本文档定义 TradeFlow 增长运营（`growth`）模块的设计方案，对应 [外贸平台整体架构设计 v2.0](../2026-12-11-外贸平台整体架构设计-v2.0.md) §7.1（AI 草稿）、§7.2（引流归因与搜索监测）及 [一期实施计划](../2026-12-11-外贸平台一期实施计划.md) `ST-04`，并依赖 Stage 0 的 [站点权限与S3存储运维设计](../基础设施/站点权限与S3存储运维设计.md) 与 Stage 1 的 PIM / CMS 模块。

## 1. 需求背景

多独立站建成发布后，运营团队面临三类日常增长需求：

1. **来源可核实归因**：投放 Google/Meta/LinkedIn 广告、社媒发帖或 EDM 邮件时，需要标准化生成带 UTM 参数与内部活动 ID 的追踪链接，并在海外买家访问独立站时完整保留广告点击 ID（`gclid`/`fbclid` 等）及首次/提交双触点，以便后续与 CRM 询盘和订单打通。
2. **多语种内容高效生产且不阻塞发布**：为数十个站点覆写英文/中文商品详情、SEO Meta 与社媒推广文案工作量大，需要 AI 按产品 SKU 版本与站点生成草稿；同时海外模型 API 可能出现超时、限额或未配置，**AI 失败时必须无缝降级为人工编写与发布**。
3. **搜索表现监测与可执行待办**：运营需要按站点接入 Google Search Console（GSC），定期聚合各页面 URL 的展现、点击、CTR、平均排名与索引异常，并将异常页面直接转化为可跟踪的优化待办，避免指标只看不改。

## 2. 模块段位登记

| 登记项 | 登记值 | 说明 |
| --- | --- | --- |
| 模块注册名 | `growth` | `server/src/modules/growth/` |
| 权限前缀 | `growth:` | 启动期经 `PermissionRegistry.registerModule` 校验 |
| 数据表前缀 | `growth_` | 全部业务表以 `growth_` 开头，snake_case 命名 |
| 错误码模块段 | `005`（`500x00yyy`） | 常量定义于 `server/src/modules/growth/error-codes.ts` |
| 种子固定 ID 段 | `00000000-0000-4000-8000-000000000301` ~ `…0399` | 预置默认 Prompt 模板等种子数据时使用（合法 UUID v4） |

## 3. 核心业务规则

### 3.1 推广活动、UTM 追踪链接与双触点归因规范

```mermaid
erDiagram
    growth_campaign ||--o{ growth_tracking_link : "campaign_id 生成多渠道链接"
    growth_campaign ||--o{ growth_lead_click_event : "campaign_id 引导点击事件"
    growth_ai_provider ||--o{ growth_ai_draft : "provider_id 生成草稿"
    growth_gsc_connection ||--o{ growth_gsc_page_metric : "connection_id 日页面聚合"
    growth_gsc_connection ||--o{ growth_seo_todo : "connection_id 优化待办"

    growth_campaign {
        uuid id PK
        uuid site_id "可空表示跨站全局活动"
        varchar code UK
        varchar name
        varchar channel "google_ads/meta/linkedin/seo/edm"
        smallint status "0草稿 1进行中 2已暂停 3已结束"
    }

    growth_tracking_link {
        uuid id PK
        uuid campaign_id
        uuid site_id
        varchar link_code UK
        varchar landing_path
        varchar utm_source
        varchar utm_medium
        varchar utm_campaign
        varchar utm_content
    }

    growth_ai_draft {
        uuid id PK
        uuid site_id
        uuid product_id
        uuid sku_version_id
        varchar locale
        smallint draft_type "1详情 2SEO 3社媒包"
        smallint status "0排队 1AI已生成 2AI失败待人工 3人工已编辑 4已采纳"
        jsonb ai_output
        jsonb final_content
    }

    growth_gsc_page_metric {
        uuid id PK
        uuid site_id
        date metric_date
        varchar page_url
        integer impressions
        integer clicks
        numeric ctr
        numeric avg_position
    }
```

#### 归因与追踪链接流程

```mermaid
flowchart LR
    A["运营在后台创建活动并生成 UTM 追踪链接 (含 tf_cid)"] --> B["海外买家点击链接或广告落地 storefront/"]
    B --> C["storefront 前端白名单提取: gclid/fbclid/ttclid/li_fat_id/msclkid + utm_* + first_landing_url"]
    C --> D["Cookie / LocalStorage 保存 First-Touch 与 Last-Touch (30天)"]
    D --> E{"买家行为"}
    E -- "点击 WhatsApp / 邮件引导入口" --> F["POST /api/public/growth/lead-clicks 记录引导事件"]
    E -- "提交独立站询盘表单" --> G["连同触点快照透传给 CRM 受理接口 (CR-02)"]
    F & G --> H["归因主报表按可核实提交来源统计, 无来源显式记为「未知」"]
```

核心规则：

1. **标准追踪链接生成**：基于 `cms_site` 主域 + 落地路径（如 `/products/cnc-lathe`）自动拼装 `utm_source`、`utm_medium`、`utm_campaign`、`utm_content` 及平台唯一内部标识 `tf_cid={linkCode}`；禁止输出未经主域校验的任意外域重定向 URL（防开放重定向漏洞）。
2. **广告点击 ID 白名单采集**：`storefront/` 拦截并持久化白名单参数：`gclid`、`fbclid`、`ttclid`、`li_fat_id`、`msclkid`、`utm_source`、`utm_medium`、`utm_campaign`、`utm_content`、`utm_term`、`tf_cid`、`first_landing_url` 与 `referrer`。
3. **双触点与引导事件**：
   - `First-Touch`（首次有来源访问时写入，不覆盖）与 `Submit-Touch`（最近一次有来源访问覆盖）同步在提交询盘时上传给 CRM 冻结。
   - 独立站 WhatsApp / 站内联系按钮点击时，异步上报 `POST /api/public/growth/lead-clicks`，记为**引导事件**（非正式询盘），供运营评估入口热度。
4. **统计口径严格隔离**：**买家表单/邮箱可核实来源统计**与 **GSC 搜索展示点击聚合指标**在看板与报表中分开呈现，禁止将 GSC 曝光/点击直接混入询盘转化分母。

### 3.2 AI 文案草稿生成与人工降级编辑

```mermaid
stateDiagram-v2
    [*] --> QUEUED: "选择站点/产品/语种发起 AI 生成, 入队 growth.ai.generate"
    QUEUED --> GENERATED: "Worker 调模型成功, 保存 ai_output 与初始 final_content"
    QUEUED --> FAILED: "无可用模型/超时/限额异常, 记录 lastError"
    GENERATED --> EDITED: "运营人工核对规格、卖点并保存编辑"
    FAILED --> EDITED: "降级路径: 运营直接人工编写并保存 final_content"
    FAILED --> QUEUED: "运营点击「重试 AI 生成」"
    EDITED --> PUBLISHED: "人工确认采纳, 回写 pim_site_product 或 cms_page_block"
    GENERATED --> PUBLISHED: "人工审核无误直接采纳发布"
```

规则要点：

1. **输入快照与可追溯**：发起草稿时冻结所使用的 `sku_version_id`（或 `product_id`）、目标 `site_id`、目标语种 `locale`（如 `en` / `zh-CN`）、运营补充卖点提示词 `prompt_inputs` 及模型标识。
2. **凭据加密**：AI 服务商（OpenAI 兼容接口）API Key 经 `CredentialsCryptoService`（AES-256-GCM）加密存储于 `growth_ai_provider.api_key_encrypted`，列表与详情接口仅返回掩码（如 `sk-****1234`）。
3. **强制人工审校与无缝降级**：
   - **禁止 AI 自动直接发布到线上站点**：所有草稿必须由具备对应站群权限的运营在后台核对规格与合规词后手动点击「采纳并应用」。
   - **AI 失败不阻塞内容发布**：当 `status = 2 (FAILED)` 时，前端在草稿编辑器展示失败提示与“手动编写 / 重试生成”双入口，运营手动编辑保存后同样可以执行「采纳并应用」，完整记录 `source_type`（AI 生成 / AI+人工修订 / 纯人工撰写）与修改历史。

### 3.3 GSC 页面聚合数据拉取与优化待办

```mermaid
sequenceDiagram
    participant Sched as "定时调度 / 手动触发"
    participant Outbox as "worker_outbox_tasks"
    participant Worker as "Worker (growth.gsc.sync)"
    participant GSC as "Google Search Console API"
    participant DB as "growth_gsc_page_metric & growth_seo_todo"

    Sched->>Outbox: "按站点入队 growth.gsc.sync (connectionKey=gsc:{siteId})"
    Outbox->>Worker: "抢占执行 (跳过已停用或凭据失效连接)"
    Worker->>GSC: "解密 OAuth/SA 凭据, 拉取近 N 天按 page + date 聚合指标"
    alt "凭据失效或配额超限"
        GSC-->>Worker: "401 / 403 / 429"
        Worker->>DB: "更新 connection 状态与 last_error, 记录失败"
    else "拉取成功"
        GSC-->>Worker: "返回 page_url, impressions, clicks, ctr, position"
        Worker->>DB: "按 (site_id, metric_date, page_url) 幂等 upsert"
        Worker->>DB: "运行异常规则检测 (低CTR/排名跌落/索引异常) 并幂等生成 growth_seo_todo"
    end
```

规则要点：

1. **按页面 URL + 日期聚合（不膨胀词库明细）**：遵照 v2.0 §7.2「查询词停留在聚合视图」，`growth_gsc_page_metric` 只按 `(site_id, metric_date, page_url)` 粒度持久化每日展现、点击、CTR、平均排名及索引状态，同时可选在任务结果或实时透传接口查看 Top 查询词聚合快照，避免海量长尾词撑爆单库。
2. **加密存储与单站隔离**：每个站点独立绑定一条 `growth_gsc_connection`，OAuth Refresh Token 或 Service Account JSON 使用 AES-256-GCM 加密存库；单个站点授权过期仅影响该站同步与告警，不阻塞其他站点拉取。
3. **自动待办去重生成（`growth_seo_todo`）**：
   - 规则 1（高展现低点击）：近 14 天累计展现 `>= 500` 且 `CTR < 1.5%` -> 生成「优化 Title/Meta 提升点击率」待办；
   - 规则 2（排名明显下滑）：近 7 天平均排名较前 7 天恶化 `>= 5` 位 -> 生成「核查页面内容与竞争变化」待办；
   - 规则 3（索引异常）：GSC 返回 404 / Soft 404 / 服务器异常 -> 生成「排查页面路由或发布状态」高优待办。
   - **幂等去重**：同一 `(site_id, page_url, issue_type)` 在存在未关闭（`OPEN` / `IN_PROGRESS`）待办时，仅更新最新指标快照与触发时间，不重复堆积待办。

---

## 4. 数据表结构

全部实体继承 `BaseEntity`（`id` uuid、`creator`、`create_time`、`updater`、`update_time`、`deleted_at`），逻辑外键无物理约束，部分唯一索引 `WHERE deleted_at IS NULL`。

### 4.1 `growth_campaign`（推广活动表）

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `site_id` | `siteId` | `uuid` | `NULL` | 所属站点（null 表示跨站通用活动，需 `ALL` 权限创建） |
| `code` | `code` | `varchar(64)` | `NOT NULL` | 活动唯一编码 |
| `name` | `name` | `varchar(120)` | `NOT NULL` | 活动名称 |
| `channel` | `channel` | `varchar(32)` | `NOT NULL` | 渠道类型（`google_ads` / `meta` / `linkedin` / `seo` / `edm` / `other`） |
| `budget_amount` | `budgetAmount` | `numeric(14,2)` | `NULL` | 预算金额（参考记录，禁止 float） |
| `budget_currency` | `budgetCurrency` | `varchar(8)` | `NOT NULL DEFAULT 'USD'` | 预算币种 |
| `start_at` | `startAt` | `timestamptz` | `NULL` | 活动开始时刻 |
| `end_at` | `endAt` | `timestamptz` | `NULL` | 活动结束时刻 |
| `status` | `status` | `smallint` | `NOT NULL DEFAULT 1` | `0`=草稿，`1`=进行中，`2`=已暂停，`3`=已结束 |
| `remark` | `remark` | `varchar(500)` | `NULL` | 活动说明 |

索引：`uk_growth_campaign_code`（`UNIQUE (code) WHERE deleted_at IS NULL`）、`idx_growth_campaign_site`（`site_id, status`）。

### 4.2 `growth_tracking_link`（UTM 追踪链接表）

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `campaign_id` | `campaignId` | `uuid` | `NOT NULL` | 所属活动 |
| `site_id` | `siteId` | `uuid` | `NOT NULL` | 目标落地站点 |
| `link_code` | `linkCode` | `varchar(32)` | `NOT NULL` | 唯一追踪标识（`tf_cid`） |
| `label` | `label` | `varchar(120)` | `NOT NULL` | 链接用途备注（如“LinkedIn 视频贴 #1”） |
| `landing_path` | `landingPath` | `varchar(255)` | `NOT NULL DEFAULT '/'` | 站内相对路径 |
| `utm_source` | `utmSource` | `varchar(80)` | `NOT NULL` | 来源（如 `linkedin`） |
| `utm_medium` | `utmMedium` | `varchar(80)` | `NOT NULL` | 媒介（如 `paid_social`） |
| `utm_campaign` | `utmCampaign` | `varchar(120)` | `NOT NULL` | 活动名 |
| `utm_content` | `utmContent` | `varchar(120)` | `NULL` | 广告创意/位置区分 |
| `full_url` | `fullUrl` | `text` | `NOT NULL` | 拼装后的完整标准追踪 URL |

索引：`uk_growth_tracking_link_code`（`UNIQUE (link_code) WHERE deleted_at IS NULL`）、`idx_growth_tracking_link_campaign`（`campaign_id`）。

### 4.3 `growth_lead_click_event`（非表单引导入口点击事件表）

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `site_id` | `siteId` | `uuid` | `NOT NULL` | 所在独立站 |
| `channel_type` | `channelType` | `varchar(32)` | `NOT NULL` | 引导类型（`whatsapp` / `mailto` / `wechat_qr`） |
| `page_url` | `pageUrl` | `varchar(500)` | `NOT NULL` | 点击发生页面 |
| `tf_cid` | `tfCid` | `varchar(32)` | `NULL` | 命中的追踪链接编码 |
| `utm_snapshot` | `utmSnapshot` | `jsonb` | `NOT NULL DEFAULT '{}'` | 首次与提交触点 UTM 及点击 ID 快照 |
| `visitor_hash` | `visitorHash` | `varchar(64)` | `NULL` | 匿名访客指纹哈希（用于去重统计） |
| `occurred_at` | `occurredAt` | `timestamptz` | `NOT NULL` | 事件发生时刻 |

索引：`idx_growth_lead_click_site_time`（`site_id, occurred_at`）。

### 4.4 `growth_ai_provider` 与 `growth_ai_draft`（AI 模型配置与文案草稿表）

`growth_ai_provider`：

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `name` | `name` | `varchar(80)` | `NOT NULL` | 配置名称（如“主力海外 OpenAI”） |
| `provider_type` | `providerType` | `varchar(32)` | `NOT NULL DEFAULT 'openai_compatible'` | 接口协议类型 |
| `base_url` | `baseUrl` | `varchar(255)` | `NOT NULL` | API Base URL |
| `model_name` | `modelName` | `varchar(80)` | `NOT NULL` | 模型标识（如 `gpt-4o-mini`） |
| `api_key_encrypted` | `apiKeyEncrypted` | `text` | `NOT NULL` | AES-256-GCM 加密密文 |
| `is_default` | `isDefault` | `boolean` | `NOT NULL DEFAULT false` | 是否默认模型 |
| `status` | `status` | `smallint` | `NOT NULL DEFAULT 1` | `1`=启用，`0`=停用 |

`growth_ai_draft`：

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `site_id` | `siteId` | `uuid` | `NOT NULL` | 目标站点 |
| `product_id` | `productId` | `uuid` | `NULL` | 关联 PIM 产品 |
| `sku_version_id` | `skuVersionId` | `uuid` | `NULL` | 输入依据的不可变 SKU 版本 ID |
| `provider_id` | `providerId` | `uuid` | `NULL` | 使用的 AI 提供商配置 |
| `locale` | `locale` | `varchar(16)` | `NOT NULL DEFAULT 'en'` | 目标语种（非 DB ENUM） |
| `draft_type` | `draftType` | `smallint` | `NOT NULL DEFAULT 1` | `1`=产品详情，`2`=SEO Meta，`3`=社媒推广包 |
| `source_type` | `sourceType` | `smallint` | `NOT NULL DEFAULT 1` | `1`=AI 生成，`2`=AI+人工修订，`3`=纯人工降级撰写 |
| `prompt_inputs` | `promptInputs` | `jsonb` | `NOT NULL DEFAULT '{}'` | 提示词上下文与关键词输入快照 |
| `ai_output` | `aiOutput` | `jsonb` | `NULL` | 模型原始结构化输出（title/summary/body/seo/posts） |
| `final_content` | `finalContent` | `jsonb` | `NULL` | 人工审核与降级编辑后的最终内容 |
| `status` | `status` | `smallint` | `NOT NULL DEFAULT 0` | `0`=排队中，`1`=AI已生成，`2`=AI失败待人工，`3`=人工已编辑，`4`=已采纳应用 |
| `last_error` | `lastError` | `text` | `NULL` | 生成失败原因 |
| `applied_target` | `appliedTarget` | `varchar(80)` | `NULL` | 已采纳目标记录（如 `pim_site_product:<id>`） |
| `applied_at` | `appliedAt` | `timestamptz` | `NULL` | 采纳应用时刻 |

索引：`idx_growth_ai_draft_site_status`（`site_id, status`）、`idx_growth_ai_draft_product`（`product_id`）。

### 4.5 `growth_gsc_connection`、`growth_gsc_page_metric` 与 `growth_seo_todo`

`growth_gsc_connection`：

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `site_id` | `siteId` | `uuid` | `NOT NULL` | 绑定站点 |
| `property_uri` | `propertyUri` | `varchar(255)` | `NOT NULL` | GSC Property（如 `sc-domain:brand.com`） |
| `auth_type` | `authType` | `smallint` | `NOT NULL DEFAULT 1` | `1`=OAuth Refresh Token，`2`=Service Account JSON |
| `credentials_encrypted` | `credentialsEncrypted` | `text` | `NOT NULL` | AES-256-GCM 加密凭据 |
| `sync_status` | `syncStatus` | `smallint` | `NOT NULL DEFAULT 0` | `0`=待同步，`1`=正常，`2`=授权/同步异常 |
| `last_synced_at` | `lastSyncedAt` | `timestamptz` | `NULL` | 最近成功同步时刻 |
| `last_sync_date` | `lastSyncDate` | `date` | `NULL` | 已同步到的最新指标日期 |
| `last_error` | `lastError` | `text` | `NULL` | 最近失败诊断 |
| `is_enabled` | `isEnabled` | `boolean` | `NOT NULL DEFAULT true` | 是否启用定期同步 |

索引：`uk_growth_gsc_conn_site`（`UNIQUE (site_id) WHERE deleted_at IS NULL`）。

`growth_gsc_page_metric`：

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `site_id` | `siteId` | `uuid` | `NOT NULL` | 所属站点 |
| `connection_id` | `connectionId` | `uuid` | `NOT NULL` | 所属连接 |
| `metric_date` | `metricDate` | `date` | `NOT NULL` | 聚合日期 |
| `page_url` | `pageUrl` | `varchar(500)` | `NOT NULL` | 页面规范 URL |
| `impressions` | `impressions` | `integer` | `NOT NULL DEFAULT 0` | 展示次数 |
| `clicks` | `clicks` | `integer` | `NOT NULL DEFAULT 0` | 点击次数 |
| `ctr` | `ctr` | `numeric(8,6)` | `NOT NULL DEFAULT 0` | 点击率（0~1 精确小数） |
| `avg_position` | `avgPosition` | `numeric(8,2)` | `NOT NULL DEFAULT 0` | 平均排名 |
| `index_status` | `indexStatus` | `varchar(64)` | `NULL` | 索引覆盖摘要 |

索引：`uk_growth_gsc_metric_day_url`（`UNIQUE (site_id, metric_date, page_url) WHERE deleted_at IS NULL`）。

`growth_seo_todo`：

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `site_id` | `siteId` | `uuid` | `NOT NULL` | 所属站点 |
| `connection_id` | `connectionId` | `uuid` | `NOT NULL` | 来源 GSC 连接 |
| `page_url` | `pageUrl` | `varchar(500)` | `NOT NULL` | 问题页面 URL |
| `issue_type` | `issueType` | `smallint` | `NOT NULL` | `1`=高展现低CTR，`2`=排名下滑，`3`=索引异常 |
| `severity` | `severity` | `smallint` | `NOT NULL DEFAULT 2` | `1`=高，`2`=中，`3`=低 |
| `summary` | `summary` | `varchar(500)` | `NOT NULL` | 问题描述与触发指标摘要 |
| `metrics_snapshot` | `metricsSnapshot` | `jsonb` | `NOT NULL DEFAULT '{}'` | 触发时的指标快照 |
| `assignee_id` | `assigneeId` | `uuid` | `NULL` | 责任人 ID（`system_users.id`） |
| `status` | `status` | `smallint` | `NOT NULL DEFAULT 0` | `0`=待处理，`1`=处理中，`2`=已完成，`3`=已忽略 |
| `resolved_at` | `resolvedAt` | `timestamptz` | `NULL` | 关闭时刻 |

索引：`uk_growth_seo_todo_open`（`UNIQUE (site_id, page_url, issue_type) WHERE status IN (0, 1) AND deleted_at IS NULL`）。

---

## 5. HTTP 接口清单

### 5.1 管理端接口（`/api/growth/*`，受 `SiteScopeService` 站点数据范围保护）

| 方法与路径 | 说明 | 权限点 |
| --- | --- | --- |
| `GET /api/growth/campaigns` / `POST /api/growth/campaigns` / `PUT /api/growth/campaigns/:id` | 推广活动查询与维护 | `growth:campaign:query` / `create` / `update` |
| `GET /api/growth/tracking-links` / `POST /api/growth/tracking-links` / `DELETE /api/growth/tracking-links/:id` | 追踪链接查询、标准 UTM 生成与删除 | `growth:campaign:query` / `create` / `update` |
| `GET /api/growth/attribution/summary` | 按站点、活动与渠道查看引导点击与可核实来源汇总（独立于 GSC 口径） | `growth:campaign:query` |
| `GET /api/growth/ai-providers` / `POST /api/growth/ai-providers` / `PUT /api/growth/ai-providers/:id` | AI 模型配置管理（API Key 只写不回显明文） | `growth:ai:manage` |
| `GET /api/growth/ai-drafts` / `GET /api/growth/ai-drafts/:id` | 查询 AI 文案草稿列表与版本对比 | `growth:ai:query` |
| `POST /api/growth/ai-drafts/generate` | 发起 AI 草稿生成（或创建纯人工草稿） | `growth:ai:generate` |
| `POST /api/growth/ai-drafts/:id/retry` | 重试失败的 AI 草稿生成任务 | `growth:ai:generate` |
| `PUT /api/growth/ai-drafts/:id` | 人工审校与降级编辑 `finalContent` | `growth:ai:edit` |
| `POST /api/growth/ai-drafts/:id/apply` | 将审校后的 `finalContent` 采纳回写到 `pim_site_product` 或 `cms_page_block` | `growth:ai:apply` |
| `GET /api/growth/gsc/connections` / `PUT /api/growth/gsc/connections/:siteId` | 查看与配置站点 GSC 授权连接（凭据加密落库） | `growth:gsc:manage` |
| `POST /api/growth/gsc/connections/:siteId/sync` | 手动触发一次 GSC 页面聚合同步任务 | `growth:gsc:sync` |
| `GET /api/growth/gsc/metrics` | 按站点、日期范围、URL 查询 GSC 页面聚合数据 | `growth:gsc:query` |
| `GET /api/growth/seo-todos` / `PUT /api/growth/seo-todos/:id` | 查看与处理 SEO 优化待办（分派/完成/忽略） | `growth:gsc:query` / `todo-update` |

### 5.2 公开采集接口（`/api/public/growth/*`，`@Public()` + `@RateLimit()`）

| 方法与路径 | 说明 | 安全校验 |
| --- | --- | --- |
| `POST /api/public/growth/lead-clicks` | 记录独立站 WhatsApp / 邮箱引导入口点击事件（仅写聚合引导表，不创建 CRM 询盘） | 校验 `siteId` 必须为启用站 + 滑动窗口限流 + 参数白名单过滤 |

---

## 6. 权限点与错误码定义

### 6.1 权限点清单（`server/src/modules/growth/permissions.ts`）

| 域 | 权限串 | 中文名 |
| --- | --- | --- |
| 活动归因 | `growth:campaign:query` | 推广活动与归因查询 |
| 活动归因 | `growth:campaign:create` | 推广活动与链接新增 |
| 活动归因 | `growth:campaign:update` | 推广活动修改 |
| AI 草稿 | `growth:ai:query` | AI 草稿查询 |
| AI 草稿 | `growth:ai:generate` | AI 草稿生成 |
| AI 草稿 | `growth:ai:edit` | AI 草稿人工编辑 |
| AI 草稿 | `growth:ai:apply` | AI 草稿采纳发布 |
| AI 草稿 | `growth:ai:manage` | AI 模型配置管理 |
| GSC 监测 | `growth:gsc:query` | GSC 数据与待办查询 |
| GSC 监测 | `growth:gsc:manage` | GSC 站点授权管理 |
| GSC 监测 | `growth:gsc:sync` | GSC 手动触发同步 |
| GSC 监测 | `growth:gsc:todo-update` | SEO 优化待办处理 |

### 6.2 错误码清单（`server/src/modules/growth/error-codes.ts`，段位 `005`）

| 子域 | 常量名 | 错误码 | 默认中文文案 |
| --- | --- | --- | --- |
| `001` 活动与链接 | `CAMPAIGN_NOT_EXISTS` | `500100000` | 推广活动不存在 |
| `001` 活动与链接 | `CAMPAIGN_CODE_DUPLICATE` | `500100001` | 推广活动编码已存在 |
| `001` 活动与链接 | `TRACKING_LINK_LANDING_INVALID` | `500100002` | 落地页路径不合法 |
| `002` AI 草稿 | `AI_PROVIDER_NOT_EXISTS` | `500200000` | AI 模型配置不存在 |
| `002` AI 草稿 | `AI_DRAFT_NOT_EXISTS` | `500200001` | AI 文案草稿不存在 |
| `002` AI 草稿 | `AI_DRAFT_APPLY_EMPTY` | `500200002` | 草稿正文为空，无法采纳应用 |
| `002` AI 草稿 | `AI_DRAFT_STATUS_INVALID` | `500200003` | 当前草稿状态不允许此操作 |
| `003` GSC与待办 | `GSC_CONNECTION_NOT_EXISTS` | `500300000` | 站点未配置 GSC 连接 |
| `003` GSC与待办 | `GSC_SYNC_FAILED` | `500300001` | GSC 数据拉取失败 |
| `003` GSC与待办 | `SEO_TODO_NOT_EXISTS` | `500300002` | SEO 优化待办不存在 |

---

## 7. Worker / Outbox 任务契约

| `task_type` | `is_outbound` | `idempotency_key` 格式 | `connection_key` | 执行职责与容错 |
| --- | --- | --- | --- | --- |
| `growth.ai.generate` | `false` | `growth:ai:draft:{draftId}:v{attemptTag}` | `ai:{providerId}` | 读取 `growth_ai_provider` 解密 Key -> 拼装结构化商品卖点与语种 Prompt 调用模型 -> 写入 `ai_output` 与初始 `final_content` 并置 `status=1`；超时/错误达上限后置 `growth_ai_draft.status=2 (FAILED)` 供人工降级编写 |
| `growth.gsc.sync` | `false` | `growth:gsc:sync:{siteId}:{dateStr}` | `gsc:{siteId}` | 解密站点 GSC 凭据 -> 拉取近 3~7 天滚动页面聚合数据（覆盖 GSC 延迟） -> 幂等 upsert `growth_gsc_page_metric` -> 评估阈值并去重创建 `growth_seo_todo`；单站失败记录 `last_error`，不阻塞其他站点 |

---

## 8. 边界与不做清单

| 编号 | 边界 / 不做项 | 说明 |
| --- | --- | --- |
| 1 | 不做广告平台（Google Ads / Meta Ads）预算管理、出价调整与自动离线转化回传 | P0 仅采集保留 `gclid`/`fbclid` 等点击 ID 与首次/提交双触点，离线回传留待 P1 评估 |
| 2 | 不允许 AI 生成文案跳过人工审核自动发布到线上独立站 | 必须经过运营审校后手动点击「采纳应用」，防止模型幻觉写错产品规格与认证参数 |
| 3 | 不做全量关键词级（Query x Page x Country x Device）明细爬虫与无限存储 | 查询词仅保留聚合视图参考，数据库仅持久化按页面 URL + 日期聚合的核心指标 |
| 4 | 不直接调用 Facebook / LinkedIn / Instagram 官方发帖 API 自动发社媒 | 社媒素材包由运营在后台审校复制后人工发布，配合本模块生成的 UTM 追踪链接收回效果 |
| 5 | 不将 WhatsApp 引导点击等同于有效 CRM 询盘 | 引导点击仅记录引导事件，真实采购需求由销售核实或买家提交表单/来信后进入 CRM |

## 变更记录

| 日期 | 内容 |
| --- | --- |
| 2026-12-11 | 初版：完成推广活动与 UTM 双触点归因、AI 文案草稿与人工降级编辑、GSC 页面聚合同步与 SEO 优化待办设计 |
