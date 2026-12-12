# Git 变动审查日志

> 由 AI 审查循环自动维护：每 30 分钟扫描一次仓库的 git 变动与提交，审查范围涵盖**功能实现、架构设计符合性、遗留问题**三方面。
> 审查依据：`CLAUDE.md`、`rules/`（base.md / code-style.md / testing.md / branding.md）与 `docs/` 架构设计文档。
> 用户明确说「结束」时停止扫描。

---

## 扫描 #1 · 2026-12-11 14:45 · 基线 HEAD `1a4ea76`

**变更规模**：无新提交（HEAD 仍为 `1a4ea76`），全部为工作区未提交变更——43 个已跟踪文件修改（+2588 / -100 行）+ 233 个未跟踪新文件（约 4.4 万行）。
**变更主题**：TradeFlow 一期 Stage 0 ~ 1 主体落地 + Stage 2 ~ 4 前端先行，对应实施计划 `PL-02`（站点数据范围）、`PL-03`（Outbox 运维）、`ST-01`（pim）、`ST-02/03`（cms + storefront），并预写了 growth / crm / mail / notification 等域的前端页面与设计文档。

**验证基线**：`pnpm check` 全绿（server 单测 307 + e2e 49、web 单测 146、storefront 单测 13）。

### 一、功能实现状态

**已落地（server 端 + storefront + web 对应页面齐备）**：

1. **PL-02 数据范围体系**：`RoleEntity.dataScope`（0 全部 / 1 按站点 / 2 按团队 / 3 仅本人）+ 新表 `system_user_site_scope`（部分唯一索引兼容软删）+ `SiteScopeService` 判定引擎（无启用角色 / 异常配置一律 fail-closed；多角色取最宽 `min(role.dataScope)`）+ P0 六个预置业务角色常量（boss / site_ops / sales_manager / sales_rep / merchandiser / finance，固定 UUID `…0071~0076`）+ 手写迁移同源写入。`auth.getPermissionInfo` 一次拉齐数据范围供前端使用。
2. **S3 存储驱动**：`StorageModule` 按 `STORAGE_DRIVER` 动态装配 local / s3（非法驱动与缺失配置启动 fail-fast）；`S3StorageService` 支持 AWS SDK v3，签名下载 URL 上限 60 秒；compose 基础设施由 MinIO 换为 RustFS 并新增 Mailpit。
3. **私有文件受控下载**：`StorageController`（路径规范化 + 文件名消毒 + nosniff / no-store）+ `StorageAccessPolicyRegistry`（按 `private/<module>/<domain>/` 前缀注册归属校验器，未命中一律 403 fail-closed）。
4. **Outbox 异常队列运维**：状态概览（FILTER 聚合）/ 分页筛选 / 详情 payload 脱敏 / 重放（DEAD、UNKNOWN）/ 取消（PENDING、UNKNOWN、DEAD，强制原因）/ 批量取消防呆；新增权限点 4 个。
5. **pim 商品中心与 cms 站群模块**：server 端两模块全量落地（约 90 文件），权限点注册表接入、错误码子域登记、storefront 公开渲染接口、SSR 页面与询盘链路（细节见分块审查记录）。
6. **段位登记同步**：接入指南登记 `003 pim ~ 010 analytics` 十段；统一响应设计同步子域表（system 扩至 007/008/009）；权限点总数 34 → 39（system 35 + demo 4）。
7. **前端先行范围**：web 端 9 个新域的路由 / API / 页面（cms、pim、growth、analytics、order、crm、mail、notification + system/outbox）+ 站点范围分配弹窗；storefront 多站点渲染管线（块渲染 / 产品页 / 询盘购物车 / 归因 / i18n / robots / sitemap / 预览中间件）。
8. **文档先行已履行**：11 篇新域设计文档 + 2 篇总纲（架构 v2.0 / 一期实施计划）+ 交互原型 HTML，`docs/README.md` 索引同步。

**实现与计划差距**：crm / growth / mail / notification / order / analytics 六域**仅设计文档与前端就位，server 模块未实现**（约 93 条前端已封装的端点无后端控制器）。属计划内分期推进（实施计划 Stage 2~4 排期在后）还是遗留，待确认；但前端已达成的「可点」状态受三条接线断裂制约（见 P0）。

### 二、架构符合性（主审 system / storage / migration 部分）

1. ✅ 实体继承 `BaseEntity`、蛇形命名、部分唯一索引 `WHERE deleted_at IS NULL` 与既有 `role.entity` 风格一致
2. ✅ 迁移为唯一建表通道：手写迁移 `AddSiteScopeAndBusinessRoles` 与 `system.constants.ts` 常量注释声明同源，up/down 完整可回滚
3. ✅ 错误码九位分段正确：新增子域 007 数据范围（`100700000` 起）/ 008 存储下载 / 009 Outbox 运维
4. ✅ 权限点注册表多模块聚合约定遵守；`super_admin` 全集由后端 `allCodes()` 收敛语义未破坏；内置角色保护从「仅 super_admin」合理扩展为全部内置角色禁删、super_admin 禁改
5. ✅ 后端日志全部使用 Nest `Logger`；未发现 `console.*`
6. ✅ 模块依赖方向正确：`system_user_site_scope` 用逻辑外键指向 `cms_sites`，不反向 import cms 实体（避免 system → cms 依赖）
7. ✅ 文件头部注释（作者 Void / 2026-12-11）规范携带
8. ⚠️ `system` 模块注入 `worker/` 目录的 `OutboxService` 与 `OutboxTaskEntity`——`OutboxModule` 以 `@Global()` + 导出 `TypeOrmModule` 的方式支撑，装配可运行，但 system（API 进程）与 worker（独立进程）共享服务归属上跨了目录边界，后续 worker 演进时需留意双向耦合

### 三、遗留问题

**P0（阻断级，建议合入前必须处理）**：

1. **cms / pim 模块未接线**：`app.module.ts` 与 `worker/worker.module.ts` 均未导入 `CmsModule` / `PimModule`，全部 `/api/cms/*`、`/api/pim/*` 接口不可达、权限点不注册、前端整组页面落空（详见分块审查 ①）。
2. **三条 Outbox 异步链路无消费者**：发布 / 域名探测 / 媒体抓取三个 handler 均未注册进 `WorkerHandlerRegistry`，任务入队后 Worker 一律标记失败——站点发布永远停在 PUBLISHING，媒体任务永远 PENDING。

**P1（建议提交前处理）**：

