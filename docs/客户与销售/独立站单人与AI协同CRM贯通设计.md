# 独立站单人与 AI 协同 CRM 贯通设计

> 本文档承接 [询盘CRM与分单设计](询盘CRM与分单设计.md)、[站点邮箱路由与收发归档设计](../邮件中心/站点邮箱路由与收发归档设计.md)、[报价订单履约与资金毛利设计](../交易履约/报价订单履约与资金毛利设计.md) 与 [AI员工整体方案设计](../AI员工/AI员工整体方案设计.md)，定义在双品牌独立站（`Poenyhome` 与 `SafetyBackpack`）已上线运营的前提下，面向 **「1 名真人 + AI 员工」** 运营模式的 CRM、品牌邮箱、快速报价与 AI 预审草拟全链路投产贯通方案。

---

## 1. 需求背景与建设意图（Intent & Why）

### 1.1 现状与核心矛盾

当前 TradeFlow 仓库已完成双品牌独立站商品主档、动态规格工作台、SSR 1:1 渲染与 AI 站群运维工具集的建设并投入日常运营；而下游的 `crm`、`mail`、`order/quote`、`notification` 模块虽已具备多部门企业级数据表与基础页面骨架，但尚未正式投产使用。

在实际按 **「1 名真人 + AI 员工」** 接手双独立站询盘与客户经营时，现有实现存在四处直接阻碍投产的断点：

1. **冷启动静默漏单与多人管控摩擦**：现有 [intake.service.ts](../../server/src/modules/crm/intake/intake.service.ts) 默认面向十余人销售团队设计（公海抢单、轮转、跨站撞单主管裁决、离职交接）。未配分单规则时新询盘落入无负责人的 `3=待裁决` 状态，既不触发内部通知，也不发买家收件确认回执；且已发通知的深链 `/crm/inquiries/{id}` 与前端实际路由 `/crm/inquiry` 不匹配，点击即 404。
2. **四模块割裂、单屏跟单闭环缺失**：现有 [InquiryDetailDrawer.vue](../../web/src/views/crm/inquiry/components/InquiryDetailDrawer.vue) 与 [AccountDetailDrawer.vue](../../web/src/views/crm/account/components/AccountDetailDrawer.vue) 偏静态只读（归因直接展示原始 JSON、无联系人增删改、无 WhatsApp/电话跟进小记录入），业务员查看询盘后需跨菜单跳去「邮件中心」找会话回信、跳去「报价管理」手工抄录 SKU 建报价并走多步提审审批。
3. **品牌邮箱与 CRM 双向联动差最后一公里**：[inbound.service.ts](../../server/src/modules/mail/inbound/inbound.service.ts) 入站新邮件转交 CRM 建单后，未将生成的 `accountId / contactId / opportunityId / ownerId` 回填至原 `mail_thread`；且当海外买家对已有业务邮件线程回信时，CRM 侧不会写入客户时间线、不会创建跟进待办，也不会推送新回信提醒。
4. **独立站前台附件留资与 AI 销售赋能空白**：双站前台表单尚未开放图纸/规格书附件上传，OEM/ODM 诉求仅拼成文本前缀；AI 员工虽已跑通 `DeepSeek-V4.1-Flash` 工具循环，但在 CRM 侧仅有两项只读查询，尚未承担新询盘垃圾初筛、买家背调、客户分级打标与首复/报价草稿准备。

### 1.2 目标、非目标与反目标

| 类别 | 内容 |
| --- | --- |
| **建设目标（Goals）** | 1. **双入口直通零漏单**：独立站表单（含图纸附件与 OEM 结构化字段）与品牌邮箱入站询盘在单人模式下直通归属本人「已接单」，实时推提醒、深链直达抽屉，可选发固定模板买家确认回执。<br>2. **AI 员工前置预审草拟**：新询盘入库自动异步触发「AI 外贸跟单专员」完成垃圾识别、买家域名/公开信息背调、客户评级标签建议、品牌首复邮件草稿及（有明确询价商品时）草稿报价单。<br>3. **CRM 单屏跟单指挥抽屉**：在一个抽屉内完成「看可读归因与 AI 背调 → 改稿一键发品牌邮件 → 一键转/发双语 PDF 报价单（支持单人自审直发） → 记跟进小记与维护联系人」，并接住买家后续邮件回信提醒。<br>4. **双站开箱投产联检**：提供站点直通策略、品牌邮箱健康度与 AI 跟单专员一键初始化及就绪度联检面板。 |
| **非目标（Non-Goals）** | 1. 本阶段不改动销售订单（`order_sales_order`）之后的生产排产、分批发货、锁汇与财务核销流程。<br>2. 不引入独立站在线支付结算（Checkout）或第三方外部 CRM（如 HubSpot/Salesforce）双向同步。<br>3. 不做企业微信外部客户好友聊天记录自动同步（企微仅作内部实时提醒通道）与阿里国际站询盘拉取。 |
| **反目标（Anti-Goals，即使技术跑通也视为失败）** | 1. **严禁 AI 未经真人确认直接对外发信或发报价**：AI 员工绝不能直接触发 SMTP 外发业务承诺或修改已冻结报价，所有对外邮件（固定无承诺收件回执除外）必须经真人点击发送。<br>2. **严禁增加单人日常点击负担**：在 1 人模式下不得要求先「裁决」再「认领」再「提审」再「自己批自己」。<br>3. **严禁污染历史导入与首复口径**：`import-legacy` 历史询盘导入不得触发买家自动回执、外部通知或 AI 批量扣费任务；固定模板自动回执不得记入 `first_response_at` 人工首复时长。 |

### 1.3 架构与合规约束（Constraints）

- **底座一致性**：严格遵守 `BaseEntity`（UUID v4 + 审计列 + 软删）、手写 TypeORM 迁移（`DB_SYNC` 关闭）、`SiteScopeService` 站点与负责人权限实时校验、写接口请求签名、前端 `N1Table` 与 `--n1-*` 视觉 Token。
- **AI 权限同化与预算门控**：AI 工具复用既有业务 Service，严格受主人与员工专属角色权限实时交集裁剪，统一走 `AiBudgetService` 月度账本串行记账；外部买家域名网页抓取须内置防 SSRF（阻断私网/回环/云元数据 IP、限制超时与响应体积）。
- **多团队平滑兼容**：单人直通模式通过站点级策略开关驱动；未来扩充多销售团队时，仅需关闭单站直通负责人即可无缝切回既有 `crm_routing_rule` 轮转/公海/跨站裁决机制，不破坏既有表结构与单元测试契约。

