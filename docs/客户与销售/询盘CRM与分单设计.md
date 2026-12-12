# 询盘 CRM 与分单设计

> 本文档定义 TradeFlow 客户与销售（`crm`）模块的设计方案，对应 [外贸平台整体架构设计 v2.0](../2026-12-11-外贸平台整体架构设计-v2.0.md) §7.3、[一期实施计划](../2026-12-11-外贸平台一期实施计划.md) `CR-01` / `CR-02` / `CR-03`，并依赖 Stage 0 的 [站点权限与S3存储运维设计](../基础设施/站点权限与S3存储运维设计.md) 与 Stage 1 的 PIM / CMS / Growth 模块。

## 1. 需求背景

多独立站与企业邮箱接入后，海外买家可能通过不同独立站表单、站点邮箱或线下渠道联系企业，同一家海外采购公司也可能同时推进多个不同的采购项目。传统外贸管理中常见五大痛点：

1. **线索与客户混淆**：同一买家跨站重复咨询或换用不同邮箱联系时，要么创建重复客户档案导致撞单，要么强行覆盖原负责人上下文。
2. **状态混用导致报表失真**：把“是否分配”、“是否有效垃圾询盘”和“商机推进阶段”揉成一个状态字段，无法准确统计有效率与响应时长。
3. **并发认领与跨站越权**：公海抢单并发冲突；业务员通过搜索或通知链接看到未授权站点或他人的客户详情。
4. **首复时间注水**：系统自动回执或站内操作被误记为“已回复”，掩盖了真实对客响应延迟。
5. **离职交接断层**：业务员离职后账号未即时失权，客户历史会话与开放商机无人承接。

本设计通过分离业务对象与三维度状态、三层去重匹配、原子条件认领、工作日历 SLA 与离职交接体系解决上述问题。

## 2. 模块段位登记

遵循 [新模块接入指南](../指南/新模块接入指南.md) 与 [统一响应与异常处理设计](../指南/统一响应与异常处理设计.md)：

| 登记项 | 登记值 | 说明 |
| --- | --- | --- |
| 模块注册名 | `crm` | `server/src/modules/crm/` |
| 权限前缀 | `crm:` | 启动期经 `PermissionRegistry.registerModule` 校验 |
| 数据表前缀 | `crm_` | 全部业务表以 `crm_` 开头，snake_case 命名 |
| 错误码模块段 | `006`（`600x00yyy`） | 子域 `001`~`006` 归属本设计，`007`~`009` 归属 [售后定向推荐与复购设计](../客户经营/售后定向推荐与复购设计.md) |
| 种子固定 ID 段 | `00000000-0000-4000-8000-000000000401` ~ `…0499` | 默认工作日历与 SLA 策略种子（合法 UUID v4） |

## 3. 核心业务规则

### 3.1 业务对象关系（一客多项目、一商机多询盘）

```mermaid
erDiagram
    crm_account ||--o{ crm_contact : "account_id 企业下多联系人"
    crm_contact ||--o{ crm_contact_identity : "contact_id 邮箱/WhatsApp等身份"
    crm_account ||--o{ crm_opportunity : "account_id 多采购项目商机"
    crm_opportunity ||--o{ crm_inquiry : "opportunity_id 关联多笔询盘"
    crm_inquiry ||--o{ crm_inquiry_item : "inquiry_id 询价商品快照"
    crm_inquiry ||--o{ crm_inquiry_attachment : "inquiry_id 私有附件"
    crm_opportunity ||--o{ crm_todo : "opportunity_id 跟进待办"
    crm_opportunity ||--o{ crm_activity_log : "opportunity_id 活动时间线"

    crm_account {
        uuid id PK
        varchar account_no UK
        varchar company_name
        varchar email_domain
        uuid owner_id "客户主负责人"
    }

    crm_contact {
        uuid id PK
        uuid account_id "可空(先有联系人后补公司)"
        varchar full_name
        varchar primary_email
    }

    crm_inquiry {
        uuid id PK
        varchar inquiry_no UK
        uuid site_id
        varchar source_type "FORM/MAIL/MANUAL"
        varchar submission_key "站点表单幂等键"
        smallint assignment_status "0待分配 1待接单 2已接单 3待裁决"
        smallint validity_status "0待判定 1有效 2无效 3重复"
        uuid opportunity_id
        uuid owner_id
    }

    crm_opportunity {
        uuid id PK
        varchar opp_no UK
        uuid account_id
        uuid primary_contact_id
        uuid origin_site_id
        uuid owner_id
        smallint stage "0待确认 1需求确认 2已报价 3谈判 4成交 5丢单"
        timestamptz first_response_at "可核实首次人工对客回复"
    }
```

