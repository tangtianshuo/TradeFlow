# 独立站单人与 AI 协同 CRM 贯通实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为已运营的双品牌独立站（`Poenyhome` 与 `SafetyBackpack`）打通面向「1 名真人 + AI 员工」的全链路闭环：前台图纸附件与 OEM 结构化留资 → 单人直通免认领与买家固定回执 → AI 外贸跟单专员自动背调与草拟回信/报价（严禁未经授权擅自对外发邮件） → CRM 960px 单屏指挥抽屉一键品牌发信、快速报价单人自审发送、买家回信提醒与双站投产联检。

**Architecture:** 保持 `crm`、`mail`、`order`、`ai` 四模块无环依赖边界，通过 `CrmMailPortRegistry` 与新增 `CrmAiTriagePortRegistry` 端口反向桥接。底层新增 `crm_site_intake_policy` 承载站点级单人直通、AI 预审与固定回执开关；在 `MailMessageService` / `MailCrmPortService` 出站入队层植入 `is_ai` 服务账号未授权发信硬拦截；前端重构 `InquiryDetailDrawer` 为 960px 三页签单屏指挥台并在 `CrmSettings` 首屏提供四维投产联检与 AI 专员一键装配。

**Tech Stack:** NestJS 11、TypeORM 0.3 + PostgreSQL（PG Outbox Worker）、Vue 3 + Pinia + Element Plus + `N1Table`（vxe-table v4）、Nuxt 3 SSR（`storefront/`）、Jest & Vitest。

**Spec:** `docs/客户与销售/独立站单人与AI协同CRM贯通设计.md`

## Global Constraints

- **文件头部注释（`rules/base.md` §1-2）**：所有新增业务源码（`.ts` / `.vue`）首行必须携带标准头部注释（`作者` / `创建: 2026-12-25` / `描述`）；测试文件（`*.spec.ts`）不加头部注释；修改既有文件保留原作者与创建日期。
- **代码风格（`rules/code-style.md`）**：2 空格缩进、单引号、无分号、多行尾逗号、import 分组排序；后端日志一律用 Nest `Logger`（禁用 `console.*`）；前端仅消费 `--n1-*` 视觉 Token，表格一律使用 `N1Table`。
- **数据库规约（ADR-004 / ADR-005）**：实体一律继承 `BaseEntity`，蛇形命名，状态存 `smallint` 不存 DB ENUM，部分唯一索引带 `WHERE deleted_at IS NULL`；`DB_SYNC` 关闭，唯一建表通道为手写迁移 `1799300000000-CrmSoloAiPipeline.ts`（`up` / `down` 可逆）。
- **AI 未经授权禁止外发邮件硬红线（Spec §3.1 / §8.1）**：① `AiToolRegistry` 与 MCP 不注册任何外发邮件工具；② `bootstrap-ai-worker` 严禁授予 `mail:message:send`、`mail:campaign:send`、`order:quote:send`、`crm:recommendation:send`；③ `MailMessageService` 与 `MailCrmPortService` 出站发信入队入口硬校验调用人若 `system_users.is_ai === true` 且无已批准 `AiApprovalEntity` 凭证，直接抛业务异常拒绝入队。
- **公开表单附件限额（Spec §5.1）**：最多 5 个附件，单文件原始字节 `<= 5 * 1024 * 1024`（5 MiB），单次提交全部附件原始字节总和 `<= 6.5 * 1024 * 1024`（6,815,744 Bytes）。
- **提交与完成定义（`rules/base.md` §5-6）**：每个 Task 独立绿灯提交，提交信息格式 `【动作】模块 - 内容概述`；收尾必须在根目录执行 `pnpm check` 全绿。

## Review Focus

1. **AI 服务账号绕过工具层（如误配角色权限或内部端口误调）尝试入队外发邮件**：当 `actorUser.isAi === true` 且未传入有效已批准 `aiApprovalId` 时，`MailMessageService.sendBrandMessage` 与 `MailCrmPortService.enqueueOneToOneMail` 必须立即拒绝入队并抛错（由 Task 2 单测锁定）。
2. **固定模板买家收件回执（`AUTO_REPLY`）发出后污染人工首复时长 `firstResponseAt`**：`MailSmtpSendHandler` 在 SMTP `250 OK` 时对 `messageKind === MAIL_MESSAGE_KIND.AUTO_REPLY` 必须跳过 `notifyCrmFirstReply`，保持 `opportunity.firstResponseAt === null`（由 Task 2 单测锁定）。
3. **Gmail 个人买家或旧站 `import-legacy` 历史询盘（`accountId = null` / `opportunityId = null`）在单屏抽屉点「采纳标签 / 回信 / 一键生成报价草稿 / 记跟进」时报空指针或外键缺失**：`ensureInquiryCrmContext` 必须在同一事务幂等补建缺失联系人、个人待补公司客户档（`emailDomain = null` 不误合并其他 Gmail 客户）与商机（由 Task 3 与 Task 4 单测锁定）。
4. **AI 预审异常（DeepSeek 额度耗尽 / 超时）或买家官网域名恶意指向内网云元数据 IP（`169.254.169.254` / `127.0.0.1` / 302 跳转内网）**：询盘入库绝不能回滚，分诊状态优雅降级为 `aiTriageStatus = 3`；背调抓取必须在 DNS 解析后阻断全部私网/回环/元数据 IPv4 与 IPv6（由 Task 5 单测锁定）。
5. **抽屉页签一勾选「未发出草稿报价 PDF」点品牌回信后，报价停留在 `DRAFT` 导致下游无法转销售订单**：勾选未发出报价时 `reply-mail` 必须走 `OrderQuoteService.send` 正式发报价链路（支持单人 `autoApproveIfPermitted` 自审与自定义 `bodyHtml`），SMTP 成功后报价冻结为 `SENT`（由 Task 4 单测锁定）。

---

## File Structure