1. **site-scope 端点双前缀重复注册**：同一 `GET/PUT :id/site-scopes` 能力在 `UserController`（`system/user` 单数前缀，本次新增的方法）与 `UserSiteScopeController`（`system/users` 复数前缀）各注册一套，前端仅调用复数前缀——单数那套是冗余残留，应删除 `user.controller.ts` 内新增的两个方法；同时 system 域 `system/user/*` 与 `system/users/*` 前缀单复数混用，宜归一。
2. **批量取消覆盖原始错误信息**：`outbox-ops.service.ts:205` 批量取消将审计原因写入 `lastError` 字段，覆盖任务原有的失败错误信息，排障时无法追溯原始异常；建议原始 `lastError` 移入 `result` 或加前缀保留。

**P2（记录备查）**：

3. **S3 下载全量缓冲**：`s3-storage.service.ts:72` `getObject` 将对象整体读入内存再走 `StreamableFile`，大附件（邮件附件、单证）存在内存峰值风险；后续可改流式透传。
4. **数据范围判定无缓存**：`SiteScopeService.getScopeContext` 每次调用查 5+ 表（user / roles / siteScopes / 全量部门表 / 部门成员），`resolveTeamUserIds` 全表加载部门；`assertSiteAccess` / `assertRecordAccess` 每请求重复计算。当前规模可接受，进入 Stage 2 高频 CRM 接口后建议加请求级或短 TTL 缓存。
5. **RustFS 服务无健康检查**：`deploy/docker-compose.infra.yml` 原 MinIO 有 `healthcheck`，替换 RustFS 后未补（PG 正常），编排自愈能力降级。
6. **`getSiteScopes` 顶层 remark 语义模糊**：`user.service.ts:166` 取「第一条非空 remark」，多条授权备注不同时返回值有歧义（`remark` 设计为授权级共享字段，建议文档明确或改为逐站点 remark）。

### 分块审查记录（并行代理）

#### ① server cms + pim 模块详审

**总评**：领域建模、实体 / 权限 / 错误码纪律与安全设计（SSRF、预览令牌、幂等批次）整体质量高、与设计文档对齐度好；**最大缺口是装配未完成**——模块未挂入根模块、Worker handler 未注册，代码纵然正确也无法触达，属接线遗漏（前端与文档均已就位，佐证非有意暂缓）。

**P0 · 严重（阻断功能触达）**：

1. **模块未接线**：`app.module.ts` imports 中无 `CmsModule` / `PimModule`，`worker/worker.module.ts` 同样未导入——启动后所有 `/api/cms/*`、`/api/pim/*` 请求 404，权限点不注册，前端 cms / pim 整组页面落空。
2. **Outbox handler 从未注册**：`CmsSitePublishHandler`、`CmsDomainVerifyHandler`、`PimMediaFetchHandler` 无任何 `WorkerHandlerRegistry.register` 调用，Worker 对这些 taskType 一律 `markFailed`（`worker.runner.ts:103`）——发布接口返回成功后 release 永远停在 PUBLISHING，站点无法转 ACTIVE，媒体任务永远 PENDING。

**P1 · 高 / 中**：

3. **导入幂等判定与版本快照错位**：`import.service.ts:382` 的 contentHash 把新远程 URL 计入 images，而 `:692` 的版本快照不含 URL——同一文件二次导入 hash 永不相等，标 UPDATE 而非 SKIP（违反设计「第二遍全部 SKIP」承诺），每次重导堆一条冗余不可变版本。
4. **公开接口绕过 host 隔离模型**：`storefront-public.service.ts:192` `getPage` / `getProducts` / `getProductBySlug` 只凭 query 参数 `siteId` 放行，与 `resolve` 的 host→site 归属校验脱钩——知道 siteId 即可跨站读取任意启用站内容。
5. **预览态别名域重定向丢令牌**：`cms.utils.ts:96` 重定向剔除参数时把 `previewToken` 一并丢掉，带令牌命中别名域 301 到主域后按无令牌草稿站返回 NOT_FOUND。
6. **版本号 / 幂等键并发竞态**：发布 versionNo「查最大 +1」与 `provision.service.ts:69` clientBatchKey 先查后插，并发时靠唯一索引兜底返回 500 而非幂等结果（双击发布 / 批建场景）。
7. **SSRF 存在 DNS rebinding TOCTOU 窗口**：`media-fetch.handler.ts:293` `dns.lookup` 校验后 `:315` `fetch()` 自行重新解析域名，恶意域名两次解析可绕过内网拦截（重定向每跳有重校验，同一请求内未固定 IP 直连）。
8. **缓存失效空实现却宣称成功**：`site-publish.handler.ts:37` 回滚与正常分支均无缓存清理动作仍返回 `cachePurged: true`——快照已切换但 storefront / CDN 旧缓存可能继续输出旧页面（设计 §3.4 `cms.cache.purge` 未实现）。

**P2 · 低（择要）**：

9. 覆写判定粒度偏离设计：`page.service.ts:130` 保存即把全部区块 `isOverridden = true`（含与模板默认一致的区块），保存一次即永久跳过模板同步，与设计 §3.2「按内容差异对比」不符。
10. 多处裸字符串业务错误绕过错误码常量表（collection / site / provision / page / import / site-product 六处），违反「错误码常量唯一出处」；`site-product.service.ts:269` 产品停用复用 `SKU_DISABLED_FORBIDDEN` 码文案语义错位。
11. 唯一性校验全为先查后插，无 DB 冲突捕获，并发窗口下 500 而非语义化重复错误。
12. 测试覆盖空洞：template.service（syncSites / impactPreview）、category 防环深度、page.saveBlocks 软删分支、`cms.utils.normalizeHost` 正则等无直接 spec。
13. `@Optional()` 静默降级面扩大：权限注册表注入与 `sku.service.ts:518` outboxService 缺失时媒体任务只落库不入队且无补偿扫描——demo 样板纪律是缺依赖即 fail-fast。
14. 公开接口全量拉取 + 内存分页（getProducts / sitemap），产品数千时是限流下的放大点；媒体任务 URL 级无去重、软删后仍继续下载回填；批建站点数无 `@ArrayMaxSize` 上限。

#### ② storefront 渲染管线详审

**总评**：storefront 前端工程自身结构清晰、纯函数层测试到位（13 用例 + 类型检查通过），但**未经过一次真实前后端联调**——下述 5 项契约断裂任意一项都会让 C 端主流程完全不可用。

**P0 · 致命（C 端主流程不可用）**：