---

## 2. 建设路线比选（Approaches）

在方案论证阶段评估了三条可行路线，最终由业务方拍板选定 **方案 A**：

| 维度 | 方案 A：CRM 单屏指挥台 + 事件驱动 AI 预审草拟（已选定） | 方案 B：AI 悬浮球对话驱动 + 现有四模块页面轻改 | 方案 C：AI 高置信度自动首复直发 + 复杂单人工接管 |
| --- | --- | --- | --- |
| **核心机制** | 新询盘入库自动派单 AI 生成背调、回信草稿与报价草稿；重构 CRM 抽屉内嵌品牌发信、快速报价与跟进时间线，真人单屏一键改稿发出 | 保留 CRM/邮件/报价页面分离，主要扩充 AI 工具供真人在悬浮球对话查询并跳转各子模块发送 | 标准品询盘允许 AI 在夜间直接调用品牌 SMTP 自动回复参数与价格，仅定制单留人工审批 |
| **效率体验** | 打开一条询盘即可同屏审阅 AI 草稿、发邮件、发 PDF 报价、记小记，零跨菜单跳转 | 改动小，但处理日常多笔询盘与多轮回信时需在 4 个模块间频繁切换 | 跨时区首复最快（分钟级） |
| **风险控制** | 对客发信 100% 经真人把关，无幻觉报错安防合规标准或误回钓鱼邮件风险；可用固定模板回执保即时响应感 | 人工把关安全，但被动触发易遗漏跟进 | 投产初期大模型参数/MOQ/认证幻觉易造成商务纠纷并损伤品牌域名信誉 |
| **演进能力** | 架构完整，跑顺后可按站点/置信度平滑解锁方案 C 的半自动回复 | 后续仍需返工补齐 CRM 单屏工作流 | 初期护栏开发与异常处理成本高 |

---

## 3. 核心业务流程与决策归属

### 3.1 决策归属清单（用户拍板项 vs 架构默认决策项）

- **用户已拍板事项**：
  1. 运营组织按 **「1 名真人 + AI 员工」** 模式设计；
  2. 采用 **方案 A**，将独立站表单、品牌邮箱收发（`mail`）、CRM 客户商机跟进（`crm`）、快速报价单（`order/quote`）与 AI 员工（`ai`）一次性串通投产；
  3. **对外发信授权红线**：**未经真人显式授权，AI 员工在任何场景下绝不能擅自对外发送邮件**。
- **架构师默认决策（Builder Calls，审阅时可调整）**：
  1. **新增独立配置表 `crm_site_intake_policy`** 承载每站「直通默认负责人 + 绑定 AI 跟单专员 + 买家表单固定模板回执」，避免写入 `cms_site` 污染独立站内容发布快照；
  2. **固定模板买家回执标记为 `MAIL_MESSAGE_KIND.AUTO_REPLY (1)`**，仅在实时独立站表单提交且开启开关时入队发送，既给海外买家即时收件凭证，又严格不写入 `opportunity.first_response_at`；
  3. **AI 预审任务设为自动完结写草稿模式（`requireApproval = false`）**：AI 工具仅向 `crm_inquiry.ai_triage_snapshot` 与 `order_quote (status=DRAFT)` 写草稿建议，不创建阻塞式 `ai_approvals` 弹窗，真人直接在 CRM 询盘指挥抽屉内修改并点击「发送品牌邮件」或「发送报价 PDF」即完成最终采纳；
  4. **单人报价快捷自审直发与「邮件快回 + 正式发报价」状态机合一**：扩展 `QuoteSendDto` 支持 `autoApproveIfPermitted` 与自定义邮件正文 `bodyHtml`（补齐 `OrderQuoteMailSendHandler` 正文透传并归入同一 `MailThread`）。在抽屉页签一回复邮件并勾选附带报价 PDF 时：若所选报价尚处于 `DRAFT / READY_TO_SEND`，底层自动委托 `OrderQuoteService.send` 正式发报价链路（校验 `order:quote:send`、单人自审、绑定 `quote.mailMessageId`、SMTP `250 OK` 后冻结为 `3=SENT` 并推进商机至 `2=已报价`），确保买家只收一封定制邮件且下游可正常登记确认与转订单；若所选报价已是 `SENT` 冻结态，则仅作为普通附件重发，不变更报价状态；
  5. **公开表单多附件限额对齐跨海三级网关**：为兼容首尔边缘 Nginx 现网 `10m`、上海主服 Nginx `20m` 与 NestJS `15mb`（`rawBody: true` 内存防放大），前端与 DTO 统一限制**「最多 5 个文件、单文件 ≤ 5 MiB、单次原始附件总大小 ≤ 6.5 MiB」**（Base64 编码后总 JSON < 9.2 MiB，跨海零 `413` 阻断），同时将 `deploy/seoul-storefront/nginx.conf.template` 中 `/api/public/crm/` 的 `client_max_body_size` 调齐至 `20m` 留足余量；
  6. **公共邮箱个人买家与旧站历史导入询盘的按需懒补建激活**：入库阶段保持公共邮箱未填公司名时不盲目建脏企业主档（`accountId` 暂空），`import-legacy` 历史导入单保持原样；但抽屉内所有写操作（采纳 AI 画像标签、编辑客户分层、新增联系人、品牌回信、生成报价草稿、登记跟进小记）统一前置调用幂等 `ensureInquiryCrmContext(inquiryId, manager)`——缺失 `contactId / accountId / opportunityId` 时同事务自动补建（公司名优先取 AI 识别或人工输入，缺省取 `${fullName} (个人/待补公司)` 且 `emailDomain = null` 不参与同域归并）并回写询盘，保证 Gmail 买家单与旧站迁移历史单在单屏抽屉中 100% 可继续跟进转化。

### 3.2 全链路端到端闭环时序