- **数据层与常量（Task 1）**
  - Create: `server/src/modules/crm/entities/crm-site-intake-policy.entity.ts` — 站点单人直通、AI 预审与买家回执配置实体
  - Modify: `server/src/modules/crm/entities/crm-account.entity.ts` — 扩展 `customerTier`、`tags`、`industry`、`aiProfileSummary`
  - Modify: `server/src/modules/crm/entities/crm-inquiry.entity.ts` — 扩展 `customizationMeta`、`aiTriageStatus`、`aiTriageTaskId`、`aiTriageSnapshot`
  - Modify: `server/src/modules/crm/crm.constants.ts` — 补充客户分级、AI 分诊状态、跟进渠道、附件总大小上限（6.5 MiB）与 Outbox/类型常量
  - Modify: `server/src/modules/crm/error-codes.ts` — 新增联系人冲突、主联系人禁删、邮箱未就绪、缺收件邮箱、投产策略校验错误码
  - Create: `server/src/migrations/1799300000000-CrmSoloAiPipeline.ts` — 可逆数据库迁移
- **邮件安全门禁与入站双向联动（Task 2）**
  - Modify: `server/src/modules/crm/crm-ports.registry.ts` — 扩展 `CrmMailPort`（`enqueueAutoReceiptMail`、`listThreadsByOpportunity`、`backfillThreadCrmContext`）并新增 `CrmAiTriagePortRegistry`
  - Modify: `server/src/modules/mail/mail-crm-port.service.ts` — 实现自动回执入队、按商机/源消息查会话流、线程归属回填与 `is_ai` 发信硬拦截
  - Modify: `server/src/modules/mail/message/message.service.ts` — 在 `sendBrandMessage` 增加 `is_ai` 服务账号未授权外发拦截
  - Modify: `server/src/modules/mail/delivery/smtp-send.handler.ts` — `AUTO_REPLY` 跳过 `notifyCrmFirstReply`
  - Modify: `server/src/modules/mail/inbound/inbound.service.ts` — 新邮件入站回填 `mail_thread` 客户/商机/负责人；已有商机线程收到买家回信写 `crm_activity_log`、建去重 `crm_todo` 并推通知
- **单人直通受理、联系人 CRUD、跟进小记与懒补建（Task 3）**
  - Modify: `server/src/modules/crm/intake/dto/intake.dto.ts` — 扩展 `customizationMeta` 与附件总大小提示
  - Modify: `server/src/modules/crm/intake/intake.service.ts` — 单人直通策略、免裁决归并、深链 `/crm/inquiry?inquiryId=...`、无主单管理员兜底提醒、实时表单自动回执、事件驱动 AI 预审触发、5 MiB/6.5 MiB 附件校验
  - Modify: `server/src/modules/crm/routing/sla-check.handler.ts` — 对齐深链 `/crm/inquiry?inquiryId=...`
  - Create: `server/src/modules/crm/account/crm-context-ensure.service.ts` — 幂等 `ensureInquiryCrmContext`（Gmail 个人买家与历史导入单懒补建客户/联系人/商机）
  - Modify: `server/src/modules/crm/account/dto/account.dto.ts`、`account.service.ts`、`account.controller.ts` — 支持客户等级/标签/行业/AI 画像编辑，以及联系人新增/编辑/软删与 `crm_contact_identity` 同步
  - Create: `server/src/modules/crm/account/follow-up.controller.ts` & `follow-up.service.ts` — `POST /api/crm/follow-ups` 人工跟进小记、推进商机阶段与同步创建跟进 `crm_todo`
- **报价单人自审直发与 CRM 单屏回信/转报价桥接（Task 4）**
  - Modify: `server/src/modules/order/quote/dto/quote.dto.ts`、`quote.service.ts`、`quote-mail-send.handler.ts` — 支持 `autoApproveIfPermitted` 单人自审直发与自定义 `bodyHtml` 正文透传
  - Modify: `server/src/modules/crm/crm.module.ts`、`order/order.module.ts` — 注册新实体、控制器、服务与 `CrmQuotePortRegistry`（保持 `crm` 与 `order` 无环依赖）
  - Modify: `server/src/modules/crm/inquiry/dto/inquiry.dto.ts`、`inquiry.service.ts`、`inquiry.controller.ts` — 聚合详情（含关联邮件线程与商机报价列表）、`POST /api/crm/inquiries/:id/quote-draft`、`POST /api/crm/inquiries/:id/reply-mail`、`POST /api/crm/inquiries/:id/ensure-account`
- **AI 外贸跟单专员工具集、防 SSRF 背调与双站投产联检（Task 5）**
  - Create: `server/src/modules/ai/executor/buyer-domain-research.ts` — DNS 解析防 SSRF 校验 + 公开企业官网标题/描述/正文摘要安全提取
  - Create: `server/src/modules/ai/executor/crm-sales.tools.ts` — 5 项 CRM/销售受控工具（零发信工具）
  - Modify: `server/src/modules/ai/executor/ai-tool.registry.ts` & `server/src/modules/ai/ai.module.ts` — 注册 5 项工具与 `CrmAiTriagePort` 实现（同事务派发 `bizRef = inquiry:{id}` 任务，异常降级不阻断）
  - Create: `server/src/modules/crm/routing/intake-policy.service.ts` & `intake-policy.controller.ts` — `GET/PUT /api/crm/intake-policies`（含四维投产就绪联检）、`POST /api/crm/intake-policies/bootstrap-ai-worker`（幂等装配专员与 `crm_inquiry_copilot` 技能，严禁外发邮件权限），以及 `trigger-ai-triage` / `adopt-ai-triage`
- **独立站前台图纸附件上传与网关对齐（Task 6）**
  - Modify: `storefront/types/storefront.ts`、`storefront/components/legacy/LegacyEnquiryForm.vue`、`storefront/components/InquiryForm.vue` — 多附件选择/校验/Base64 上传与 `customizationMeta` 结构化透传
  - Create: `storefront/utils/inquiry-attachments.ts` & `storefront/utils/inquiry-attachments.spec.ts` — 附件扩展名、单文件 5 MiB / 合计 6.5 MiB 校验与指纹计算纯函数及单测
  - Modify: `deploy/seoul-storefront/nginx.conf.template` — `/api/public/crm/` 路由块补 `client_max_body_size 20m;`