1. **CMS 落地页渲染管线断链，首页与所有动态页必 404**：前端 `StorefrontPageView.vue:45` 判定 `!pageData.value?.page` 抛 404，而后端 `/public/storefront/pages` 返回的是**扁平** `StorefrontPageVo`（无 `page` 嵌套对象，`dto/storefront.dto.ts:41`）——条件恒为真，6 种块组件全部无法到达；次生错位：`seoI18n` 在顶层但前端读 `page.seoI18n`，SEO 描述恒空。
2. **询盘提交端点不存在**：`InquiryForm.vue:133` 提交 `POST /api/public/crm/inquiries`，但 server 端**无 crm 模块**（全库确认）——多 SKU 询盘这一核心转化功能提交必失败（与实施计划 CR-02 未实现一致）。
3. **客户端 API 无代理配置**：`nuxt.config.ts` 无 devProxy/routeRules，客户端取 `public.apiBase='/api'` 打到 Nuxt 自身 3100 端口——客户端侧搜索、翻页、询盘提交、埋点全部 404；仅 SSR 侧可达后端，生产依赖反向代理但仓库内无配置或文档承载该约定。
4. **分页参数 400**：前端发 `page`，后端 `PageParamDto` 是 `pageNo` 且全局 `forbidNonWhitelisted: true`——产品目录页与 PRODUCT_GRID 块数据请求直接 400。
5. **产品字段全面错位**：前端读 `slug/name/coverImage/code`，后端 VO 是 `siteSlug/titleI18n/coverImageKey/spuCode`——产品名恒空、图片恒缺省、详情链接渲染为 `/products/undefined`。

**P1 · 高 / 中（部署与安全）**：

6. **SSR 内部调用击穿后端限流**：storefront 控制器限流 120 次/分/IP，SSR 侧全体访客共享 Nitro 出口 IP 一个配额（约 40 次渲染/分钟触顶），触顶后 resolve 失败统一降级 404——高峰期整站间歇 404；需内部调用豁免或透传真实客户端 IP。
7. **SEO hreflang/canonical 指向死链**：后端为非默认语种生成 `/zh-CN/products` 前缀路径，但 storefront 语言切换走 `?lang=` 查询参数、无 locale 前缀路由——交替链接与 sitemap alternates 全部 404。
8. **X-Forwarded-Host 无条件信任**：`site-host.ts:37` XFF 优先且无受信代理配置项，直连 3100 时可伪造头渲染任意已注册站点（内容公开故危害有限，但受控网关前提无代码兜底）。
9. **预览 token 经 Referer 泄漏**：token 走 URL query 且站内链透传，预览页未设置 Referrer-Policy——从预览页点外链时含 token 的 URL 进入第三方 Referer。
10. **富文本正则清洗可绕过**：`sanitizeRichTextHtml` 要求闭合标签，无闭合的 `<script src>` 残留且浏览器会执行；建议换 DOMPurify 或服务端白名单。
11. **resolve 全部异常统一 404 + 无服务端缓存**：500 / 网络抖动 / 限流 429 与站点不存在不可区分；后端给出的 `cacheKey` / `releaseVersion` 前端弃用，每请求直查数据库，与限流问题叠加放大。

**P2 · 低（择要）**：

12. 询盘清单仅存 useState 刷新即丢（未落 localStorage）；目录页翻页后勾选 SKU 残留计数虚高；robots/sitemap 透传丢弃后端 `Cache-Control`；产品价格字段（referencePrice/currency）后端就绪前端零渲染；前后端 Host 规范化规则不一致（前端允许单标签 localhost、后端强制带点——本地开发 resolve 必 NOT_FOUND 且无文档说明）；resolve 请求不传 `path` 致后端重定向参数成死参数。
13. **e2e 空白**：`e2e/` 目录无任何 storefront 用例，`pnpm check` 对 storefront 只跑 13 个纯函数单测——上述契约断裂全部漏网的直接原因。建议补 storefront 浏览器 e2e 后再修契约。

#### ③ web 端七域页面与权限契约详审

**总评**：代码风格、组件规范、单测补充（api 层 6 个新 spec 全过）与头部注释执行得很好；cms / pim / outbox 三个有后端支撑的域前后端契约对齐度高（26 + 6 组控制器路由逐条核对一致）。以下已经主扫描交叉验证修正（原代理报告的「type-check 失败」未复现——主扫描复核 `vue-tsc --build` exit 0；「六组路由全部未合并」修正为实际 3 合并 / 5 孤儿）。

**P0 · 致命（前端增量不可达）**：

1. **五组路由模块孤儿未注册**：`web/src/router/index.ts:41` 的 `layoutChildren` 已合并 cms / pim / growth 三组，但 **crm / mail / notification / analytics / order 五组路由文件未导入合并**——侧栏菜单无从生成、直链 404（analytics / order 两域的 views 与 api 文件在未跟踪清单深部，首轮 status 展示截断遗漏）。
2. **crm / growth / mail / notification 四域权限点 server 端 0 登记**：server 端无这四个模块目录，super_admin 全集 = 注册表 `allCodes()` 后端收敛——即使补上路由注册，四域的菜单（`meta.permission`）与全部 `v-hasPermi` 按钮对**包括 super_admin 在内的所有角色**都不可见，共涉 61 个前端权限点。与 server 缺口（分块 ①② 同源）属同一「前端先行、后端未动工」状态。

**P1 · 高（运行时缺陷）**：

3. **cms「仅看异常」开关必现 400**：`api/cms/site.ts:364` 的 `hasAlert` 参数与 `hasAlert` / `alertReasons` VO 字段在后端 `SitePageDto` 无声明，全局 `forbidNonWhitelisted: true` 直接拒绝——后端补字段或前端移除开关，二选一。
4. **crm 询盘附件「受控链接」按钮必然 401**：`InquiryDetailDrawer.vue:108` 用 `<a :href>` 直链 `/api/system/storage/download`，浏览器导航请求无 JWT 头必被拒；同页「鉴权下载」按钮（axios blob）才是可用路径，直链应移除或改短时票据方案。

**P2 · 中（数据范围闭环只做了一半）**：

5. **auth store 新增的站点范围 API 零消费方**：`stores/auth.ts` 的 `hasSiteAccess` / `isAllDataScope` / `siteScopeIds` / `dataScope`（含配套 spec）在 views / router / layouts 中零引用；14 个按站点筛选的页面拉取的仍是全量站点列表，非 ALL 范围用户可见全部站点。
6. **SiteScopeDialog 站点下拉未接线**：`user/index.vue:120` 挂载弹窗未传 `load-site-options`，管理员只能手输站点 UUID（cms 站点列表 API 就在同一仓库）。
7. **`buildXxxDownloadUrl` 三处复制**：`api/crm/inquiry.ts` / `api/mail/thread.ts` / `api/order/quote.ts` 各自拼 `/api/system/storage/download?...`，应抽公共层。
8. **`utils/permission.ts` 的 `DOMAIN_LABELS` 未登记 cms / pim 新域**：接入指南第 7 步要求新模块接入时登记，缺失则角色分配弹窗回退为原始域标识。

**P2 · 低（择要）**：