```mermaid
sequenceDiagram
    autonumber
    actor Buyer as 海外买家
    participant SF as 独立站 Storefront / 品牌邮箱
    participant CRM as CRM 统一受理与跟单服务
    participant Outbox as PG Outbox Worker
    participant AI as AI 外贸跟单专员 (DeepSeek)
    participant Mail as Mail 品牌邮箱模块
    participant Quote as Order 快速报价模块
    actor Owner as 真人主理人 (1人)

    alt 独立站表单提交 (含图纸附件 / OEM 参数 / 双触点 UTM)
        Buyer->>SF: 提交询盘表单
        SF->>CRM: POST /api/public/crm/inquiries
    else 买家直发品牌邮箱 (如 sales@poenyhome.com)
        Buyer->>Mail: 发送邮件 -> IMAP 游标同步
        Mail->>CRM: CrmIntakeService.intake(sourceType=MAIL)
        CRM-->>Mail: 回填 mail_thread 的客户/联系人/商机/负责人
    end

    CRM->>CRM: 命中站点单人直通策略 -> 直接置为「已接单」并建「待首复」待办
    CRM->>Outbox: 同事务入队：①内部通知 ②附件扫描 ③(可选)买家固定模板回执 ④AI 询盘分诊派单
    Outbox-->>Owner: 推送站内 / 企微 / 悬浮球提醒（深链直达 /crm/inquiry?inquiryId=...）
    Outbox->>AI: 执行 ai.task.dispatch (bizRef = inquiry:{id})
    AI->>AI: 调用工具读取询盘与 PIM 规格 -> 背调买家域名 -> 判别垃圾风险 -> 生成客户标签与首复草稿 / 报价草稿
    AI->>CRM: 写回 ai_triage_snapshot (与可选 DRAFT 报价单)

    Owner->>CRM: 打开 CRM 单屏跟单指挥抽屉
    CRM-->>Owner: 同屏呈现：可读流量归因 + AI 背调与回信草稿 + 邮件会话 + 报价草稿
    Owner->>CRM: 微调草稿并点击「品牌邮箱发送」或「一键生成/核准发送双语报价 PDF」
    CRM->>Quote: (若发报价) 锁定/生成 PDF + 单人自审通过
    CRM->>Mail: 入队品牌 SMTP 发信 -> 250 OK 回调记录可核实 first_response_at 并推进商机阶段

    Buyer->>Mail: 后续回复该业务邮件线程 (In-Reply-To)
    Mail->>CRM: 命中既有商机线程 -> 写客户时间线 + 建「买家新回信待跟进」待办 + 推实时通知
```

---

## 4. 数据模型与迁移设计

新增手写迁移文件 `server/src/migrations/1799300000000-CrmSoloAiPipeline.ts`（遵循 ADR-004 / ADR-005，所有列 `snake_case`，部分唯一索引带 `WHERE deleted_at IS NULL`）。

### 4.1 新增站点受理与 AI 协同策略表 `crm_site_intake_policy`

```mermaid
erDiagram
    cms_site ||--o| crm_site_intake_policy : "site_id 按站唯一配置"
    ai_workers ||--o{ crm_site_intake_policy : "ai_worker_id 绑定跟单AI员工"
    crm_account ||--o{ crm_contact : "account_id 多联系人"
    crm_account ||--o{ crm_opportunity : "account_id 多项目商机"
    crm_opportunity ||--o{ crm_inquiry : "opportunity_id 询盘与AI分诊快照"
    crm_opportunity ||--o{ mail_thread : "opportunity_id 往来邮件会话"
    crm_opportunity ||--o{ order_quote : "opportunity_id 多版本报价单"

    crm_site_intake_policy {
        uuid id PK
        uuid site_id UK "逻辑外键 cms_site.id"
        boolean direct_assign_enabled "是否启用单人直通免认领"
        uuid direct_owner_id "直通默认负责人 system_users.id"
        boolean ai_triage_enabled "是否启用新询盘 AI 自动预审草拟"
        uuid ai_worker_id "绑定的 AI 跟单专员 ai_workers.id"
        boolean auto_Create_quote_draft "明确询价行时是否允许 AI 预建报价草稿"
        boolean auto_receipt_enabled "表单提交是否发送固定模板买家确认回执"
        uuid auto_receipt_sender_identity_id "回执发信身份 mail_sender_identity.id"
        jsonb auto_receipt_template_i18n "双语固定回执主题与正文模板"
    }
```

`crm_site_intake_policy` 字段明细：

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `site_id` | `siteId` | `uuid` | `NOT NULL` | 关联独立站 ID（部分唯一索引 `uk_crm_site_intake_policy_site`） |
| `direct_assign_enabled` | `directAssignEnabled` | `boolean` | `NOT NULL DEFAULT false` | 开启后新询盘直通归属 `direct_owner_id` 为「已接单」 |
| `direct_owner_id` | `directOwnerId` | `uuid` | `NULL` | 直通默认负责人（须为启用态真人账号且具备该站权限） |
| `ai_triage_enabled` | `aiTriageEnabled` | `boolean` | `NOT NULL DEFAULT false` | 开启后新询盘入库自动派发 AI 预审草拟任务 |
| `ai_worker_id` | `aiWorkerId` | `uuid` | `NULL` | 绑定的 AI 员工卡 ID（须 `owner_user_id = direct_owner_id`） |
| `auto_quote_draft_enabled` | `autoQuoteDraftEnabled` | `boolean` | `NOT NULL DEFAULT true` | 含明确 SKU/数量询盘是否允许 AI 自动创建 `DRAFT` 报价单 |
| `auto_receipt_enabled` | `autoReceiptEnabled` | `boolean` | `NOT NULL DEFAULT false` | 仅对实时独立站表单且含买家邮箱时发送确认收件回执 |
| `auto_receipt_sender_identity_id` | `autoReceiptSenderIdentityId` | `uuid` | `NULL` | 指定发信身份；为空时取该站默认 `mail_sender_identity` |
| `auto_receipt_template_i18n` | `autoReceiptTemplateI18n` | `jsonb` | `NOT NULL DEFAULT '{}'` | `{ en: { subject, bodyHtml }, "zh-CN": { subject, bodyHtml } }`，缺省使用内置品牌安全模板 |

### 4.2 扩展 `crm_account`（客户分层、标签与 AI 背调摘要）

| 新增列名 | TS 属性 | PG 类型 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `customer_tier` | `customerTier` | `smallint` | `NOT NULL DEFAULT 0` | `0`=未分级，`1`=A 级重点，`2`=B 级潜力，`3`=C 级常规，`4`=D 级观察/低意向 |
| `tags` | `tags` | `jsonb` | `NOT NULL DEFAULT '[]'` | 客户标签数组 `string[]`（如 `["OEM定制", "批发商", "欧美安防"]`） |
| `industry` | `industry` | `varchar(120)` | `NULL` | 客户所属行业/业务类型（如户外礼品渠道商、工业劳保分销商） |
| `ai_profile_summary` | `aiProfileSummary` | `text` | `NULL` | AI 背调沉淀的买家企业画像摘要（真人可编辑覆写） |