- **管理后台 960px 单屏指挥抽屉与投产联检页（Task 7）**
  - Modify: `web/src/api/crm/inquiry.ts`、`account.ts`、`routing.ts`、`web/src/api/order/quote.ts` — 对齐新增接口与 VO 类型
  - Create: `web/src/views/crm/components/CrmContactManager.vue` & `CrmFollowUpForm.vue` — 询盘抽屉与客户抽屉共用的联系人 CRUD 与快捷跟进小记组件
  - Modify: `web/src/views/crm/inquiry/components/InquiryDetailDrawer.vue`、`web/src/views/crm/inquiry/index.vue`、`web/src/views/crm/account/components/AccountDetailDrawer.vue` — 960px 三页签指挥抽屉、可读流量归因条、AI 草稿采纳与品牌快回、快速报价生成/单人自审发送、深链参数自动弹窗
  - Modify: `web/src/views/crm/settings/index.vue` — 新增默认首屏页签「单人 + AI 投产配置与联检」与一键装配 AI 专员按钮

---

### Task 1: 数据模型扩展、错误码与数据库迁移

**Files:**
- Create: `server/src/modules/crm/entities/crm-site-intake-policy.entity.ts`
- Modify: `server/src/modules/crm/entities/crm-account.entity.ts`
- Modify: `server/src/modules/crm/entities/crm-inquiry.entity.ts`
- Modify: `server/src/modules/crm/crm.constants.ts`
- Modify: `server/src/modules/crm/error-codes.ts`
- Create: `server/src/migrations/1799300000000-CrmSoloAiPipeline.ts`
- Test: `server/src/migrations/1799300000000-CrmSoloAiPipeline.spec.ts`

**Interfaces:**
- Consumes: `BaseEntity` (`server/src/common/orm/base.entity.ts`), `ErrorCode` (`server/src/common/errors/error-code.ts`)
- Produces:
  - `CrmSiteIntakePolicyEntity` (`siteId`, `directAssignEnabled`, `directOwnerId`, `aiTriageEnabled`, `aiWorkerId`, `autoQuoteDraftEnabled`, `autoReceiptEnabled`, `autoReceiptSenderIdentityId`, `autoReceiptTemplateI18n`)
  - `CrmAccountEntity` added fields: `customerTier: number`, `tags: string[]`, `industry: string | null`, `aiProfileSummary: string | null`
  - `CrmInquiryEntity` added fields: `customizationMeta: CrmInquiryCustomizationMeta | null`, `aiTriageStatus: number`, `aiTriageTaskId: string | null`, `aiTriageSnapshot: CrmAiTriageSnapshot | null`
  - `CRM_CUSTOMER_TIER`, `CRM_AI_TRIAGE_STATUS`, `CRM_FOLLOW_UP_CHANNEL`, `CRM_ATTACHMENT_SINGLE_MAX_BYTES = 5 * 1024 * 1024`, `CRM_ATTACHMENT_TOTAL_MAX_BYTES = 6_815_744`
  - `CrmErrorCode`: `CONTACT_IDENTITY_CONFLICT` (`600100004`), `CONTACT_PRIMARY_DELETE_FORBIDDEN` (`600100005`), `INQUIRY_MAIL_PORT_UNAVAILABLE` (`600200007`), `INQUIRY_RECIPIENT_EMAIL_MISSING` (`600200008`), `INTAKE_POLICY_OWNER_INVALID` (`600500002`), `INTAKE_POLICY_AI_WORKER_INVALID` (`600500003`)

- [ ] **Step 1: Write the failing migration & constant unit test**

Create `server/src/migrations/1799300000000-CrmSoloAiPipeline.spec.ts` testing that `CrmSoloAiPipeline1799300000000.up` executes `CREATE TABLE IF NOT EXISTS "crm_site_intake_policy"`, adds the 4 columns on `crm_account` and 4 columns on `crm_inquiry`, creates partial unique index `uk_crm_site_intake_policy_site` (`WHERE deleted_at IS NULL`), `down` drops them in reverse order, and all 6 new `CrmErrorCode` codes are unique 9-digit integers in segment `600x00yyy`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter server test -- 1799300000000-CrmSoloAiPipeline`
Expected: FAIL with module not found `./1799300000000-CrmSoloAiPipeline`.

- [ ] **Step 3: Implement entity extensions, constants, error codes, and migration**

1. Add `CRM_CUSTOMER_TIER` (`UNRATED=0, A=1, B=2, C=3, D=4`), `CRM_AI_TRIAGE_STATUS` (`IDLE=0, RUNNING=1, READY=2, FAILED=3`), `CRM_FOLLOW_UP_CHANNEL` (`WHATSAPP`, `PHONE`, `EXTERNAL_MAIL`, `MEETING`, `NOTE`), `CRM_ATTACHMENT_SINGLE_MAX_BYTES = 5 * 1024 * 1024`, `CRM_ATTACHMENT_TOTAL_MAX_BYTES = 6_815_744`, and TypeScript interfaces `CrmInquiryCustomizationMeta` & `CrmAiTriageSnapshot` (matching Spec §4.3 & §5.4) in `crm.constants.ts`.
2. Add the 6 unique error codes to `server/src/modules/crm/error-codes.ts`.
3. Create `CrmSiteIntakePolicyEntity` (`@Entity('crm_site_intake_policy')`) and extend `CrmAccountEntity` & `CrmInquiryEntity` matching Spec §4.1–4.3.
4. Implement `CrmSoloAiPipeline1799300000000` in `server/src/migrations/1799300000000-CrmSoloAiPipeline.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter server test -- 1799300000000-CrmSoloAiPipeline`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/modules/crm/crm.constants.ts server/src/modules/crm/error-codes.ts server/src/modules/crm/entities/crm-site-intake-policy.entity.ts server/src/modules/crm/entities/crm-account.entity.ts server/src/modules/crm/entities/crm-inquiry.entity.ts server/src/migrations/1799300000000-CrmSoloAiPipeline.ts server/src/migrations/1799300000000-CrmSoloAiPipeline.spec.ts
git commit -m "【新增】crm - 单人与AI协同策略表、客户分层与AI分诊字段迁移"
```