### 3.2 统一受理与三层去重匹配规则

```mermaid
flowchart TD
    A["入口: 独立站表单 / 站点邮件 / 销售手工登记"] --> B{"第1层: 请求/消息级去重"}
    B -- "表单同 site_id + submission_key 且载荷一致" --> C["幂等返回原 inquiry_no"]
    B -- "同键但载荷不一致" --> D["拒绝覆盖并提示幂等冲突"]
    B -- "新受理请求" --> E["单事务写入 crm_inquiry + 快照行 + 附件隔离态"]
    E --> F{"第2层: 联系人/企业身份匹配"}
    F -- "唯一命中 crm_contact_identity" --> G["自动关联既有联系人与公司"]
    F -- "命中共享邮箱/同名/仅公司域名重合" --> H["创建 crm_match_review 待人工核对"]
    F -- "无匹配" --> I["新建联系人(必要时新建客户公司)与身份"]
    G & I --> J{"第3层: 采购项目归并"}
    J -- "存在开放中且同项目上下文商机" --> K["关联原商机, 保留原商机负责人"]
    J -- "独立新需求或无开放商机" --> L["新建独立 crm_opportunity 并执行分单"]
    H --> M["主管人工审核合并/拆分并触发分单"]
    K & L --> N["同事务写入 crm_todo + Outbox 通知与附件扫描任务"]
```

核心细则：

1. **表单受理安全与快照冻结**：
   - `POST /api/public/crm/inquiries`（`@Public()` + `@RateLimit()`）校验 `siteId` 必须处于启用状态；若传入 `productId`/`skuId`，校验在 PIM 未停用且在该站有效，同时冻结 `pim_sku_version_id` 与规格摘要至 `crm_inquiry_item`（也允许买家填写无 SKU 的纯自定义咨询文本）。
   - 完整冻结 Growth 透传的 `first_touch` 与 `submit_touch`（`utm_*`、`gclid`/`fbclid` 等点击 ID 与 `first_landing_url`）。
   - 表单附件存入 `private/crm/inquiries/{siteId}/{inquiryId}/{attId}`，初始 `scan_status = 0 (待扫描)`，入队异步安全扫描后才允许业务下载。
   - **通知失败不回滚受理**：表单提交与 Outbox 入队同事务提交后立即向买家返回受理编号，即使企微通知后续发送失败，询盘与工作台待办依然完整可用。
2. **三层匹配审计**：人工处理 `crm_match_review` 执行合并联系人/公司、拆分商机或补录身份时，必须填写操作原因并写入 `crm_activity_log`。

### 3.3 分离状态机、分单规则与并发原子认领