### 4.3 扩展 `crm_inquiry`（定制结构化元数据与 AI 预审草稿快照）

| 新增列名 | TS 属性 | PG 类型 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `customization_meta` | `customizationMeta` | `jsonb` | `NULL` | 结构化 OEM/ODM 诉求：`{ customizationType?: 'oem'\|'odm'\|'undecided', estimatedQuantity?: number, targetMarket?: string, customNotes?: string }` |
| `ai_triage_status` | `aiTriageStatus` | `smallint` | `NOT NULL DEFAULT 0` | `0`=未触发，`1`=分析中，`2`=已就绪，`3`=分析失败 |
| `ai_triage_task_id` | `aiTriageTaskId` | `uuid` | `NULL` | 最近一次关联 `ai_tasks.id`（便于跳转任务回放审计） |
| `ai_triage_snapshot` | `aiTriageSnapshot` | `jsonb` | `NULL` | AI 分诊产出快照（结构见 §5.4） |

---

## 5. 分模块详细方案设计

### 5.1 独立站前台增强：图纸附件上传与 OEM 结构化留资（`storefront/`）

1. **双表单附件上传能力开放**：
   - 在 [LegacyEnquiryForm.vue](../../storefront/components/legacy/LegacyEnquiryForm.vue)（`Poenyhome` 与 `SafetyBackpack` 1:1 还原表单）和通用 [InquiryForm.vue](../../storefront/components/InquiryForm.vue) 中新增可选「上传图纸 / 规格书附件（Attachments）」区域（保持双品牌原有 CSS 视觉类名与双语文案契合，不破坏 SEO 与页面布局结构）。
   - **前端与后端双重体积约束**：最多 5 个文件，**单文件 ≤ 5 MiB 且单次提交原始文件合计 ≤ 6.5 MiB**（Base64 编码后 JSON 总载荷 < 9.2 MiB，天然兼容首尔边缘 Nginx 现行 `10m`、NestJS `15mb` 与上海主服 `20m` 请求体限制；同时同步将 [deploy/seoul-storefront/nginx.conf.template](../../deploy/seoul-storefront/nginx.conf.template) 中 `/api/public/crm/` 的 `client_max_body_size` 调齐为 `20m`），允许扩展名 `.pdf`、`.png`、`.jpg`、`.jpeg`、`.webp`、`.doc`、`.docx`、`.xls`、`.xlsx`、`.zip`；读取为纯 Base64 字符串填入既有 `PublicInquirySubmitDto.attachments`，并纳入幂等指纹计算。
2. **OEM/ODM 结构化透传**：
   - `PublicInquirySubmitDto` 新增可选 `customizationMeta` 对象；`LegacyEnquiryForm.vue` 在 `oem` 模式下同时提交结构化 `customizationMeta: { customizationType, estimatedQuantity }` 与可读正文摘要，后端存入 `crm_inquiry.customization_meta` 并纳入 `payloadHash` 计算。

### 5.2 单人直通受理、深链修复与买家固定模板回执（`crm/intake`）

1. **单人直通分配决策**：
   - `CrmIntakeService.executeIntakeInTx` 优先读取当前站点的 `crm_site_intake_policy`：
     - 若 `directAssignEnabled === true` 且 `directOwnerId` 对应用户处于启用状态并通过 `SiteScopeService.assertSiteAccess`：
       - 默认分配结果为 `assignmentStatus = ACCEPTED (2)`、`ownerId = directOwnerId`、`acceptedAt = now`；
       - **单人免裁决归并**：当第 2 层身份匹配遇到共享邮箱（`info@`）或跨站同客户域名时，若候选既有客户的 `ownerId` 为空或同样等于 `directOwnerId`，自动归并至最近创建的该客户（或在仅共享邮箱无明确同名客户时直接新建独立联系人/商机归属 `directOwnerId`），**不再置为 `3=待裁决` 阻塞跟单**；仅当候选客户属于另一位启用真人销售时才进入 `3=待裁决`。
       - 直接创建 `CRM_TODO_TYPE.FIRST_REPLY (2)` 待首复待办，**同时调用 `NotificationService` 向 `directOwnerId` 发送新询盘实时提醒**（此前仅 `PENDING_ACCEPT` 发通知、`ACCEPTED` 漏发通知的缺陷一并修复）。
2. **通知深链全局对齐**：
   - 将 `CrmIntakeService` 与 `SlaCheckHandler` 中的询盘深链统一修正为 `/crm/inquiry?inquiryId={inquiry.id}`；前端 [crm/inquiry/index.vue](../../web/src/views/crm/inquiry/index.vue) 监听 `route.query.inquiryId` 自动加载并弹出该询盘的单屏跟单指挥抽屉。
   - **冷启动无主询盘告警兜底**：若未开启单人直通且分单落入 `UNASSIGNED` 或 `DISPUTED`（无 `finalOwnerId`），自动查询具备该站 `crm:inquiry:assign` 权限的启用管理员/主管（含 `super_admin`）发送「新询盘待分配/待裁决」通知，彻底消除零提醒黑洞。
3. **确定性买家表单收件确认回执**：
   - 仅当 `input.sourceType === CRM_INQUIRY_SOURCE.FORM`、买家填写了合法邮箱、`policy.autoReceiptEnabled === true` 且 `CrmMailPort` 已就绪并校验未命中抑制名单时：
     - 按询盘 `locale`（`zh*` 取中文，其余回退英文）渲染固定安全回执模板（包含品牌站名、受理编号 `inquiryNo`、所选商品名摘要与预计工作时间回复说明，**不含任何价格或规格承诺**）；
     - 经 `CrmMailPort` 新增的 `enqueueAutoReceiptMail` 入队 SMTP 发送，落库 `mail_message` 显式标记 `messageKind = MAIL_MESSAGE_KIND.AUTO_REPLY (1)`；
     - `SmtpSendHandler` 对 `messageKind === AUTO_REPLY` 的邮件在 `250 OK` 时**跳过回调 `FirstResponseService`**，严格保障人工首复 SLA 统计零注水。