---

### Task 2: 邮件 AI 未授权外发硬门禁、自动回执不注水首复与入站双向联动

**Files:**
- Modify: `server/src/modules/crm/crm-ports.registry.ts`
- Modify: `server/src/modules/mail/mail-crm-port.service.ts`
- Modify: `server/src/modules/mail/message/message.service.ts`
- Modify: `server/src/modules/mail/delivery/smtp-send.handler.ts`
- Modify: `server/src/modules/mail/inbound/inbound.service.ts`
- Modify: `server/src/modules/mail/mail.module.ts`
- Test: `server/src/modules/mail/mail-crm-solo-guard.spec.ts`

**Interfaces:**
- Consumes: `CrmInquiryEntity`, `CrmActivityLogEntity`, `CrmTodoEntity`, `NotificationService`, `AiApprovalEntity` (`AI_APPROVAL_STATUS.APPROVED`)
- Produces:
  - `CrmMailPort` extensions in `crm-ports.registry.ts`:
    - `enqueueAutoReceiptMail(input: { siteId: string, toEmail: string, senderIdentityId?: string | null, subject: string, bodyHtml: string, inquiryId: string, ownerId?: string | null }, manager?: EntityManager): Promise<CrmBrandMailSendResult>`
    - `listThreadsByOpportunity(input: { siteId: string, opportunityId?: string | null, sourceMailMessageId?: string | null, userId: string }): Promise<CrmOpportunityMailThreadItem[]>`
    - `backfillThreadCrmContext(input: { mailMessageId: string, accountId: string | null, contactId: string | null, opportunityId: string | null, ownerId: string | null }, manager?: EntityManager): Promise<void>`
  - `CrmAiTriagePortRegistry` & `CrmQuotePortRegistry` declarations in `crm-ports.registry.ts` (for Task 4 & Task 5 plug-in without circular imports)
  - Hard guard: `assertHumanOrApprovedAiSender(actorUserId: string | null | undefined, approvedAiApprovalId?: string | null, manager?: EntityManager): Promise<void>` — rejects `user.isAi === true` unless an `AiApprovalEntity` with `id === approvedAiApprovalId && status === AI_APPROVAL_STATUS.APPROVED` exists.

- [ ] **Step 1: Write the failing unit tests for the 4 mail-CRM contracts**

Create `server/src/modules/mail/mail-crm-solo-guard.spec.ts` covering:
1. `enqueueOneToOneMail` and `MailMessageService.sendBrandMessage` throw `BusinessError` (`未经真人显式授权，AI 员工账号禁止对外发送邮件`) when `ownerId / userId` resolves to `UserEntity` with `isAi: true` and no approved `AiApprovalEntity` is supplied; human user (`isAi: false`) succeeds.
2. `enqueueAutoReceiptMail` creates `MailMessageEntity` with `messageKind = MAIL_MESSAGE_KIND.AUTO_REPLY (1)`, and `MailSmtpSendHandler.handle` on `250 OK` does **not** invoke `firstResponseService.recordVerifiedFirstReply`.
3. `MailInboundService` on new external business mail (`!replyChainThreadId`) backfills `accountId`, `contactId`, `opportunityId`, `ownerId` returned by CRM onto `mail_thread`.
4. `MailInboundService` on buyer reply to an existing `mail_thread` with `opportunityId` writes `crm_activity_log` (`BUYER_MAIL_REPLIED`), creates deduplicated pending `crm_todo` (`FOLLOW_UP_DUE`), and calls `NotificationService` with deep link `/crm/inquiry?opportunityId=${opportunityId}`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter server test -- mail-crm-solo-guard`
Expected: FAIL on missing methods and unblocked `isAi` send.

- [ ] **Step 3: Implement ports, `is_ai` outbound guard, `AUTO_REPLY` first-reply skip, and inbound CRM reply hooks**

1. Add `CrmMailPort` new methods plus `CrmAiTriagePortRegistry` (`dispatchInquiryTriage(input: { inquiryId: string, siteId: string, workerId: string, ownerUserId: string }, manager?: EntityManager): Promise<{ taskId: string } | null>`) and `CrmQuotePortRegistry` (`listQuotesByOpportunity`, `createDraftFromInquiry`, `sendQuoteFromInquiry`) in `crm-ports.registry.ts`.
2. In `MailMessageService` and `MailCrmPortService`, implement `assertHumanOrApprovedAiSender` querying `UserEntity` (`isAi`) and optional `AiApprovalEntity`; invoke it before enqueueing any `CRM_OUTBOUND` message.
3. Implement `enqueueAutoReceiptMail` (`messageKind = MAIL_MESSAGE_KIND.AUTO_REPLY`), `listThreadsByOpportunity` (enforcing `SiteScopeService`), and `backfillThreadCrmContext` in `MailCrmPortService`.
4. In `MailSmtpSendHandler.handle`, update the first-reply callback condition to `if (!isLetter(message) && message.messageKind !== MAIL_MESSAGE_KIND.AUTO_REPLY)`.
5. In `MailInboundService.processOne`, backfill thread context after `crmIntakeService.intake`, and on inbound business reply hitting an existing `thread.opportunityId`, insert `BUYER_MAIL_REPLIED` activity log + deduplicated `crm_todo` + `NotificationService` alert (injecting `@Optional()` repositories/`NotificationService` in `MailModule`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter server test -- "mail-crm-solo-guard|smtp-send.handler|inbound.service"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/modules/crm/crm-ports.registry.ts server/src/modules/mail/
git commit -m "【修改】mail - 增加AI未授权外发邮件硬拦截与入站回信CRM双向联动"
```

---