```mermaid
stateDiagram-v2
    state "分配状态 (assignment_status)" as AState {
        [*] --> UNASSIGNED: "0=待分配"
        UNASSIGNED --> PENDING_ACCEPT: "1=待接单 (按规则/轮转分派)"
        UNASSIGNED --> DISPUTED: "3=待裁决 (跨站撞单/无匹配)"
        PENDING_ACCEPT --> ACCEPTED: "2=已接单 (销售原子认领)"
        PENDING_ACCEPT --> PENDING_ACCEPT: "超时自动改派或主管改派"
        DISPUTED --> PENDING_ACCEPT: "主管裁决指定责任人"
    }

    state "商机阶段 (stage)" as OState {
        [*] --> NEW: "0=待确认"
        NEW --> QUALIFYING: "1=需求确认 (接单后登记下一步)"
        QUALIFYING --> QUOTED: "2=已报价 (正式报价有对外发送证据)"
        QUOTED --> NEGOTIATING: "3=谈判中"
        NEGOTIATING --> WON: "4=成交 (确认报价幂等转单)"
        QUALIFYING --> LOST: "5=丢单 (记录原因)"
        QUOTED --> LOST: "5=丢单"
        NEGOTIATING --> LOST: "5=丢单"
        LOST --> QUALIFYING: "获授权主管执行重开"
    }
```

分单与并发控制规则：

1. **分离三状态**：`assignment_status`（分配流转）、`validity_status`（`0=待判定` / `1=有效` / `2=无效垃圾` / `3=重复`）、`opportunity.stage`（销售阶段）相互正交。只有 `validity_status = 1` 且非重复的商机计入漏斗转化与有效率分母。
2. **分单规则引擎（`crm_routing_rule`）**：按 `priority` 升序匹配 `site_id`、询盘 `locale`、买家国家/地区，支持三类动作：`ASSIGN_USER`（指定人员）、`ROUND_ROBIN`（基于 `crm_routing_cursor` 轮转可接单且非休假替补列表成员）、`PUBLIC_POOL`（入公海）。无规则命中、候选人全部停用/休假、或跨站命中同一公司不同负责人时，直接置为 `3=待裁决` 交授权主管队列。
3. **原子条件认领**：销售认领公海询盘或确认待接单询盘时，在事务内执行条件更新（`WHERE id = :id AND deleted_at IS NULL AND assignment_status IN (0, 1) AND (owner_id IS NULL OR owner_id = :userId)`），`affected === 0` 时立即抛出 `CRM_INQUIRY_ALREADY_CLAIMED` 并发冲突提示，保证绝不双人同时抢单成功。
4. **跨站撞单信息隔离**：当触发跨站冲突提示时，系统仅向原低权限销售提示“存在跨站关联待主管裁决”，候选客户的跨站明细仅对获双方授权的主管或老板开放。
5. **改派联动**：主管改派负责人时，在单事务内同步更新 `crm_inquiry.owner_id`、`crm_opportunity.owner_id` 及全部未关闭 `crm_todo.assignee_id`（`status IN (0, 1)`），同时触发旧责任人权限实时失效（基于 `SiteScopeService` 实时查库）。

### 3.4 工作日历、首复 SLA 超时与离职交接

1. **工作日历与 SLA（`crm_work_calendar` + `crm_sla_policy`）**：
   - 按站点配置营业时区、每周工作日、每日工作时段（如 `09:00-18:00`）及节假日排除列表。
   - SLA 计时器（认领截止 `accept_deadline_at`、首复截止 `first_reply_deadline_at`）严格按工作日历扣除休息时段计算，避免非工作时间深夜误报超时。
   - 定时扫描 Outbox 任务检测临期与超时记录，写入站内待办与企微提醒，并在配置允许时触发自动改派或主管升级。
2. **可核实首复口径**：
   - `first_response_at` **仅由 Mail 模块在捕获真实对外人工发信证据（CRM 品牌发信 `SMTP_ACCEPTED` 或外部客户端 `Sent` 归档命中线程）后回调写入**（取最早一次时刻）；
   - 自动感谢回执、系统站内备注、企微内部提醒均不得写入 `first_response_at`。