9. `SiteScopeDialog.vue:53` 是全仓库唯一一处 `el-table`，违反「表格场景一律 N1Table」；另有 7 处直接用 EP 色变量而非 `--n1-*` token。
10. `canViewTeamQueue` 绕过 `hasPermission` 封装直查 permissions 数组（crm/workbench）；mail 附件抽屉残留无消费方的 `data-download-endpoint` 属性。
11. 14 个页面站点下拉统一 `pageSize: 100` 硬截断，站点超 100 后不全且无搜索。
12. `NotificationCenter` 路由无 `meta.permission`（登录即可见）——若属全员功能合理，建议文档显式说明取向差异。
13. **浏览器 e2e 零新增**：`e2e/tests/` 无新用例，rules/base.md 第 5 条「前端交互功能优先补 Playwright」未执行——cms / pim / outbox 是当前可全链路验收的域。

### 扫描 #1 结论

本次变更**代码纪律与领域建模质量高**（`pnpm check` 全绿、实体 / 权限 / 错误码 / 文档先行全部遵守、安全设计普遍 fail-closed），但存在**三类系统性的「最后一公里」缺口**，导致大部分增量当前实际不可用：

| 缺口类型 | 内容 | 影响 |
| --- | --- | --- |
| 装配接线遗漏 | cms/pim 模块未挂根模块；3 个 Outbox handler 未注册；crm/mail/notification/analytics/order 5 组前端路由未合并 | 后端 404、异步链路停摆、前端 404 |
| 前后端契约断裂 | storefront 5 处（页面结构 / 询盘端点 / 代理 / 分页参数 / 产品字段）+ cms hasAlert 400 + 附件直链 401 | C 端主流程不可用、个别管理功能报错 |
| 分期错位 | crm/growth/mail/notification/order/analytics 六域前端与文档先行、后端未动工（93 条端点缺失） | 61 个权限点未登记致四域对超管也不可见 |

**建议处理顺序**：① 补齐三处装配接线（工作量小、收益最大）；② 修 storefront 五处契约（以后端 VO 为准）；③ 确认六域分期节奏——若属计划内，建议在文档标注「前端先行」状态避免误判可用性；④ P1/P2 逐项消化。

---

## 扫描 #2 · 2026-12-11 15:40 · 基线 HEAD 仍为 `1a4ea76`

**变更规模**：无新提交；相对扫描 #1 工作区增量 **+124 个未跟踪文件、+473 行已跟踪修改**（46 文件 / 357 未跟踪）。
**变更主题**：开发仍在快速推进——Stage 1 三模块完成装配接线（响应扫描 #1 的 P0），**crm / growth / notification 三个新 server 模块落地**（crm 为半成品），新增 Stage 1 建表迁移与备份恢复脚本，补 2 个浏览器 e2e 用例。

**验证基线**：⚠️ **`pnpm check` 本次转红**——server lint **85 个 error 全部集中在 crm 模块 12 个文件**（`prefer-nullish-coalescing` / `prefer-optional-chain` / `require-await` / 1 处 unsafe-argument），lint 失败中止后续步骤；单独验证：server 单测除 `crm/lifecycle/lifecycle.service.spec.ts` 编译失败（TS2352，`spec:336` mock 对象断言缺 OutboxTaskEntity 属性）外全过、e2e 49 全过、web 151 全过（+5）、storefront 13 全过。**违反 rules/base.md 完成定义**（修复轨迹见文末时序备注：扫描窗口内 85 → 1 → 0 已全部修复）。**终验（15:55）`pnpm check` 恢复全绿：server 单测 360（+53，即三新模块用例）+ e2e 49 + web 151 + storefront 13，EXIT=0。**

### 一、增量内容与 P0 修复验证

1. ✅ **P0-1（模块接线）主体修复**：`app.module.ts` 挂载 `PimModule` / `CmsModule` / `GrowthModule`；`worker.module.ts` 注册 5 个 handler（pimMediaFetch、cmsDomainVerify、cmsSitePublish、growthAiGenerate、growthGscSync）——Stage 1 三模块纵贯线打通。
2. ⏳ **接线仍有缺口**：`crm.module.ts` 与 `notification.module.ts` 文件已存在（均含 `onModuleInit registerModule` 正确写法）但**未挂载 `app.module.ts`**——注册不生效；crm 的 attachment-scan / sla-check handler 与 notification 的 wecom-send handler 未在 worker 注册。mail / order / analytics server 模块仍缺。
3. ❌ **P0 storefront 契约 5 处未修复**：`StorefrontPageView.vue:45` 仍判 `pageData.value?.page`（后端扁平结构）、产品列表仍发 `page` 参数（后端 `pageNo`）、产品字段名仍未对齐、nuxt.config 仍无代理配置；询盘端点 server 侧**已实现**（`intake-public.controller` `POST /api/public/crm/inquiries`，路径与前端完全匹配、`@Public` + 免签名 + 限流 30/min）但 crm 模块未挂载，运行时仍 404。
4. ❌ **前端五组路由仍孤儿**：`router/index.ts` 的 `layoutChildren` 仍只合并 7 组（crm / mail / notification / analytics / order 路由文件未导入）。
5. **新迁移 `CreateStage1PimCmsGrowthTables`**：手写建表 pim 9 表 + cms + growth 全量（部分唯一索引、软删兼容正确），符合 ADR-005「迁移为唯一建表通道」。
6. **`deploy/backup.sh` + `restore.sh`**：对应实施计划 QA-01 冷恢复要求，PG pg_dump + 存储卷快照，头部注释规范（sh 用 `#`）。
7. **浏览器 e2e 补充**：新增 `e2e/tests/异步任务队列.spec.ts`（281 行）与 `站群与目录.spec.ts`（842 行）——扫描 #1 P2「e2e 空白」部分兑现。
8. `storefront/app.vue` 根壳增强：挂载 SiteHeader / SiteFooter / InquiryCartDrawer + 站点主题 token 注入 + 路由级归因采集。
9. `pnpm-lock.yaml` +1809 行（新依赖），`server/package.json` 相应变更。

### 二、上次登记问题修复跟踪

| 编号 | 问题 | 状态 |
| --- | --- | --- |
| P0-1 | cms/pim 模块未接线 | ✅ Stage 1 三模块已接线；⏳ crm / notification 模块已建未挂载 |
| P0-2 | Outbox handler 未注册 | ✅ 5 个已注册；⏳ crm ×2 + notification ×1 未注册 |
| P0-3/4/5 | storefront 契约断裂 ×5 | ❌ 未修复 |
| P1-1 | site-scope 双前缀重复 | ❌ 未修复（UserController 内 site-scopes 方法仍在） |
| P1-3 | cms hasAlert 必 400 | ❌ 未修复（server SitePageDto 仍无该字段） |
| P1-4 | 五组前端路由孤儿 | ❌ 未修复 |
| P2（SiteScopeDialog 接线 / 批量取消 lastError / RustFS healthcheck 等） | ❌ 均未修复 |
| P2-e2e 空白 | ✅ 部分兑现（+2 用例，覆盖异步队列与站群目录） |