### Task 3: 单人直通受理、附件限额校验、懒补建上下文、联系人 CRUD 与跟进小记

**Files:**
- Modify: `server/src/modules/crm/intake/dto/intake.dto.ts`
- Modify: `server/src/modules/crm/intake/intake.service.ts`
- Modify: `server/src/modules/crm/intake/intake.service.spec.ts`
- Modify: `server/src/modules/crm/routing/sla-check.handler.ts`
- Create: `server/src/modules/crm/account/crm-context-ensure.service.ts`
- Modify: `server/src/modules/crm/account/dto/account.dto.ts`
- Modify: `server/src/modules/crm/account/account.service.ts`
- Modify: `server/src/modules/crm/account/account.controller.ts`
- Create: `server/src/modules/crm/account/follow-up.service.ts`
- Create: `server/src/modules/crm/account/follow-up.controller.ts`
- Test: `server/src/modules/crm/account/solo-crm-context.spec.ts`

**Interfaces:**
- Consumes: `CrmSiteIntakePolicyEntity` (Task 1), `CrmMailPortRegistry` & `CrmAiTriagePortRegistry` (Task 2)
- Produces:
  - `PublicInquirySubmitVo` extended with optional `accountId?: string | null`, `contactId?: string | null`, `opportunityId?: string | null`, `ownerId?: string | null` (consumed by `MailInboundService` backfill)
  - `CrmContextEnsureService.ensureInquiryCrmContext(inquiryId: string, userId: string, opts?: { preferredCompanyName?: string | null }, manager?: EntityManager): Promise<{ inquiry: CrmInquiryEntity, account: CrmAccountEntity, contact: CrmContactEntity, opportunity: CrmOpportunityEntity }>`
  - HTTP endpoints:
    - `POST /api/crm/accounts/:accountId/contacts`, `PUT /api/crm/contacts/:contactId`, `DELETE /api/crm/contacts/:contactId`
    - `POST /api/crm/follow-ups` (`FollowUpCreateDto`: `{ inquiryId?, opportunityId?, accountId?, channel, content, nextStep?, nextFollowAt?, advanceStage? }`)

- [ ] **Step 1: Write failing unit tests for solo direct intake, attachment cap, lazy context backfill, contact CRUD, and follow-ups**

Extend `intake.service.spec.ts` and create `solo-crm-context.spec.ts` asserting:
1. When `CrmSiteIntakePolicyEntity` has `directAssignEnabled: true` and active `directOwnerId`: new `FORM` / `MAIL` inquiry immediately lands in `assignmentStatus = ACCEPTED (2)`, `ownerId = directOwnerId`, creates `FIRST_REPLY` todo, pushes notification with deep link `/crm/inquiry?inquiryId=${id}`, auto-merges shared-mailbox / cross-site hits owned by the same `directOwnerId` without falling into `DISPUTED`, enqueues `AUTO_REPLY` receipt only for `FORM` when `autoReceiptEnabled = true`, and invokes `CrmAiTriagePortRegistry` (`aiTriageStatus = RUNNING` on success, `FAILED` if port throws without rolling back inquiry).
2. Single attachment `> 5 MiB` or total attachments `> 6.5 MiB` throws `CrmErrorCode.INQUIRY_ATTACHMENT_INVALID`.
3. `ensureInquiryCrmContext` on a Gmail inquiry (`accountId = null`) or legacy imported inquiry (`accountId = contactId = opportunityId = null`) atomically creates & links `CrmContactEntity`, `CrmAccountEntity` (`${fullName} (个人/待补公司)`, `emailDomain = null`), and `CrmOpportunityEntity`, and is idempotent on second call.
4. Contact CRUD enforces unique `(identityType, identityValue)` for non-shared identities (`CONTACT_IDENTITY_CONFLICT`) and blocks deleting primary contact when sibling contacts exist (`CONTACT_PRIMARY_DELETE_FORBIDDEN`).
5. `POST /api/crm/follow-ups` logs `MANUAL_FOLLOW_UP` activity, optionally advances opportunity stage, and creates/updates `FOLLOW_UP_DUE` `crm_todo` when `nextFollowAt` is set.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter server test -- "intake.service.spec|solo-crm-context.spec"`
Expected: FAIL.

- [ ] **Step 3: Implement solo intake enhancements, `CrmContextEnsureService`, Contact CRUD, and Follow-up service/controller**

1. Update `PublicInquirySubmitDto` (`customizationMeta?: CrmInquiryCustomizationMeta`), `prepareAndStoreAttachments` (enforce `CRM_ATTACHMENT_SINGLE_MAX_BYTES` and `CRM_ATTACHMENT_TOTAL_MAX_BYTES`), and `computePayloadHash` input to include `customizationMeta`.
2. Update `CrmIntakeService.executeIntakeInTx` & post-commit hooks for `CrmSiteIntakePolicyEntity` direct assignment, admin fallback alert when unassigned/disputed, deep-link `/crm/inquiry?inquiryId=${inquiry.id}` (also in `sla-check.handler.ts`), optional `enqueueAutoReceiptMail`, `backfillThreadCrmContext`, and isolated `CrmAiTriagePort` trigger.
3. Implement `CrmContextEnsureService`, Contact CRUD methods/routes on `CrmAccountService` / `CrmAccountController` (plus `/api/crm/contacts/:contactId`), Account tier/tags/industry/aiProfileSummary update fields, and `CrmFollowUpService` / `CrmFollowUpController`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter server test -- "intake.service.spec|solo-crm-context.spec|sla-check.handler.spec"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/modules/crm/
git commit -m "【新增】crm - 单人直通受理、懒补建客户上下文、联系人管理与跟进小记"
```

---

### Task 4: 报价单人自审直发与 CRM 单屏回信 / 一键转报价聚合接口