### 5.3 品牌邮箱与 CRM 双向闭环补齐（`mail` ↔ `crm`）

1. **邮箱入站新建询盘回填线程上下文**：
   - 当 `MailInboundService` 捕获新外部邮件并调用 `CrmIntakeService.intake({ sourceType: MAIL, sourceMailMessageId })` 成功后，`CrmIntakeService`（或通过端口回调）将新询盘解析出的 `accountId`、`contactId`、`opportunityId`、`ownerId` 同步回写至该 `sourceMailMessageId` 所属的 `mail_thread`（仅填充原为空的字段），确保在 CRM 抽屉按 `opportunityId` 或 `inquiry.sourceMailMessageId` 查询时立刻展现原入站邮件全文与附件。
2. **已有业务线程收到买家新回信联动**：
   - 当 `MailInboundService.processOne` 命中已有 `replyChainThreadId`（非 `Sent` 文件夹且 `messageKind === BUSINESS`），且该 `mail_thread.opportunityId` 非空时：
     - 写入一条 `crm_activity_log`（`activityType = 'BUYER_MAIL_REPLIED'`，摘要含发件人与邮件主题，`metadata` 记 `mailThreadId` 与 `mailMessageId`）；
     - 若该商机下不存在未完成的同类型待办，自动为 `thread.ownerId` 创建一条 `crm_todo`（`todoType = CRM_TODO_TYPE.FOLLOW_UP_DUE (3)`，标题 `买家新邮件回复待跟进：{subject}`，截止时间为当前时刻 + 4 小时工作时）；
     - 经 `NotificationService` 向 `thread.ownerId` 推送实时通知（深链跳转对应商机最新询盘抽屉 `/crm/inquiry?opportunityId={opportunityId}`）。

### 5.4 AI 外贸跟单专员工具集与入站自动预审（`ai` ↔ `crm` / `order`）

1. **事件驱动幂等派单**：
   - 在 `CrmIntakeService` 新询盘事务提交点（`import-legacy` 除外），若站点 `crm_site_intake_policy.aiTriageEnabled === true` 且 `aiWorkerId` 有效：
     - 将 `crm_inquiry.ai_triage_status` 置为 `1 (分析中)`；
     - 通过跨模块轻量端口 `CrmAiTriagePortRegistry`（由 `AiModule` 在 `onModuleInit` 注册实现，保持 `crm` 与 `ai` 无循环依赖）在同一事务创建 `AiTaskEntity`（`triggerType = AI_TASK_TRIGGER.EVENT`、`bizRef = 'inquiry:' + inquiryId`、`requireApproval = false`）并入队 `ai.task.dispatch`（幂等键 `ai-task:${task.id}`，且同一 `bizRef` 自动触发防重）。
     - 若 AI 员工停用、月度预算耗尽或模型调用异常，捕获并降级将 `ai_triage_status` 置为 `3 (分析失败)`，**绝不阻塞或回滚买家询盘入库**；真人在抽屉内可随时点击「重新 AI 预审」手动重派。
2. **新增 5 项 CRM 与销售协同受控工具（`server/src/modules/ai/executor/crm-sales.tools.ts`）**：

| 工具名 | 所需权限点 | 职责与安全边界 |
| --- | --- | --- |
| `get_inquiry_full_context` | `crm:inquiry:query` | 按 `inquiryId` 或 `inquiryNo` 读取询盘全文、OEM 结构化诉求、可读归因、明细 SKU 在 PIM 中的完整双语技术规格/MOQ/参考价、关联客户历史询盘/商机与最近 5 封往来邮件摘要（强制校验 `SiteScopeService`） |
| `research_buyer_company` | `crm:account:query` | 输入买家邮箱域名/公司名/国家：先查站内历史同域客户与商机，再对非公共邮箱域（排除 gmail/yahoo/qq/163 等）执行安全公开官网首页/About 页摘要抓取（仅限 `http/https` 80/443 端口、DNS 解析后校验阻断私网/回环/链路本地/云元数据 IP 防 SSRF、禁止跨域重定向到内网、超时 6 秒、仅读取 `text/html` 前 64 KiB 提取纯文本标题与正文摘要；网络不通时静默降级返回域名结构信息） |
| `save_inquiry_ai_triage` | `crm:inquiry:update` | 将结构化分诊结论写入 `crm_inquiry.ai_triage_snapshot` 并置 `ai_triage_status = 2`：包含 `spamRisk`（`LOW`/`MEDIUM`/`HIGH`）、`intentScore`（0~100）、`suggestedValidity`（建议有效/无效及理由，**不直接改写正式 `validityStatus`**）、`suggestedTier`（1~4）、`suggestedTags`、`buyerProfileSummary`、`keyQuestions`（买家核心关注点）、`draftReplySubject`、`draftReplyBodyHtml`；若关联客户 `aiProfileSummary` 为空则顺带写入初版画像 |
| `create_quote_draft_from_inquiry` | `order:quote:create` | 当询盘存在关联商机与询价商品行且策略允许时，调用 `OrderQuoteService.create` 基于询盘 SKU 快照与 PIM 参考价生成 `status = DRAFT` 的报价单草稿（若该询盘已生成过未删除草稿则幂等复用更新），并将 `draftQuoteId` / `quoteGroupNo` 记入 `ai_triage_snapshot` |
| `list_pending_crm_followups` | `crm:opportunity:query` | 查询主人名下待首复询盘、临期/逾期跟进商机与最新买家回信未跟进列表，供真人在 AI 悬浮球对话巡检与批量起草跟进话术 |

   `ai_triage_snapshot` 标准 JSON 结构：
   ```json
   {
     "analyzedAt": "2026-12-25T14:30:00.000Z",
     "spamRisk": "LOW",
     "intentScore": 85,
     "suggestedValidity": 1,
     "validityReason": "企业域名与安防劳保行业吻合，明确询问洗眼器壁挂款 200 台起订交期",
     "suggestedTier": 2,
     "suggestedTags": ["劳保分销商", "标准品批量"],
     "suggestedIndustry": "工业安全与应急防护设备分销",
     "buyerProfileSummary": "域名安全检测为北美劳保用品渠道商，主营工厂应急洗眼与消防耗材。",
     "draftReplySubject": "Re: Enquiry INQ-20261225-0012 - Wall-Mounted Eyewash Specifications & Lead Time",
     "draftReplyBodyHtml": "<p>Dear ...</p>",
     "draftQuoteId": "uuid-optional",
     "draftQuoteGroupNo": "QT-20261225-0003"
   }
   ```