3. **员工离职交接（`crm_handover_batch` + `crm_handover_item`）**：
   - 管理员或主管发起交接时，选择离职员工与一位或多位接手人（支持按客户/站点拆分），系统在事务内：
     1. 停用离职员工 `system_users.status = false`（其已发 JWT 在下一次请求被 `JwtAuthGuard` 即时拦截）；
     2. 批量转移其名下 `crm_account.owner_id`、`crm_opportunity.owner_id`、开放 `crm_todo.assignee_id`；
     3. 同步转移或记录获授权的历史邮件线程访问权及邮箱路由接管配置，并逐项留存交接执行状态与审计日志。

---

## 4. 数据表结构

全部实体继承 `BaseEntity`（`id` uuid、`creator`、`create_time`、`updater`、`update_time`、`deleted_at`），逻辑外键无物理约束，部分唯一索引 `WHERE deleted_at IS NULL`。

### 4.1 客户、联系人与身份表

- `crm_account`（客户公司主档）

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `account_no` | `accountNo` | `varchar(32)` | `NOT NULL` | 企业客户编号 |
| `company_name` | `companyName` | `varchar(180)` | `NOT NULL` | 公司名称 |
| `country_code` | `countryCode` | `varchar(8)` | `NULL` | 国家/地区 ISO 码 |
| `email_domain` | `emailDomain` | `varchar(120)` | `NULL` | 规范化企业邮箱域名（如 `acme.com`，排除公共邮箱域） |
| `website` | `website` | `varchar(255)` | `NULL` | 客户官网 |
| `owner_id` | `ownerId` | `uuid` | `NULL` | 主负责人（`system_users.id`） |
| `primary_site_id` | `primarySiteId` | `uuid` | `NULL` | 首次建档来源站点 |
| `status` | `status` | `smallint` | `NOT NULL DEFAULT 1` | `1`=正常，`2`=已合并归档，`0`=停用 |
| `merged_into_id` | `mergedIntoId` | `uuid` | `NULL` | 被合并后的目标客户 ID |

索引：`uk_crm_account_no`（`UNIQUE (account_no) WHERE deleted_at IS NULL`）、`idx_crm_account_domain`（`email_domain`）、`idx_crm_account_owner`（`owner_id`）。

- `crm_contact`（联系人表）：`account_id`（uuid，可空）、`full_name`（varchar(120)）、`job_title`（varchar(80)）、`primary_email`（varchar(160)）、`phone`（varchar(40)）、`locale`（varchar(16)）、`owner_id`（uuid）、`is_primary`（boolean）。
- `crm_contact_identity`（渠道身份映射表）：`contact_id`（uuid）、`identity_type`（smallint：`1=EMAIL`、`2=WHATSAPP`、`3=PHONE`、`4=SOCIAL`）、`identity_value`（varchar(180)，小写归一化）、`is_shared_mailbox`（boolean，是否公共采购箱如 `info@`/`purchasing@`）、`verified`（boolean）。
  索引：`uk_crm_identity_type_val`（`UNIQUE (identity_type, identity_value) WHERE deleted_at IS NULL AND is_shared_mailbox = false`）。

### 4.2 询盘、明细行与附件表