**Files:**
- Modify: `server/src/modules/order/quote/dto/quote.dto.ts`
- Modify: `server/src/modules/order/quote/quote.service.ts`
- Modify: `server/src/modules/order/quote/quote-mail-send.handler.ts`
- Create: `server/src/modules/order/quote/crm-quote-port.service.ts`
- Modify: `server/src/modules/order/order.module.ts`
- Modify: `server/src/modules/crm/inquiry/dto/inquiry.dto.ts`
- Modify: `server/src/modules/crm/inquiry/inquiry.service.ts`
- Modify: `server/src/modules/crm/inquiry/inquiry.controller.ts`
- Modify: `server/src/modules/crm/crm.module.ts`
- Test: `server/src/modules/crm/inquiry/inquiry-cockpit-actions.spec.ts`

**Interfaces:**
- Consumes: `CrmContextEnsureService` (Task 3), `CrmMailPortRegistry` & `CrmQuotePortRegistry` (Task 2), `OrderQuoteService`, `PermissionService`
- Produces:
  - `QuoteSendDto` extended with `bodyHtml?: string`, `autoApproveIfPermitted?: boolean`
  - `POST /api/crm/inquiries/:id/quote-draft` -> `OrderQuoteVo`
  - `POST /api/crm/inquiries/:id/reply-mail` (`InquiryReplyMailDto`: `{ subject: string, bodyHtml: string, senderIdentityId?: string, attachQuoteId?: string }`) -> `{ mailMessageId?: string, quoteSent?: boolean, opportunityStage: number }`
  - `POST /api/crm/inquiries/:id/ensure-account` -> `{ accountId: string, contactId: string, opportunityId: string }`
  - `GET /api/crm/inquiries/:id` (`InquiryVo`) enriched with `customizationMeta`, `aiTriageStatus`, `aiTriageTaskId`, `aiTriageSnapshot`, `accountSummary` (`customerTier`, `tags`, `industry`, `aiProfileSummary`), `mailThreads`, `quotes`

- [ ] **Step 1: Write failing unit tests for single-owner quote self-approval, custom mail body, quote draft conversion, and unified reply-mail**

Create `server/src/modules/crm/inquiry/inquiry-cockpit-actions.spec.ts` (and extend `quote.service.spec.ts` / `quote-mail-send.handler.spec.ts`) asserting:
1. Low-margin `DRAFT` quote sent with `autoApproveIfPermitted: true` by a user holding `order:quote:approve` writes an approved `OrderQuoteApprovalEntity` self-review record, transitions to `READY_TO_SEND`, and enqueues `order.quote.mail_send` carrying custom `bodyHtml`; a user lacking `order:quote:approve` still fails with `QUOTE_APPROVAL_REQUIRED`.
2. `OrderQuoteMailSendHandler` uses `payload.bodyHtml` (sanitized) when provided instead of the hardcoded boilerplate, and passes `accountId / opportunityId` so the message lands in the opportunity's `MailThread`.
3. `POST /api/crm/inquiries/:id/quote-draft` calls `ensureInquiryCrmContext`, converts standard SKU items (`skuId + skuVersionId`) and custom/OEM items (`isCustom = true`) into an `OrderQuote` draft (reusing an existing un-sent `DRAFT` on repeat clicks).
4. `POST /api/crm/inquiries/:id/reply-mail`:
   - Without `attachQuoteId` (or with an already `SENT` quote): checks `mail:message:send`, sends via `CrmMailPort.enqueueOneToOneMail` (attaching frozen PDF if `SENT`), and advances `NEW (0)` opportunity to `QUALIFYING (1)`.
   - With an un-sent `DRAFT / READY_TO_SEND` `attachQuoteId`: checks `order:quote:send`, delegates to `OrderQuoteService.send({ channel: 'MAIL', autoApproveIfPermitted: true, subject, bodyHtml })`, so SMTP `250 OK` freezes the quote to `SENT` and advances opportunity to `QUOTED (2)`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter server test -- "inquiry-cockpit-actions|quote.service.spec|quote-mail-send.handler.spec"`
Expected: FAIL.

- [ ] **Step 3: Implement quote self-approve + custom body passthrough, `CrmQuotePortService`, and CRM inquiry cockpit endpoints**

1. Update `QuoteSendDto`, `QuoteMailSendPayload`, `OrderQuoteService.send` (check `PermissionService` for `order:quote:approve` when `autoApproveIfPermitted` is true and margin < threshold), and `OrderQuoteMailSendHandler` (custom `bodyHtml` + opportunity `quoteReply` thread linkage, advancing `CrmOpportunityEntity` to `QUOTED` if `< QUOTED`).
2. Create `CrmQuotePortService` in `order/quote/` and register into `CrmQuotePortRegistry` in `OrderModule.onModuleInit`.
3. Implement `createQuoteDraftFromInquiry`, `replyInquiryMail`, `ensureAccountForInquiry`, and enriched `getDetail` in `CrmInquiryService` / `CrmInquiryController`, wiring all new providers in `CrmModule`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter server test -- "inquiry-cockpit-actions|quote.service.spec|quote-mail-send.handler.spec|inquiry.service.spec"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/modules/order/ server/src/modules/crm/
git commit -m "【新增】crm与order - 单屏品牌回信、询盘一键转报价草稿与单人自审直发"
```

---

### Task 5: AI 外贸跟单专员工具集（含防 SSRF 背调）、自动分诊与双站投产联检

**Files:**
- Create: `server/src/modules/ai/executor/buyer-domain-research.ts`
- Create: `server/src/modules/ai/executor/crm-sales.tools.ts`
- Modify: `server/src/modules/ai/executor/ai-tool.registry.ts`
- Create: `server/src/modules/ai/crm-ai-triage-port.service.ts`
- Modify: `server/src/modules/ai/ai.module.ts`
- Create: `server/src/modules/crm/routing/dto/intake-policy.dto.ts`
- Create: `server/src/modules/crm/routing/intake-policy.service.ts`
- Create: `server/src/modules/crm/routing/intake-policy.controller.ts`
- Modify: `server/src/modules/crm/crm.module.ts`
- Test: `server/src/modules/ai/executor/crm-sales.tools.spec.ts`
- Test: `server/src/modules/crm/routing/intake-policy.service.spec.ts`