3. **内置「AI 外贸跟单专员」技能模板**：
   - 在 AI 技能内置模板中新增 `crm_inquiry_copilot`（`source = 'builtin'`，挂载上述 5 项工具 + `search_products` + `get_product_detail`），内置严密防幻觉提示词纪律：**所有技术参数、材质、认证标准、MOQ 与参考价格必须以 `get_inquiry_full_context` / `get_product_detail` 查回的站内 PIM 事实为准；PIM 未登记的价格或认证一律在回信草稿中留出 `[待确认单价/认证]` 占位符提醒真人填写，严禁编造合规认证（如 ANSI/CE/FDA）或承诺交期**。

### 5.5 CRM 单屏跟单指挥抽屉（`web/src/views/crm/` + 聚合接口）

将原 `720px` 只读 [InquiryDetailDrawer.vue](../../web/src/views/crm/inquiry/components/InquiryDetailDrawer.vue) 升级为 `960px` **单屏跟单指挥抽屉**，顶部固定「买家/站点/商机阶段状态栏 + 可读化流量归因卡片」，下方分为三个高密度实操页签：

1. **顶部：可读化流量归因与定制诉求条**：
   - 将 `sourceSnapshot` 解析为直观标签组：`首触来源（如 Google 自然搜索 / Google Ads gclid / 直接访问）`、`广告活动 utm_campaign / 关键词 utm_term`、`首次落地页路径`、`提交页路径`；
   - 若存在 `customizationMeta`，醒目展示 `OEM/ODM 类型` 与 `预估定制数量` 徽章；右上角保留「查看原始归因 JSON」折叠按钮供排查。
2. **页签一：AI 预审与品牌邮件会话（默认激活）**：
   - **AI 预审卡片**：展示分析状态（分析中支持轮询/手动刷新，失败或未触发支持一键「触发 AI 预审」）、垃圾风险等级、意向分、买家背调摘要与建议等级/标签；提供**「一键采纳画像与标签」**（写回 `crm_account` 的等级/标签/行业/画像摘要）或**「采纳标记为无效垃圾询盘」**快捷按钮。
   - **往来邮件流与内嵌快回编辑器**：直接拉取该询盘/商机关联的 `MailThread` 消息时间线（含入站原邮件、已发邮件及投递状态 `SMTP_ACCEPTED / QUEUED / UNKNOWN`）；底部内嵌富文本/HTML 回复框，**默认自动填入 AI 生成的 `draftReplySubject` 与 `draftReplyBodyHtml`**，可选发信身份（默认取该站主发信身份），可勾选「附带当前商机报价单 PDF」（列出已生成 PDF 或待发送的该商机报价版本），点击**「使用品牌邮箱发送」**：
     - 调用 `POST /api/crm/inquiries/:id/reply-mail`（前置执行 `ensureInquiryCrmContext` 确保客户/联系人/商机齐备）；
     - **与正式报价状态机合一**：
       - 若未勾选报价单，或勾选的是**已处于 `3=SENT` 冻结态**的历史报价版本：经 `CrmMailPort` 直接入队一对一品牌 SMTP 发送（若附带历史已发报价则引用其冻结 `pdfStorageKey`），商机若处于 `0=待确认` 则同事务推进至 `1=需求确认`；
       - 若勾选的是**尚处于 `0=DRAFT` 或 `2=READY_TO_SEND`** 的未发出报价版本：接口二次校验操作人持有 `order:quote:send`，委托 `OrderQuoteService.send`（透传当前编辑好的 `subject` + `bodyHtml` 及 `autoApproveIfPermitted: true` 单人自审标志；补齐 `OrderQuoteMailSendHandler` 优先消费自定义 `bodyHtml` 并归并至该商机 `MailThread`），使买家只收到一封「定制回复正文 + 双语报价 PDF」邮件，且在 Worker SMTP `250 OK` 后同步将该报价版本正式冻结为 `3=SENT`、推进商机至 `2=已报价`，无缝衔接后续买家确认与转销售订单；
     - Worker SMTP `250 OK` 后自动按既有链路回写 `opportunity.firstResponseAt` 并自动完成该询盘下未关闭的「待首复」待办。
3. **页签二：快速报价单（PI / 双语 PDF）**：
   - 展示当前商机关联的 `OrderQuote` 列表（含 AI 预建的草稿版本）；
   - 提供**「从询盘商品一键生成报价草稿」**按钮（`POST /api/crm/inquiries/:id/quote-draft`：前置执行 `ensureInquiryCrmContext` 自动补齐缺失的客户/商机，将 `crm_inquiry_item` 中的标准 SKU 快照行自动匹配 PIM 当前版本与参考价，无 SKU 的定制行自动转为 `isCustom = true` 的 OEM 报价行，填入站点默认币种 `USD`、默认贸易术语 `FOB` 与 15 天有效期生成草稿）；
   - 支持在抽屉内直接调起复用的报价编辑弹窗修改单价/运费/条款、一键生成并预览双语 PDF、以及**「一键核准并邮件发送给买家」**（发送弹窗默认带入 AI 回复草稿正文，对持有 `order:quote:approve` 的单人主理人自动合并自审与邮件投递，SMTP `250 OK` 后冻结为 `SENT` 并推进商机至 `2=已报价`）。
4. **页签三：客户档案、联系人与跟进时间线**：
   - **懒补建无感衔接**：对于 Gmail 等公共邮箱未填公司名的新询盘或 `import-legacy` 迁移的旧站历史询盘，首次在本页签（或通过「一键采纳画像标签」）保存客户分层、新增联系人或记跟进时，`ensureInquiryCrmContext` 自动补建关联客户（缺省名为 `${fullName} (个人/待补公司)`，`emailDomain = null`）、联系人与商机，历史询盘也可直接激活转化为在跟进商机；
   - **快捷登记跟进小记**：选择渠道（`WhatsApp` / `电话` / `邮件外部沟通` / `线下会面` / `内部备注`）、填写跟进内容、可选同步更新商机阶段与「下次跟进时间」（设置下次跟进时间自动生成 `crm_todo` 到期提醒）；
   - **客户分层与联系人即时维护**：同屏修改客户等级（A/B/C/D）、增删标签、编辑行业/官网/公司名，以及新增/编辑/设为主联系人/删除联系人（同步维护 `crm_contact_identity` 邮箱、电话与 WhatsApp 身份）；[AccountDetailDrawer.vue](../../web/src/views/crm/account/components/AccountDetailDrawer.vue) 同步复用该联系人管理与跟进小记组件。