### 三、三新模块详审（并行代理）

详见下方补充。

#### ④ crm / growth / notification 三模块详审（并行代理，12 spec / 53 用例实跑）

**总评**：三模块核心功能**全部落地且与设计文档高保真对齐**；**SiteScopeService 数据范围全面接入是本批最大亮点**（crm 六个业务 service 实现 SITE/TEAM/SELF 三级过滤 + 公海可见 + 跨站撞单脱敏，growth 非 ALL 用户禁建跨站活动）。**与 storefront 询盘契约完全匹配**（`InquiryForm.vue:105` 的 siteId/submissionKey/items/归因字段与 `intake.dto.ts:81` 一一对应，修正扫描 #1「契约待核对」的保守判断）。安全纪律好：AI/GSC/企微凭据全部 AES-256-GCM 加密落库 + 掩码回读、外呼均有超时（AI 30s / GSC 20s）、公开接口限流齐备、追踪链接防开放重定向、归因 utm 白名单过滤。

**中（3 条并发缺陷）**：

1. SLA 自动改派无前置状态条件，会覆盖并发认领：`sla-check.handler.ts:199` 不校验 assignment_status/owner 仍是扫描时快照，销售刚认领会被打回 PENDING_ACCEPT 且换人；应加条件 WHERE。
2. 公开受理幂等检查在事务外：`intake.service.ts:163` 检查与 `:194` 写入间有窗口，并发同 (siteId, submissionKey) 第二请求撞唯一索引抛 500 而非幂等回执。
3. 轮转游标读-改-写无行锁：`routing.service.ts:293` findOne→计算→save 非原子，并发受理轮转退化；首次并发创建 cursor 撞唯一索引回滚整个受理事务。

**中低（2 条）**：同客户同站无标题询盘过度归并商机（`intake.service.ts:935`，与设计「独立新需求新建商机」相悖）；公开 lead-clicks 允许伪造事件时间（`campaign.dto.ts:362` 仅校验格式无时间窗）。

**接线缺口（复核 + 扩大）**：

4. 未挂载缺口**比登记范围更大**：除已登记的 crm.attachment-scan / crm.sla-check / notification.wecom-send 外，还有 crm 的 delivery-after-sales / recommendation-dispatch / recommendation-scan-due 共 3 个 handler 未注册（`crm.module.ts:134`）。
5. **新发现隐性缺口**：即使补齐 handler 注册，`crm.sla.check` 与 `growth.gsc.sync` **均无定时入队方**（全仓库无 scheduler/cron 调用，GSC 仅手动触发接口）——SLA 超时扫描与 GSC 定期同步两条设计链路不会自动运行，需在接线时一并补定时调度。

**低（择要）**：企微 FAILED 防重靠字符串前缀耦合；81013 后不校验 verifyStatus 仍反复外呼；站内消息无幂等约束（重复 bizId 重复刷红点）；员工映射双向唯一校验非原子；GSC 规则 1 首周期静默不触发（窗口 7 天 < 规则 14 天）；裁决 MERGED 恒新建商机不复用既有开放商机。

**测试质量**：53 用例聚焦风险契约（幂等回执、并发认领、跨站隔离、加密不回显、降级链、单站失败隔离、SLA 工时扣除），符合 rules/testing.md 风险驱动原则。空白：三模块无 server HTTP e2e；resolveMatchReview / sla-check 自动改派 / 轮转游标并发无直接 spec（与并发缺陷正好对应，建议接线后优先补）。

> **时序备注（审查循环捕获的瞬时状态）**：扫描期间（15:40 前后）实测 `pnpm check` 因 crm 模块 **85 个 lint error** 失败、`lifecycle.service.spec.ts` TS2352 编译失败；随后复查降为 1 error（`PermissionRegistry` unused）→ 约 20 分钟内归零（lint 通过、6 用例全过）。完整「85 → 1 → 0」修复轨迹均落在本次扫描窗口内——工作区处于活跃修复状态，后续扫描以最新状态为准。

---

## 扫描 #3 · 2026-12-11 16:45 · 基线 HEAD 仍为 `1a4ea76`

**变更规模**：无新提交；相对扫描 #2 增量 **+112 个未跟踪文件、+2 个已跟踪修改文件**（48 文件 / 469 未跟踪）。
**变更主题**：**mail / order / analytics 三个 server 模块落地（十个业务模块目录齐全）** + crm / notification 挂载修复 + worker handler 补至 11 个 + 3 个新迁移（Stage 2 CRM/通知、Mail、Order、Analytics 建表）+ web 端 order / analytics / mail 页面与 API 补齐（约 20 个视图文件）。

**验证基线**：⚠️ **`pnpm check` 再次转红——server lint 92 errors**（`mail` / `order` / `analytics` 新代码引入，模式同扫描 #2 的 crm 85 errors：写完不跑 lint，修复依赖下一轮）。lint 中止后续步骤，测试单独跑：

- **server 单测 9 套件失败（65 过 / 74 总）**：8 个 mail spec + order/quote 1 个——全部为 **TS 编译错误**（spec 的 mock 辅助签名与 service 构造脱节：TS2339 `isOutbound` 不存在、TS2353 `campaignRepo` 不在 buildService 参数、TS2345 `never` 收窄），另 `mail.utils.spec.ts` 有 1 个**真实断言失败**：「群发收件人状态投影（乱序幂等）› 同级终态重复事件应保持原状态」Expected 3 / Received 4——投影函数疑似终态判定缺陷或用例口径错位，需人工裁决
- e2e 49 全过、web 151 全过、storefront 13 全过
- lint 错误在扫描期间 92 → **103**（新代码持续写入，分布：mail 14 文件 / order 1 文件）

**当前 DoD 状态：不满足**（lint 红 + 单测红），且与扫描 #2 相同模式——新模块「代码先写、检查后补」；mail/order/analytics 三模块属于明确的 WIP 状态。**这是连续第二轮出现「新模块合入即 lint 红」，建议在开发流中先跑 `pnpm --filter server exec eslint <新模块> --fix` 再继续。**

### 一、增量内容与接线状态