**Interfaces:**
- Consumes: `AiToolRegistry`, `AiTaskService`, `AiWorkerService`, `AiSkillService`, `CrmAiTriagePortRegistry`, `CrmQuotePortRegistry`
- Produces:
  - 5 AI tools in `AiToolRegistry` (and zero outbound mail tools): `get_inquiry_full_context`, `research_buyer_company`, `save_inquiry_ai_triage`, `create_quote_draft_from_inquiry`, `list_pending_crm_followups`
  - `isForbiddenResearchIp(ip: string): boolean` + `fetchBuyerWebsiteSummary(domain: string): Promise<BuyerWebResearchResult>`
  - Endpoints:
    - `GET /api/crm/intake-policies` (returns per-site policy + 4-pillar readiness check: `siteReady`, `directOwnerReady`, `brandMailReady`, `aiWorkerReady`)
    - `PUT /api/crm/intake-policies/:siteId`
    - `POST /api/crm/intake-policies/bootstrap-ai-worker` (creates/repairs worker + `crm_inquiry_copilot` builtin skill with strictly read + draft permissions)
    - `POST /api/crm/inquiries/:id/trigger-ai-triage` & `POST /api/crm/inquiries/:id/adopt-ai-triage`

- [ ] **Step 1: Write failing unit tests for SSRF protection, 5 CRM AI tools, zero mail-send permission invariant, and readiness check**

Create `crm-sales.tools.spec.ts` and `intake-policy.service.spec.ts` testing:
1. `fetchBuyerWebsiteSummary` blocks `127.0.0.1`, `10.0.0.5`, `172.16.1.1`, `192.168.1.1`, `169.254.169.254`, `::1`, `fe80::1`, `fc00::1`, and 302 redirects resolving to private IPs; skips free public email domains (`gmail.com`, `qq.com`); extracts clean title/description/text within 64 KiB on public domains and gracefully degrades on timeout.
2. `save_inquiry_ai_triage` writes `aiTriageSnapshot` and `aiTriageStatus = READY (2)` without mutating `inquiry.validityStatus` directly; `create_quote_draft_from_inquiry` creates/updates a `DRAFT` quote and records `draftQuoteId`.
3. `AiToolRegistry.catalog()` contains the 5 new CRM tools and **zero** tool requiring `mail:message:send` or `order:quote:send`.
4. `bootstrapAiWorker` grants only `['crm:inquiry:query', 'crm:inquiry:update', 'crm:account:query', 'crm:opportunity:query', 'pim:product:query', 'order:quote:query', 'order:quote:create']` intersected with owner permissions, never grants any `:send` / `:merge` / `:delete` code, mounts skill `crm_inquiry_copilot`, and binds sites when requested.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter server test -- "crm-sales.tools.spec|intake-policy.service.spec"`
Expected: FAIL.

- [ ] **Step 3: Implement SSRF-safe domain researcher, 5 CRM tools, `CrmAiTriagePortService`, and `CrmIntakePolicyService`**

1. Implement `buyer-domain-research.ts` using `node:dns/promises` `lookup(host, { all: true })` + custom IP validation before fetch (`redirect: 'manual'`, up to 2 safe HTTPS redirects, `AbortSignal.timeout(6000)`, stream reader capped at 65,536 bytes).
2. Implement `crm-sales.tools.ts` following `ops-pim-cms.tools.ts` conventions and wire into `AiToolRegistry`.
3. Implement `CrmAiTriagePortService` in `ai/` (idempotent check on active `AiTaskEntity` for `bizRef = inquiry:${inquiryId}`, builds structured triage prompt instructing execution of `get_inquiry_full_context` → `research_buyer_company` → optional `create_quote_draft_from_inquiry` → `save_inquiry_ai_triage` → `report_result`).
4. Implement `CrmIntakePolicyService` & `CrmIntakePolicyController` (including `bootstrap-ai-worker`, 4-pillar readiness check against `CmsSiteEntity` / `MailRouteRuleEntity` / `MailMailboxEntity` / `MailSenderIdentityEntity` / `GrowthAiProvider` / `AiWorkerEntity`, plus `trigger-ai-triage` and `adopt-ai-triage` on `CrmInquiryController`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter server test -- "crm-sales.tools.spec|intake-policy.service.spec|ai-tool.registry.spec"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/modules/ai/ server/src/modules/crm/
git commit -m "【新增】ai与crm - AI外贸跟单专员工具集、防SSRF背调与双站投产联检"
```

---

### Task 6: 独立站前台图纸附件上传、OEM 结构化透传与首尔网关对齐

**Files:**
- Create: `storefront/utils/inquiry-attachments.ts`
- Create: `storefront/utils/inquiry-attachments.spec.ts`
- Modify: `storefront/types/storefront.ts`
- Modify: `storefront/components/legacy/LegacyEnquiryForm.vue`
- Modify: `storefront/components/InquiryForm.vue`
- Modify: `deploy/seoul-storefront/nginx.conf.template`

**Interfaces:**
- Consumes: `POST /api/public/crm/inquiries` (`attachments`, `customizationMeta`) from Task 3
- Produces:
  - `validateInquiryFiles(files: Array<{ name: string, size: number, type?: string }>): { valid: boolean, errorCode?: 'TOO_MANY' | 'EXT_FORBIDDEN' | 'SINGLE_TOO_LARGE' | 'TOTAL_TOO_LARGE' }`
  - `PublicInquiryPayload` extended with `attachments?: Array<{ fileName: string, mimeType: string, contentBase64: string }>`, `customizationMeta?: { customizationType?: 'oem' | 'odm' | 'undecided', estimatedQuantity?: number }`

- [ ] **Step 1: Write failing storefront unit tests for attachment rules and payload fingerprint**