### 5.6 双站投产配置与就绪度联检面板（`web/src/views/crm/settings/`）

在 [crm/settings/index.vue](../../web/src/views/crm/settings/index.vue) 将首个默认页签设为**「单人 + AI 投产配置与联检」**（原分单规则、SLA、离职交接保留在后续页签供未来团队扩展使用）：

1. **双站投产就绪度联检卡片（Readiness Check）**：
   - 逐站（`Poenyhome`、`SafetyBackpack` 等全部启用独立站）实时检查四项投产要素并亮灯（绿灯就绪 / 黄灯可选未开 / 红灯缺失阻断）：
     - ① **站点与公开表单状态**：`cms_site.status === ACTIVE` 且已有生效发布快照；
     - ② **单人直通承接人**：`directAssignEnabled` 已开启且 `directOwnerId` 账号启用、拥有该站权限；
     - ③ **品牌邮箱收发链路**：该站已绑定启用态 `mail_route_rule`、对应 `mail_mailbox` 健康状态正常（`healthStatus === 1`）且已配置默认 `mail_sender_identity`（未就绪时提供一键跳转 `/mail/routing` 配置按钮）；
     - ④ **AI 跟单专员装配**：系统已有可用 `GrowthAiProvider` 模型配置，且该站绑定的 `aiWorkerId` 启用并持有 CRM/PIM/报价草稿所需权限。
2. **一键初始化「AI 外贸跟单专员」**：
   - 提供 `POST /api/crm/intake-policies/bootstrap-ai-worker` 接口与前端一键按钮：以当前登录主理人为 `ownerUserId`，幂等创建（或补齐权限与技能）名为「AI 外贸跟单专员」的员工卡（自动授予当前主人已持有的 `crm:inquiry:query/update`、`crm:account:query`、`crm:opportunity:query`、`pim:product:query`、`order:quote:create/query` 权限子集，绝不授予任何删除、合并或邮件外发权限），挂载内置技能 `crm_inquiry_copilot`，并可一键绑定至全部站点策略。

---

## 6. 接口、权限点、错误码与 Outbox 契约

### 6.1 新增与扩展 HTTP 接口清单

| 方法与路径 | 说明 | 权限点 / 装饰器 |
| --- | --- | --- |
| `POST /api/public/crm/inquiries` | （扩展既有）新增支持 `customizationMeta` 结构化定制参数，保持 `attachments` 私有扫描与幂等兼容 | `@Public()` + `@RateLimit()` |
| `GET /api/crm/intake-policies` | 获取各站点「单人直通 + AI 预审 + 自动回执」策略及四维投产就绪度联检报告 | `crm:routing:manage` |
| `PUT /api/crm/intake-policies/:siteId` | 保存单站直通负责人、AI 跟单专员与买家自动回执模板配置 | `crm:routing:manage` |
| `POST /api/crm/intake-policies/bootstrap-ai-worker` | 为当前主理人幂等创建/补齐「AI 外贸跟单专员」员工卡与内置跟单技能包 | `crm:routing:manage` |
| `POST /api/crm/inquiries/:id/trigger-ai-triage` | 手动触发或重跑单条询盘的 AI 预审与草稿生成任务 | `crm:inquiry:update` |
| `POST /api/crm/inquiries/:id/adopt-ai-triage` | 一键采纳 AI 建议的客户等级、标签、行业画像或有效性判定（无客户主档时自动懒补建） | `crm:inquiry:update` |
| `POST /api/crm/inquiries/:id/reply-mail` | 在询盘指挥抽屉直接以站点品牌邮箱发送回复（支持合并正式发出草稿报价 PDF 或重发已冻结报价 PDF）并联动商机阶段 | `crm:inquiry:update`（内部同时校验 `mail:message:send`，涉及未发出报价时校验 `order:quote:send`） |
| `POST /api/crm/inquiries/:id/quote-draft` | 基于询盘商品快照行与定制参数一键创建（或返回既有未发出）商机报价单草稿（缺客户/商机自动懒补建） | `crm:inquiry:update`（内部同时校验 `order:quote:create`） |
| `POST /api/crm/follow-ups` | 登记人工跟进小记（WhatsApp/电话/备注等），可选同步推进商机阶段与下次跟进待办 | `crm:opportunity:update` |
| `POST /api/crm/inquiries/:id/ensure-account` | 为公共邮箱个人买家或旧站历史导入询盘显式/幂等补建关联客户、联系人与商机 | `crm:account:update` |
| `POST /api/crm/accounts/:accountId/contacts` | 在客户档案下新增联系人及多渠道身份（邮箱/电话/WhatsApp） | `crm:account:update` |
| `PUT /api/crm/contacts/:contactId` | 编辑联系人信息、主联系人标记与多渠道身份 | `crm:account:update` |
| `DELETE /api/crm/contacts/:contactId` | 软删除非唯一关联联系人（清理其渠道身份唯一占位） | `crm:account:update` |
| `POST /api/order/quotes/:id/send` | （扩展既有 `QuoteSendDto`）支持 `autoApproveIfPermitted?: boolean` 单人低毛利自审直发，并在 `OrderQuoteMailSendHandler` 透传自定义 `bodyHtml` | `order:quote:send` |

> **权限点收敛原则**：本设计全部复用既有 `crm:*`、`mail:*`、`order:*`、`ai:*` 权限点（跨模块聚合动作在 Service 层显式二次校验对应下游权限码，如抽屉发邮件同时校验当前用户具备 `mail:message:send`），无需膨胀新的顶层权限模块。

### 6.2 新增错误码（`server/src/modules/crm/error-codes.ts`，段位 `006`）