1. ✅ **crm / notification 模块挂载修复**：`app.module.ts:100` 挂载 `CrmModule` / `NotificationModule`——公开询盘受理 `POST /api/public/crm/inquiries` 至此可达。
2. ✅ **worker handler 注册补至 11 个**（pim 1 + cms 2 + growth 2 + crm 5 + notification 1）。
3. ⏳ **mail / order / analytics 三模块文件齐全但未挂载**：`app.module.ts` 无 MailModule / OrderModule / AnalyticsModule；mail 的 3 个 handler（imap-sync / smtp-send / esp-batch-send）未注册进 worker——Stage 3 / 4 域纵贯线仍断（与扫描 #2 的 crm/notification 半成品状态同构：模块先写、装配后补，属开发节奏而非缺陷，但每轮都在累积「已写不可用」的存量）。
4. ⏳ **定时调度仍缺**：`crm.sla.check` 与 `growth.gsc.sync` 仍无定时入队方（全仓库无 scheduler / cron）——上轮已登记。
5. ❌ **storefront 契约 5 处仍未修复**（`StorefrontPageView.vue:45` page 结构、`page` vs `pageNo`、产品字段、代理配置——连续三轮未动，建议升级优先级）。
6. ❌ **前端五组路由仍孤儿**（crm / mail / notification / analytics / order 未合并进 `router/index.ts`）。
7. **3 个新迁移**：`CreateStage2CrmNotificationTables` / `CreateMailTables` / `CreateOrderTables` / `CreateAnalyticsTables`——延续手写迁移纪律。

### 二、上次登记问题修复跟踪（累计视图）

| 问题 | #2 | #3 |
| --- | --- | --- |
| P0 storefront 契约 ×5 | ❌ | ❌（连续两轮） |
| 五组前端路由孤儿 | ❌ | ❌ |
| SLA/GSC 定时调度缺失 | 🆕 | ❌ |
| P1-1 site-scope 双前缀 | ❌ | ❌ |
| P1-2 hasAlert 400 | ❌ | ❌ |
| P1-3 SiteScopeDialog 站点下拉未接线 | ❌ | ❌ |
| P1-4 DOMAIN_LABELS 未登记新域 | ❌ | ❌ |
| el-table 违例 | 1 处 | **扩散至 3 处**（order/OrderDetailDrawer、order/QuoteSaveDialog 新增） |
| 新模块 lint 红 | crm 85（当轮修复） | **mail/order/analytics 92（未修）** |

### 三、mail / order / analytics 三模块详审（并行代理，约 2.1 万行）

**总评**：三模块骨架、权限/错误码/Outbox 契约、凭据加密（mailbox 凭据 / ESP apiKey / webhookSecret 全部 AES-256-GCM 且零回显）、UNKNOWN 防重发冻结、同事务幂等转单、看板 fail-closed 越权下钻拦截等核心工程难点实现质量较高；依赖方向干净（mail→crm、order→crm 单向端口注册、analytics 仅依赖实体层）。短板集中在三处：**order 资金域锁汇是占位实现、order 列表缺数据范围过滤、analytics 对 mail/order 事实源集成空转（0 占位）**。

**高（3 条）**：

1. **转单锁汇写死 1:1**：`sales-order.service.ts:136`——`fxRate=1`、`totalBaseAmount=totalAmount`，设计要求的 `order_fx_rate_snapshot` 实体不存在；订单成交锁汇是 finance 毛利与 analytics 金额的事实源，非美元订单全部本位币口径失真。
2. **order 报价/订单列表缺 SELF/TEAM 数据范围过滤**：`quote.service.ts:104` / `sales-order.service.ts:245` 仅过滤站点维度——跟单员（SELF）可列表翻看全站订单与报价（金额、客户名），详情虽被拦但列表已越权泄露；mail 的 `getThreadPage` 有现成对照实现。
3. **tsc build 失败**：`mail/transport/mail-clients.ts:121` TS2345（typeof 守卫未窄化）——与 9 个 spec 编译错误同属「未过完整自检」。

**中（10 条，择要）**：

4. IMAP 回溯窗口未生效 + 全量邮件一次性载入内存——首次接入大邮箱有 OOM / 长占串行通道风险；IMAP 客户端无 socket 超时。
5. 跨箱副本记录无幂等唯一索引，游标不推进时重复登记。
6. **人工归站不回填 thread.siteId**——线程按站点过滤将永久漏掉该线程，邮件与 CRM 询盘站点归属从此不一致。
7. **改单审批与确认复核缺数据范围校验（横向越权）**：`finance.service.ts:261` / `quote.service.ts:527` 直接按 id 操作，A 站主管可审批 B 站订单。
8. **退款凭证会推进应收核销**：allocation 循环不区分 `receiptType`，退款可把节点置 SETTLED 且未校验不超已实收。
9. SMTP 明确拒绝即永久 FAILED（临时拒绝 421/452 也不重试），DEAD 不可达，与设计状态机不符。
10. resolveUnknown 重放三步无事务，失败则消息卡死 UNKNOWN 状态机。
11. 出站去重指纹同毫秒冲突（`out:${now.getTime()}:${to}`），同毫秒同收件人两次发信撞唯一索引回滚 500。
12. 人工归站转 CRM 失败被 `.catch(() => undefined)` 静默吞掉——询盘凭空消失且无补偿。
13. 附件 `scan_status` 恒 PENDING 而下载策略要求 SAFE——邮件附件实际上永远不可下载（无扫描器推进状态）。

**低（择要）**：analytics finance 面板金额硬编码 0 占位（order 接入前，注释已声明）且与「不冒算」原则冲突；邮箱健康事实源未接 mail 实体（ambiguousMailCount 用了 CRM MatchReview 口径不符）；两套本位币常量不一致（analytics CNY vs order USD）；ESP webhook 按 email 回退匹配可能跨批次错配；webhook 验签依赖 JSON.stringify 键序（接真实 ESP 前需改 raw body）；BATCH_PAYMENT 缺口金额多币种混算；群发频次上限未实现（设计 §3.4）；报价 MAIL 通道发送未实现（hasPort 判断形同虚设）。

**补测基线（15:55 终验后追加验证）**：server 单测 9 套件失败（mail 8 + order/quote 1，全部 TS 编译错误）+ `mail.utils.spec.ts` 1 个真实断言失败（群发状态投影 Expected 3 / Received 4）——**mail/order/analytics 三模块当前为明确 WIP 状态，DoD 未达成**。

> **等待窗口巡检（17:00，同轮追加）**：lint 103 → **80**（修复进行中）；spec 总数 74 → 77（新增 3 个）；套件失败仍 9，**真实断言失败 1 → 3**：①群发收件人状态投影（乱序幂等）——持续存在；②「CRM 品牌发信 › 发信正文应经清洗后入库（脚本标签被剥离）」与「无既有线程时发信应新建线程」——mail 转发 CRM 链路新失败；③「报价幂等转单 › 正常转单（……锁定 1:1 汇率……）」用例名**按 1:1 汇率断言**——印证详审发现：锁汇 1:1 是有意占位而非疏忽，设计要求的汇率快照实现时需同步改测试口径。