- `crm_inquiry`（询盘主表）

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `inquiry_no` | `inquiryNo` | `varchar(36)` | `NOT NULL` | 对外唯一受理编号（如 `INQ-20261211-0001`） |
| `site_id` | `siteId` | `uuid` | `NOT NULL` | 来源站点 ID |
| `source_type` | `sourceType` | `smallint` | `NOT NULL` | `1`=独立站表单，`2`=站点邮箱，`3`=销售手工登记 |
| `submission_key` | `submissionKey` | `varchar(120)` | `NULL` | 表单幂等提交键 |
| `payload_hash` | `payloadHash` | `varchar(64)` | `NULL` | 提交载荷摘要（检测同键改载荷冲突） |
| `account_id` | `accountId` | `uuid` | `NULL` | 关联客户公司 |
| `contact_id` | `contactId` | `uuid` | `NULL` | 关联联系人 |
| `opportunity_id` | `opportunityId` | `uuid` | `NULL` | 关联采购项目商机 |
| `owner_id` | `ownerId` | `uuid` | `NULL` | 当前负责人 |
| `assignment_status` | `assignmentStatus` | `smallint` | `NOT NULL DEFAULT 0` | `0`=待分配，`1`=待接单，`2`=已接单，`3`=待裁决 |
| `validity_status` | `validityStatus` | `smallint` | `NOT NULL DEFAULT 0` | `0`=待判定，`1`=有效，`2`=无效，`3`=重复 |
| `invalid_reason` | `invalidReason` | `varchar(200)` | `NULL` | 无效/重复原因 |
| `locale` | `locale` | `varchar(16)` | `NOT NULL DEFAULT 'en'` | 买家语种 |
| `message_body` | `messageBody` | `text` | `NULL` | 询盘正文内容 |
| `source_snapshot` | `sourceSnapshot` | `jsonb` | `NOT NULL DEFAULT '{}'` | 冻结首末触点 UTM/gclid/fbclid/落地页/邮件路由依据 |
| `source_mail_message_id` | `sourceMailMessageId` | `uuid` | `NULL` | 若来自邮箱，关联 `mail_message.id` |
| `accept_deadline_at` | `acceptDeadlineAt` | `timestamptz` | `NULL` | 接单 SLA 截止时刻 |
| `first_reply_deadline_at` | `firstReplyDeadlineAt` | `timestamptz` | `NULL` | 首复 SLA 截止时刻 |
| `accepted_at` | `acceptedAt` | `timestamptz` | `NULL` | 接单时刻 |
| `received_at` | `receivedAt` | `timestamptz` | `NOT NULL` | 原始受理/收信时刻 |

索引：`uk_crm_inquiry_no`（`UNIQUE (inquiry_no) WHERE deleted_at IS NULL`）、`uk_crm_inquiry_site_subkey`（`UNIQUE (site_id, submission_key) WHERE submission_key IS NOT NULL AND deleted_at IS NULL`）、`idx_crm_inquiry_owner_status`（`owner_id, assignment_status, validity_status`）。

- `crm_inquiry_item`（询盘产品快照行）：`inquiry_id`（uuid）、`product_id`（uuid，可空）、`sku_id`（uuid，可空）、`sku_version_id`（uuid，可空）、`sku_code_snapshot`（varchar(64)）、`product_name_snapshot`（varchar(200)）、`spec_snapshot`（jsonb）、`quantity`（numeric(14,4)）、`unit`（varchar(32)）、`custom_requirement`（text）。
- `crm_inquiry_attachment`（询盘私有附件）：`inquiry_id`（uuid）、`site_id`（uuid）、`file_name`（varchar(200)）、`storage_key`（varchar(300)，`private/crm/inquiries/...`）、`mime_type`（varchar(100)）、`file_size`（bigint）、`scan_status`（smallint：`0=待扫描`、`1=安全`、`2=隔离`）。

### 4.3 商机、待办、匹配审核、分单规则与交接表

- `crm_opportunity`（商机主表）