Create `storefront/utils/inquiry-attachments.spec.ts` verifying:
1. Allows `.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.doc`, `.docx`, `.xls`, `.xlsx`, `.zip` up to 5 files, single `<= 5 MiB`, total `<= 6.5 MiB`.
2. Rejects `.exe` / `.html` / `.js` (`EXT_FORBIDDEN`), 6 files (`TOO_MANY`), single 5.1 MiB (`SINGLE_TOO_LARGE`), and two 4 MiB files = 8 MiB (`TOTAL_TOO_LARGE`).
3. Changing attachment list or OEM fields produces a distinct submission fingerprint so `submissionKey` rotates cleanly.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter storefront test -- inquiry-attachments`
Expected: FAIL.

- [ ] **Step 3: Implement attachment utility, dual storefront forms upload + `customizationMeta`, and Seoul Nginx 20m limit**

1. Implement `storefront/utils/inquiry-attachments.ts` (validation + FileReader Base64 helper + human-readable bilingual size formatter).
2. Update `storefront/types/storefront.ts`, `LegacyEnquiryForm.vue` (file picker list + remove button + bilingual validation prompts + `customizationMeta` in OEM mode, keeping `localStorage` draft free of raw Base64 blobs to avoid 5MB Web Storage quota crash), and `InquiryForm.vue`.
3. Add `client_max_body_size 20m;` inside `location ^~ /api/public/crm/` in `deploy/seoul-storefront/nginx.conf.template`.

- [ ] **Step 4: Run storefront tests & type-check to verify they pass**

Run: `pnpm --filter storefront test && pnpm --filter storefront exec nuxi typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add storefront/ deploy/seoul-storefront/nginx.conf.template
git commit -m "【新增】storefront与部署 - 独立站询盘图纸附件上传、OEM结构化透传与首尔网关对齐"
```

---

### Task 7: 管理后台 960px 单屏跟单指挥抽屉、联系人跟进组件与双站投产联检页

**Files:**
- Modify: `web/src/api/crm/inquiry.ts`
- Modify: `web/src/api/crm/account.ts`
- Modify: `web/src/api/crm/routing.ts`
- Modify: `web/src/api/order/quote.ts`
- Create: `web/src/views/crm/inquiry/attribution-view.ts`
- Test: `web/src/views/crm/inquiry/attribution-view.spec.ts`
- Create: `web/src/views/crm/components/CrmContactManager.vue`
- Create: `web/src/views/crm/components/CrmFollowUpForm.vue`
- Modify: `web/src/views/crm/inquiry/components/InquiryDetailDrawer.vue`
- Modify: `web/src/views/crm/inquiry/index.vue`
- Modify: `web/src/views/crm/account/components/AccountDetailDrawer.vue`
- Modify: `web/src/views/crm/account/components/AccountEditDialog.vue`
- Modify: `web/src/views/crm/settings/index.vue`

**Interfaces:**
- Consumes: All backend HTTP endpoints from Tasks 3, 4, and 5.
- Produces:
  - `parseReadableAttribution(sourceSnapshot, customizationMeta)` utility converting raw first/submit touch UTM/gclid/fbclid/landing URLs & OEM meta into structured display badges.
  - 960px `InquiryDetailDrawer.vue` (Header attribution bar + Tab 1 AI Pre-review & Brand Mail Quick Reply + Tab 2 Quick Quote Draft / Bilingual PDF Preview / Single-owner Self-Approve Send + Tab 3 Follow-up Notes & Contacts + Account Tier/Tags).
  - Deep-link auto-open on `/crm/inquiry?inquiryId=...` & `/crm/inquiry?opportunityId=...`.
  - `CrmSettings` default first tab `soloAi` («单人 + AI 投产配置与联检») with 4-pillar readiness lights & one-click «一键初始化 AI 外贸跟单专员».

- [ ] **Step 1: Write failing web unit test for attribution & AI triage view model**

Create `web/src/views/crm/inquiry/attribution-view.spec.ts` asserting `parseReadableAttribution` accurately classifies Google Ads (`gclid`), Meta Ads (`fbclid`), UTM campaigns/terms, organic referrer, direct landing path, submit URL, and OEM/ODM quantity badges without throwing on legacy/camelCase or empty snapshots.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter web test -- attribution-view`
Expected: FAIL.

- [ ] **Step 3: Implement API clients, shared Contact/Follow-up components, 960px Inquiry Command Drawer, and Settings Readiness tab**

1. Implement `attribution-view.ts` and extend `web/src/api/crm/{inquiry,account,routing}.ts` + `web/src/api/order/quote.ts`.
2. Build `CrmContactManager.vue` (`N1Table` with `persist-key`, add/edit/primary/delete contact + Email/Phone/WhatsApp identities) and `CrmFollowUpForm.vue` (channel select, content, stage advance, `nextFollowAt` picker), mounting both in `InquiryDetailDrawer.vue` (Tab 3) and `AccountDetailDrawer.vue` (plus tier/tags/industry fields in `AccountEditDialog.vue`).
3. Upgrade `InquiryDetailDrawer.vue` to `size="960px"` with readable attribution header + collapsible raw JSON, Tab 1 (AI triage card + adopt tags/validity + `MailThread` history + prefilled brand email reply composer with optional quote PDF attachment), Tab 2 (opportunity quotes `N1Table` + «从询盘商品一键生成报价草稿» + reuse `QuoteSaveDialog` / `QuoteDetailPreviewDialog` + one-click self-approve & send), and Tab 3; wire `route.query.inquiryId` / `opportunityId` auto-open in `crm/inquiry/index.vue`.
4. Add default first tab `soloAi` in `crm/settings/index.vue` showing per-site 4-pillar readiness badges, direct owner / AI worker / auto-receipt editors, deep-link jump to `/mail/routing`, and one-click AI sales worker bootstrap.

- [ ] **Step 4: Run full repository DoD verification (`pnpm check`)**

Run: `pnpm check`
Expected: PASS (all lint, type-check, server/web/storefront unit tests, and server API e2e tests green).

- [ ] **Step 5: Commit**

```bash
git add web/
git commit -m "【新增】web - CRM单屏跟单指挥抽屉、联系人跟进组件与双站AI投产联检面板"
```