> **等待窗口巡检 Ⅱ（17:25）**：套件失败 9 → **6**（mail spec 编译错误持续修复中），但编译修通后**暴露真实断言失败 3 → 14**——全部集中在 mail 模块（CRM 品牌发信 ×2、ESP Webhook 验签 ×1、SMTP 发送处理器 ×3、抑制名单 ×1、群发批次创建 ×1、物理邮箱服务 ×3、群发状态投影 ×1、逐收件人投递 ×2）——**mail 模块实现与测试口径存在系统性不一致**，量级表明该模块尚处「测试驱动开发中」阶段，DoD 距离全绿仍有明确差距。

---

## 累计遗留问题总览（截至扫描 #3 · 2026-12-11 17:05）

> 三轮扫描发现的开放问题收敛汇总。标注「#n」为首次登记的扫描轮次；「❌」表示截至本轮仍未修复。

### A. 阻断级（功能不可用，建议最先处理）

| # | 问题 | 首登记 | 状态 |
| --- | --- | --- | --- |
| A1 | cms/pim/growth 未挂载 app.module + 3 个 handler 未注册 | #1 | ✅ #2 修复 |
| A2 | crm/notification 未挂载 + 6 handler 未注册 | #2 | ✅ #3 修复（handler 11 个） |
| A3 | **mail/order/analytics 未挂载 app.module + mail 3 handler 未注册** | #3 | ❌ 待装配 |
| A4 | **crm.sla.check / growth.gsc.sync 无定时入队方**（SLA 超时扫描与 GSC 同步不会自动运行） | #2 | ❌ |
| A5 | **storefront 落地页结构错位（`page.page`）**——首页与动态页必 404 | #1 | ❌ 连续三轮 |
| A6 | **storefront 分页参数 `page` vs `pageNo`（400）** | #1 | ❌ 连续三轮 |
| A7 | **storefront 产品字段全面错位**（空壳渲染） | #1 | ❌ 连续三轮 |
| A8 | **storefront 客户端无代理配置**（客户端侧请求全部 404） | #1 | ❌ 连续三轮 |
| A9 | **前端 crm/mail/notification/analytics/order 五组路由未合并**（直链 404、菜单不可见） | #1 | ❌ 连续三轮 |
| A10 | **四域权限点 server 端 0 登记**（crm/growth/mail/notification 共 61 个权限点，菜单对超管也不可见）——注：#3 后 crm/growth/notification 的 server permissions.ts 已落地，权限点登记随模块挂载生效；mail/analytics 待挂载后生效 | #1 | ⏳ 大部分随 #3 解决，随 A3 收尾 |

### B. 高风险（安全 / 资金正确性）

| # | 问题 | 首登记 | 状态 |
| --- | --- | --- | --- |
| B1 | **order 报价/订单列表缺 SELF/TEAM 数据范围过滤**（跟单员可看全站订单金额） | #3 | ❌ |
| B2 | **order 改单审批 / 确认复核缺数据范围校验**（A 站主管可审 B 站订单） | #3 | ❌ |
| B3 | **转单锁汇写死 1:1**（`order_fx_rate_snapshot` 未实现；测试按 1:1 断言，属有意占位） | #3 | ❌ 需设计补齐 + 测试同步改口径 |
| B4 | **退款凭证推进应收核销**（不区分 receiptType） | #3 | ❌ |
| B5 | SSRF DNS rebinding TOCTOU 窗口（媒体抓取未固定 IP 直连） | #1 | ❌ |
| B6 | SSR 内部调用击穿后端限流（全体访客共享一个 IP 配额，高峰整站间歇 404） | #1 | ❌ |
| B7 | 导入幂等判定与版本快照错位（二次导入永不 SKIP，堆冗余不可变版本） | #1 | ❌ |

### C. 中风险（功能缺陷，择要）

| # | 问题 | 首登记 |
| --- | --- | --- |
| C1 | SLA 自动改派覆盖并发认领（无前置状态条件） | #2 |
| C2 | 公开受理幂等检查在事务外（并发同键 500） | #2 |
| C3 | 分单轮转游标无行锁（轮转退化） | #2 |
| C4 | 人工归站不回填 thread.siteId（线程永久漏掉） | #3 |
| C5 | resolveUnknown 重放非原子（消息卡死 UNKNOWN） | #3 |
| C6 | 人工归站转 CRM 失败静默吞掉（询盘凭空消失） | #3 |
| C7 | 出站去重指纹同毫秒冲突（撞唯一索引 500） | #3 |
| C8 | 邮件附件 scan_status 恒 PENDING（附件永不可下载） | #3 |
| C9 | IMAP 无回溯窗口 + 无内存上限（大邮箱 OOM 风险） | #3 |
| C10 | SMTP 一发即败永久 FAILED（DEAD 不可达，状态机不符） | #3 |
| C11 | cms 发布缓存失效空实现却报成功 | #1 |
| C12 | 预览态别名域重定向丢令牌 | #1 |
| C13 | 公开接口凭 siteId 参数绕过 host 隔离语义 | #1 |
| C14 | 版本号 / 幂等键并发竞态（双击发布返回 500 而非幂等结果） | #1 |

### D. 流程纪律（连续出现，建议固化到开发流）

| # | 问题 | 观察 |
| --- | --- | --- |
| D1 | **新模块合入即 lint 红**（#2 crm 85 → 当轮修复；#3 mail/order/analytics 92→103→80 修复中） | 建议：每完成一个模块跑 `pnpm --filter server exec eslint <模块> --fix` |
| D2 | **spec mock 签名与 service 构造脱节**（mail 8 个 + order/quote 1 个套件编译失败） | 建议：spec 提交前本地跑一次 `pnpm --filter server run test` |
| D3 | el-table 违例扩散（#1 的 SiteScopeDialog 1 处 → #3 新增 order 2 处） | 违反「表格一律 N1Table」 |
| D4 | DOMAIN_LABELS 未随模块登记新域（cms/pim/growth/mail/order/analytics） | 接入指南第 7 步 |
| D5 | 浏览器 e2e 仅覆盖站群/目录/异步队列，mail/order/analytics/CRM 无用例 | rules/base.md 第 5 条 |

### E. 修复优先级建议

1. **立即**（随 WIP 收尾）：A3 装配 + A4 定时调度 + D1/D2 清零 check + B1/B2 越权（小改动）
2. **合入前**（管理端可用性）：A5~A9 storefront 契约与路由（连续三轮未动，是「用户可见不可用」的最大面）
3. **Stage 3 验收前**（资金正确性）：B3 锁汇、B4 退款核销、C4/C6/C8 邮件链路
4. **按节奏消化**：C 档其余 + B5~B7