| 列名 | TS 属性 | PG 类型 | 约束 / 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `opp_no` | `oppNo` | `varchar(36)` | `NOT NULL` | 商机编号（如 `OPP-20261211-0001`） |
| `title` | `title` | `varchar(180)` | `NOT NULL` | 采购项目名称 |
| `account_id` | `accountId` | `uuid` | `NULL` | 所属客户公司 |
| `primary_contact_id` | `primaryContactId` | `uuid` | `NULL` | 主联系人 |
| `origin_site_id` | `originSiteId` | `uuid` | `NOT NULL` | 主来源站点 |
| `owner_id` | `ownerId` | `uuid` | `NULL` | 当前负责人 |
| `stage` | `stage` | `smallint` | `NOT NULL DEFAULT 0` | `0`=待确认，`1`=需求确认，`2`=已报价，`3`=谈判，`4`=成交，`5`=丢单 |
| `estimated_amount` | `estimatedAmount` | `numeric(14,2)` | `NULL` | 预估商机金额 |
| `currency` | `currency` | `varchar(8)` | `NOT NULL DEFAULT 'USD'` | 币种 |
| `next_step` | `nextStep` | `varchar(255)` | `NULL` | 下一步跟进计划 |
| `next_follow_at` | `nextFollowAt` | `timestamptz` | `NULL` | 下一步截止时间 |
| `first_response_at` | `firstResponseAt` | `timestamptz` | `NULL` | 可核实首次人工对客回复时刻 |
| `first_response_duration_sec` | `firstResponseDurationSec` | `integer` | `NULL` | 工作日历口径首复耗时（秒） |
| `lost_reason` | `lostReason` | `varchar(255)` | `NULL` | 丢单原因 |
| `origin_order_id` | `originOrderId` | `uuid` | `NULL` | 若为复购商机，关联原订单 ID |
| `origin_recommendation_id` | `originRecommendationId` | `uuid` | `NULL` | 若来自推荐，关联推荐任务 ID |

索引：`uk_crm_opp_no`（`UNIQUE (opp_no) WHERE deleted_at IS NULL`）、`idx_crm_opp_owner_stage`（`owner_id, stage`）、`idx_crm_opp_site_stage`（`origin_site_id, stage`）。

- `crm_match_review`（去重匹配与跨站争议审核队列）：`inquiry_id`（uuid）、`review_type`（smallint：`1=共享邮箱/身份歧义`、`2=跨站撞单争议`）、`candidate_account_ids`（jsonb）、`candidate_contact_ids`（jsonb）、`status`（smallint：`0=待裁决`、`1=已归并`、`2=已建新`）、`resolved_by`（uuid）、`resolved_at`（timestamptz）、`decision_note`（varchar(500)）。
- `crm_routing_rule`（分单规则）：`name`（varchar(100)）、`priority`（integer）、`site_ids`（jsonb）、`locales`（jsonb）、`countries`（jsonb）、`routing_mode`（smallint：`1=指定`、`2=轮转`、`3=公海`）、`target_user_ids`（jsonb）、`is_enabled`（boolean）。
- `crm_routing_cursor`（轮转指针）：`rule_id`（uuid，部分唯一）、`last_user_id`（uuid）、`last_index`（integer）。
- `crm_work_calendar` & `crm_sla_policy`（工作日历与 SLA 策略）：按 `site_id`（部分唯一）存储时区、工作时段 JSONB、节假日列表、接单时长（分钟）、首复时长（分钟）、超时升级/改派策略。
- `crm_todo`（销售待办任务）：`site_id`（uuid）、`opportunity_id`（uuid）、`inquiry_id`（uuid）、`assignee_id`（uuid）、`todo_type`（smallint：`1=待接单`、`2=待首复`、`3=跟进到期`、`4=售后任务`、`5=复购提醒`）、`title`（varchar(200)）、`due_at`（timestamptz）、`status`（smallint：`0=待处理`、`1=已完成`、`2=已取消`）、`completed_at`（timestamptz）。
- `crm_activity_log`（客户时间线）：`account_id`（uuid）、`opportunity_id`（uuid）、`inquiry_id`（uuid）、`actor_id`（uuid）、`activity_type`（varchar(40)）、`summary`（text）、`metadata`（jsonb）、`occurred_at`（timestamptz）。
- `crm_handover_batch` & `crm_handover_item`（离职交接批次与明细）：记录 `from_user_id`、`to_user_id`、`status`、`summary_counts`、`handover_reason` 与逐对象交接结果。

---

## 5. HTTP 接口清单

### 5.1 独立站公开表单受理接口（`/api/public/crm/*`，`@Public()` + `@RateLimit()`）