| 子域 | 常量名 | 错误码 | 默认中文文案 |
| --- | --- | --- | --- |
| `001` 客户联系人 | `CONTACT_IDENTITY_CONFLICT` | `600100004` | 该联系方式已绑定至其他联系人，请核对或合并客户 |
| `001` 客户联系人 | `CONTACT_PRIMARY_DELETE_FORBIDDEN` | `600100005` | 请先指定其他主联系人后再删除当前主联系人 |
| `002` 询盘受理 | `INQUIRY_MAIL_PORT_UNAVAILABLE` | `600200007` | 站点品牌邮箱尚未配置就绪，请先在投产设置中完成邮箱绑定 |
| `002` 询盘受理 | `INQUIRY_RECIPIENT_EMAIL_MISSING` | `600200008` | 当前询盘联系人未填写邮箱，无法通过邮件通道回复 |
| `005` 规则与投产策略 | `INTAKE_POLICY_OWNER_INVALID` | `600500002` | 直通默认负责人不存在、已停用或无该站点访问权限 |
| `005` 规则与投产策略 | `INTAKE_POLICY_AI_WORKER_INVALID` | `600500003` | 绑定的 AI 员工不存在、已停用或不属于当前直通负责人 |

### 6.3 Outbox 与跨模块端口契约

1. **复用既有 `ai.task.dispatch`**：新询盘触发 AI 预审不新造重复 Worker 队列，直接通过 `CrmAiTriagePort` 调用 `AiTaskService` 标准事务派单接口写入 `ai_tasks`（`bizRef = 'inquiry:' + inquiryId`）与 `ai.task.dispatch` Outbox 任务，完整继承 `AgentLoopService` 的 DeepSeek 思维链兼容、步数熔断、月度预算串行扣减与事件流回放。
2. **扩展 `CrmMailPort`**：
   - 新增 `enqueueAutoReceiptMail`（标记 `messageKind = AUTO_REPLY`，不触发首复回调）；
   - 新增 `listThreadsByOpportunity(siteId, opportunityId, sourceMailMessageId, userId)` 供 CRM 单屏指挥抽屉按数据范围安全读取往来邮件消息流，保持 `crm` 不直接耦合 `mail` 内部仓储细节。

---

## 7. 留给实现阶段自主裁量的工程细节（Left to the Builder）

1. **抽屉内部视觉排版**：在严格消费 `--n1-*` 设计 Token 与 `N1Table` 的前提下，960px 抽屉内顶部摘要与三个 Tabs 的卡片间距、折叠过渡及富文本/HTML 邮件正文的轻量编辑控件形态（纯文本自动转段落 `<p>` 或轻量格式化工具栏）由实现者按现有 Element Plus 组件栈干净落地，无需引入重型第三方富文本依赖。
2. **买家官网抓取 HTML 清洗细节**：`research_buyer_company` 工具内部如何剥离 `<script>/<style>` 标签提取 `<title>`、`<meta name="description">` 与正文前 3000 字符纯文本，由实现者封装独立纯函数并配齐 SSRF 与超时单测。
3. **默认双语收件确认回执文案**：当站点未自定义 `autoReceiptTemplateI18n` 时使用的中英标准商务回执 HTML 模板样式，由实现者编写简洁无外链图片的响应式内联样式模板。

---

## 8. 边界异常与验收标准（DoD）

### 8.1 关键边界与安全校验

- **未经授权禁止 AI 擅自外发邮件（三层纵深硬防线）**：
  1. **工具与 MCP 层物理无直发入口**：`AiToolRegistry` 与 `/api/ai/mcp` 不提供任何绕过人工确认直调 SMTP/ESP 的发信工具，AI 仅能写入 `ai_triage_snapshot` 草稿字段与 `DRAFT` 状态报价单；
  2. **专属角色零外发权限 + 服务账号发信门禁**：`bootstrap-ai-worker` 严禁授予 `mail:message:send`、`mail:campaign:send`、`order:quote:send`、`crm:recommendation:send`；同时在 `MailMessageService` / `MailCrmPortService` 出站入队入口增加**服务账号硬校验**——若调用主体为 `system_users.is_ai === true` 且无已批准的对应 `ai_approvals` 授权凭证，直接抛出业务异常拒绝入队，从底层杜绝误配权限后 AI 擅自外发邮件；
  3. **固定模板回执默认关闭**：`crm_site_intake_policy.auto_receipt_enabled` 默认 `false`，仅在主理人显式开启后对独立站实时表单生效。
- **防 SSRF 与慢速响应拖垮 Worker**：`research_buyer_company` 必须对目标域名执行 `dns.lookup({ all: true })`，凡解析结果含 `127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`::1`、`fc00::/7`、`fe80::/10` 立即拒绝请求并回退纯文本域名分析；`redirect: 'manual'` 每次跳转均须重跑同级 IP 校验。
- **跨站数据隔离（UAT A01）**：单屏抽屉聚合返回邮件会话、报价版本与 AI 分诊快照时，每一子项均须通过 `SiteScopeService` 校验 `siteId` 与负责人访问权；`Poenyhome` 与 `SafetyBackpack` 同客户跨站存在两条商机时，低权限账号绝不可借抽屉穿透看到未授权站点的邮件正文或报价单。
- **表单提交高可用降级**：即使站点未配品牌邮箱、AI 模型额度耗尽或通知通道异常，独立站买家提交询盘表单仍必须 100% 成功入库并返回 `inquiryNo`。

### 8.2 验收标准

1. **自动化门禁全绿**：根目录 `pnpm check`（server / web / storefront Lint + 类型检查 + 单元测试 + 后端 API e2e）全部通过，迁移 `1799300000000-CrmSoloAiPipeline` 正向执行与 `revert` 回滚均可干净重跑。
2. **双站前台留资验收**：在 `Poenyhome`（含 `/en/oem-odm` 定制表单）与 `SafetyBackpack` 提交带 PDF/图片附件及 UTM 参数的询盘，附件进入私有存储并完成安全扫描，`customizationMeta` 与双触点归因结构化落库。
3. **单人 + AI 自动预审闭环验收**：开启站点单人直通与 AI 跟单专员后，新询盘（表单及 IMAP 入站邮件）自动归属主理人「已接单」、推送深链直达 `/crm/inquiry?inquiryId=...`、自动派发 `AiTask` 产出垃圾风险评估 + 买家背调 + 品牌回信草稿 + 报价草稿，且历史导入接口 `import-legacy` 零误触发。
4. **单屏改稿回信与快速报价验收**：在 CRM 指挥抽屉内一键采纳客户标签、编辑 AI 草稿并发出品牌回复邮件（SMTP 成功后准确回写 `firstResponseAt` 且买家回执不注水）、一键从询盘生成双语 PDF 报价并单人自审发出、买家邮件回信后自动触发 CRM 时间线与待办提醒。