### F. 扫描 #3 web 端增量补查（17:10，等待窗口）

order / analytics / mail 三域约 20 个新视图文件规则符合性抽查：

- ✅ **路由 name ↔ 页面 `defineOptions` 契约逐一成立**（OrderQuote / OrderSales / AnalyticsDashboard / MailThread / MailRouting / MailCampaign）
- ✅ 主列表页与多数抽屉正确使用 N1Table（order/sales、order/quote、analytics/dashboard 及其抽屉组件）
- ❌ el-table 违例确认为 2 处：`order/sales/components/OrderDetailDrawer.vue`、`order/quote/components/QuoteSaveDialog.vue`（与 D3 记录一致）
- ⏳ 三域路由文件仍为孤儿（随 A9 收口）

### G. 文档合规快扫（rules/base.md 第 4 条）

- ✅ 13 篇新文档**无 ASCII 字符画违规**（图表一律 mermaid，合计 40 个 mermaid 块）
- ✅ `docs/README.md` 索引与实际文件一一对应，11 篇设计文档全部入索引
- ✅ 目录与文件名全部中文命名，符合规范


### H. A5~A8 storefront 契约修复对照表（连续三轮未动，供直接执行）

| # | 断裂点 | 前端现状 | 后端现状 | 建议修法 |
| --- | --- | --- | --- | --- |
| A5 | pages 响应结构 | `types/storefront.ts:130` 定义 `{page, blocks, seo, products}` 嵌套；`StorefrontPageView.vue:45` 判 `!pageData.value?.page` 恒真→404；`:51` 读 `page.seoI18n` | `StorefrontPageVo` **扁平**直出（`dto/storefront.dto.ts:41`） | 以后端为准改前端类型与取值：顶层直取 blocks / seoI18n / titleI18n；删 `page` 判空与 `products` 字段 |
| A6 | 分页参数 | `pages/products/index.vue:43`、`ProductGridBlock.vue:58` 发 `page` | `PageParamDto.pageNo` + 全局 `forbidNonWhitelisted` → 400 | 前端改发 `pageNo`；响应取 `list`（前端 `items/list/records` 三态兼容中仅 `list` 真实存在，删死代码） |
| A7 | 产品字段 | 读 `slug / name / coverImage / code / categoryName` | VO 为 `siteSlug / titleI18n / coverImageKey / spuCode`（无 categoryName） | 字段对齐 + i18n 字段经 `pickI18nText` 取当前语种；`sku.name`→`nameI18n`；补渲染 `referencePrice / currency`（后端已就绪） |
| A8 | 客户端 API 基址 | `nuxt.config.ts` 无 devProxy；客户端打 Nuxt 自身 3100 → 404 | 后端 3000 | dev 加 `nitro.devProxy['/api'] → 'http://localhost:3000'`；生产在部署文档固化「反代 /api → server」约定 |
| — | SEO 死链 | 语言切换走 `?lang=` 查询参数 | 后端 canonical/hreflang 生成 `/zh-CN/...` 前缀路径 | 需产品决策：后端 canonical 改 query 形态，或前端补 locale 前缀路由（当前全部交替链接 404） |
| — | 询盘端点 | 提交 `POST /api/public/crm/inquiries` | **已实现且字段一一匹配**（crm 挂载后可达） | 无需改；补一次端到端手测即可勾销 |
### I. Outbox taskType 契约一致性专项（等待窗口 17:30）

- ✅ 全部 handler 与入队侧 **taskType 走模块常量对象**（编译期保证一致），11 个已注册 handler 的 taskType 与常量逐一吻合
- ✅ 跨模块双定义核对：order 入队 `ORDER_OUTBOX_TASKS.DELIVERY_CONFIRMED` 与 crm 消费 `CRM_OUTBOX_TASKS.ORDER_DELIVERY_CONFIRMED` 字面值一致（均为 `'order.delivery.confirmed'`）——**建议**收敛为单一出处（order 定义、crm import），消除「两个模块各自写字面值」的隐式契约
- ⏳ mail 3 个 handler（imap.sync / smtp.send / esp.batch.send）常量已定义、handler 已实现，仅待 A3 挂载注册

---

## 扫描 #4 · 2026-12-11 16:25 · 基线 HEAD 仍为 `1a4ea76`

**变更规模**：无新提交；**工作区与 15:56 快照完全一致**（48 文件 / +3106 行 / 472 未跟踪）——修复高峰后进入 30 分钟静止窗口，本轮无新代码增量，聚焦**修复进度核对**。

**验证基线**：✅ **`pnpm check` 恢复全绿**——lint 清零（80 → 0）、server 单测 **77 套件 / 563 用例全部通过**（#3 的 9 套件编译失败与 14 个真实断言失败全部收敛）、e2e 与 web/storefront 维持全绿。

### 修复进度核对（对照累计遗留问题总览）

| 项 | 状态 | 依据 |
| --- | --- | --- |
| A3 mail/order/analytics 挂载 | ✅ 挂载完成 / ⏳ mail 3 handler 仍未注册（registry.register 仍 11 个） | `app.module.ts` 命中 4 处 |
| B1 order 列表数据范围 | 🟡 **部分修复** | `quote.service.getPage:93` 与 `sales-order.service.getPage:234` 已接入 `getScopeContext`（fail-closed + 站点维度 `allowedSiteIds` 过滤），**但 owner 维度（SELF→`ownerId = userId`、TEAM→`IN teamUserIds`）仍未注入**——sales_rep（仅本人）仍可列表翻看全站订单；从 B 档降为 C 档跟踪 |
| B3 转单锁汇 1:1 | ❌ 未修 | `sales-order.service.ts:158` 仍 `fxRate: toMoneyString(1, 6)`（有意占位，测试同步按 1:1 断言） |
| A4 定时调度（SLA/GSC） | ❌ 未修 | worker 目录仍无 scheduler / cron |
| A5~A8 storefront 契约 | ❌ 未修 | 修复对照表（H 节）仍待执行 |
| A9 五组前端路由孤儿 | ❌ 未修 | `router/index.ts` 0 命中 |
| mail 断言失败收敛 | ✅ | 14 → 0 |

### 新观察

1. **修复节奏画像**：三轮「合入即红 → 下轮修复」的模式在 #3→#4 完整走完——mail/order/analytics 从 WIP 到全绿用时约 1 小时；越权修复（B1）与模块挂载（A3）响应最快，storefront 契约与前端路由（A5~A9）连续四轮未动，推测其修复优先级最低或等待统一处理。
2. **taskType 契约**（I 节专项）维持有效：mail handler 注册后无需改动即对齐。