| 方法与路径 | 说明 | 核心校验 |
| --- | --- | --- |
| `POST /api/public/crm/inquiries` | 独立站多 SKU 询盘表单提交（含双触点与私有附件上传） | 校验 `siteId` 启用状态、商品/SKU 有效、表单幂等键 `submissionKey`；原子入库返回 `inquiryNo` |

### 5.2 管理端接口（`/api/crm/*`，受 `SiteScopeService` 保护）

| 方法与路径 | 说明 | 权限点 |
| --- | --- | --- |
| `GET /api/crm/workbench` | 「我的工作台」：待接单、待首复、逾期跟进与个人待办统计 | `crm:inquiry:query` |
| `GET /api/crm/team-queue` | 主管「团队队列」：待分配、公海池、争议裁决、超时升级与交接概览 | `crm:inquiry:assign` |
| `GET /api/crm/inquiries` / `GET /api/crm/inquiries/:id` / `POST /api/crm/inquiries` | 分页检索询盘 / 详情（含附件下载键） / 销售登记线下真实询盘 | `crm:inquiry:query` / `create` |
| `POST /api/crm/inquiries/:id/claim` | 条件原子认领公海/待接单询盘 | `crm:inquiry:claim` |
| `POST /api/crm/inquiries/:id/reassign` | 主管改派询盘与关联开放待办 | `crm:inquiry:assign` |
| `PUT /api/crm/inquiries/:id/validity` | 标记有效 / 无效 / 重复与原因 | `crm:inquiry:update` |
| `GET /api/crm/match-reviews` / `POST /api/crm/match-reviews/:id/resolve` | 查看与裁决身份歧义/跨站撞单 | `crm:inquiry:assign` |
| `GET /api/crm/accounts` / `GET /api/crm/accounts/:id` / `PUT /api/crm/accounts/:id` | 客户主档与完整时间线（受站点/负责人范围约束） | `crm:account:query` / `update` |
| `POST /api/crm/accounts/merge` | 合并重复客户公司并保留审计 | `crm:account:merge` |
| `GET /api/crm/opportunities` / `POST /api/crm/opportunities` / `PUT /api/crm/opportunities/:id` | 多项目商机列表、新建、推进阶段与下一步 | `crm:opportunity:query` / `create` / `update` |
| `POST /api/crm/opportunities/:id/reopen` | 主管重开已丢单商机 | `crm:opportunity:reopen` |
| `GET /api/crm/routing-rules` / `PUT /api/crm/routing-rules` | 分单规则配置 | `crm:routing:manage` |
| `GET /api/crm/sla-policies` / `PUT /api/crm/sla-policies/:siteId` | 按站工作日历与 SLA 时限配置 | `crm:sla:manage` |
| `POST /api/crm/handovers` / `GET /api/crm/handovers/:id` | 执行离职交接与查看交接明细 | `crm:handover:execute` |

---

## 6. 权限点与错误码定义

### 6.1 权限点清单（`server/src/modules/crm/permissions.ts`）

| 域 | 权限串 | 中文名 |
| --- | --- | --- |
| 客户 | `crm:account:query` | 客户档案查询 |
| 客户 | `crm:account:update` | 客户档案编辑 |
| 客户 | `crm:account:merge` | 客户合并拆分 |
| 询盘 | `crm:inquiry:query` | 询盘查询 |
| 询盘 | `crm:inquiry:create` | 手工登记询盘 |
| 询盘 | `crm:inquiry:update` | 询盘有效性判定与编辑 |
| 询盘 | `crm:inquiry:claim` | 询盘认领 |
| 询盘 | `crm:inquiry:assign` | 分单改派与争议裁决 |
| 商机 | `crm:opportunity:query` | 商机查询 |
| 商机 | `crm:opportunity:create` | 商机新增 |
| 商机 | `crm:opportunity:update` | 商机推进与跟进 |
| 商机 | `crm:opportunity:reopen` | 丢单商机重开 |
| 分单配置 | `crm:routing:manage` | 分单规则管理 |
| SLA 配置 | `crm:sla:manage` | 工作日历与 SLA 管理 |
| 离职交接 | `crm:handover:execute` | 离职交接执行 |

### 6.2 错误码清单（`server/src/modules/crm/error-codes.ts`，段位 `006`，子域 `001`~`006`）

| 子域 | 常量名 | 错误码 | 默认中文文案 |
| --- | --- | --- | --- |
| `001` 客户联系人 | `ACCOUNT_NOT_EXISTS` | `600100000` | 客户档案不存在 |
| `001` 客户联系人 | `CONTACT_NOT_EXISTS` | `600100001` | 联系人不存在 |
| `001` 客户联系人 | `ACCOUNT_MERGE_SELF_FORBIDDEN` | `600100002` | 不能将客户合并到自身 |
| `002` 询盘受理 | `INQUIRY_NOT_EXISTS` | `600200000` | 询盘不存在 |
| `002` 询盘受理 | `INQUIRY_SUBMISSION_CONFLICT` | `600200001` | 相同提交键的询盘内容冲突 |
| `002` 询盘受理 | `INQUIRY_ALREADY_CLAIMED` | `600200002` | 该询盘已被其他成员认领 |
| `002` 询盘受理 | `INQUIRY_ATTACHMENT_QUARANTINED` | `600200003` | 附件安全扫描未通过，已隔离 |
| `003` 商机 | `OPPORTUNITY_NOT_EXISTS` | `600300000` | 商机不存在 |
| `003` 商机 | `OPPORTUNITY_STAGE_INVALID` | `600300001` | 当前商机阶段不允许此操作 |
| `004` 裁决 | `MATCH_REVIEW_NOT_EXISTS` | `600400000` | 待审核匹配记录不存在 |
| `004` 裁决 | `MATCH_REVIEW_ALREADY_RESOLVED` | `600400001` | 该审核记录已被处理 |
| `005` 规则SLA | `ROUTING_RULE_NOT_EXISTS` | `600500000` | 分单规则不存在 |
| `006` 离职交接 | `HANDOVER_SAME_USER_FORBIDDEN` | `600600000` | 移交人与接手人不能为同一人 |

---

## 7. Worker / Outbox 任务契约

| `task_type` | `is_outbound` | `idempotency_key` 格式 | `connection_key` | 执行职责 |
| --- | --- | --- | --- | --- |
| `crm.attachment.scan` | `false` | `crm:att:scan:{attachmentId}` | `null` | 校验私有附件扩展名、Magic Bytes 与病毒/恶意脚本特征，更新 `scan_status`（安全或隔离） |
| `crm.sla.check` | `false` | `crm:sla:check:{minuteBucket}` | `crm:sla` | 按各站工作日历检查接单与首复临期/超时记录，触发超时改派及入队 `notification.wecom.send` |

---

## 8. 边界与不做清单

| 编号 | 边界 / 不做项 | 说明 |
| --- | --- | --- |
| 1 | 不做企微客户联系好友同步与微信客服对话接入 | 遵照 v2.0 §7.7，企微一期仅做内部待办提醒，客户联系与微信客服留待 P1 试点 |
| 2 | 不允许绕过权限从搜索、导出或通知链接读取跨站客户明细 | 全链路强绑定 `SiteScopeService`（fail-closed），跨站冲突仅显式裁决开放 |
| 3 | 不将自动回执邮件或内部备注计入首复时长 | 首复时间仅认真实可核实的对客人工回复证据 |
| 4 | 不做阿里国际站询盘自动拉取 | 一期排除阿里国际站对接，仅支持独立站表单、站点邮箱与销售手工补录 |

## 变更记录

| 日期 | 内容 |
| --- | --- |
| 2026-12-11 | 初版：完成 CRM 客户/联系人/多项目商机、表单受理、三层匹配、并发原子认领、工作日历 SLA 与离职交接设计 |
