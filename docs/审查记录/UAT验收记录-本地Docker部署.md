# UAT 验收记录 —— 本地 Docker 部署

**2026-12-12 · 本地全栈 UAT · 部署与业务链验收**

对一期开发成果（Stage 0-4）执行本地 Docker 全栈部署，并对部署实例（非开发服务）运行业务链冒烟与浏览器端到端验收。部署形态与操作步骤见 [Docker打包与部署指南 §8/§9](../指南/Docker打包与部署指南.md)。

## 1. 部署拓扑

| 容器 | 角色 | 入口 |
| --- | --- | --- |
| `tradeflow-uat-app` | 镜像内 nginx（web 静态 + `/api` 反代）+ NestJS，启动期执行全量迁移 | http://localhost:8080 |
| `tradeflow-uat-worker` | PG Outbox Worker（`TF_ROLE=worker`） | 无对外端口 |
| `tradeflow-uat-storefront` | Nuxt SSR（`TF_ROLE=storefront`），按 Host 解析站点 | http://localhost:3100 |
| `tradeflow-postgres` / `tradeflow-s3` / `tradeflow-mailpit` | infra 编排共享设施；UAT 使用独立库 `tradeflow_uat` 与独立桶 | 5432 / 9000 / 8025 |

镜像：`tradeflow:uat`（单镜像三角色，`docker build --build-arg VITE_SIGN_SECRET=dev-sign-secret .`，约 520MB）。

## 2. 部署期验证

| 验证项 | 结果 |
| --- | --- |
| 干净库安装：`tradeflow_uat` 全量 14 个迁移执行 | ✅ 容器启动日志逐条 executed successfully |
| 健康检查：`/api/health` 与容器 healthy 状态 | ✅ `{"code":0,"data":{"status":"ok"}}` |
| 管理后台静态资源（SPA 回退） | ✅ HTTP 200 |
| Storefront SSR 进程启动（nitro listening :3100） | ✅ |
| Worker 轮询启动与优雅停机 | ✅（启动期缺陷见 §3，已修复） |
| S3 兼容存储（RustFS 建桶、UAT 配置注入） | ✅ |

## 3. UAT 发现的缺陷与修复

### 3.1 Outbox 任务认领产出幽灵任务（`server/src/worker/outbox.service.ts`）

- **现象**：Worker 每轮轮询告警「未注册任务处理器：undefined」×2，伴随 2 次 `worker_outbox_tasks` 全表查询；任务表为空时循环不息。
- **根因**：TypeORM 的 `dataSource.query` 对 **UPDATE** 语句返回 `[rows, affected]` 复合结构而非纯行数组；`claimBatch` 将复合结构逐元素映射为实体，产出全字段为空的「幽灵任务」。真任务被认领时同样附带一个幽灵（`[[row], 1]`）。
- **修复**：识别复合结构并取首段行集；新增 2 个守护单测（`[[], 0]` 不得产出任务、`[[row], 1]` 仅返回真实行）。
- **影响面**：开发库同代码存在同样噪音与无效查询（被真任务处理掩盖），UAT 空库环境显性暴露。

### 3.2 关键词搜索列名引用错误致 500（pim / cms 共 4 处）

- **现象**：`GET /api/pim/products?keyword=...` 返回 500，`column product.namei18n does not exist`。
- **根因**：QueryBuilder 手写条件中 `product.nameI18n::text` 的 `::text` 类型转换干扰了 TypeORM 的属性名→列名替换，生成不存在的列 `namei18n`（实际列 `name_i18n`）。同模式存在于 `pim/product`、`pim/site-product`（含 `sp.siteSlug`）、`pim/sku`、`cms/template/collection` 共 4 处。
- **修复**：统一改为显式物理列名（`"product"."name_i18n"::text` 等）；相关单测与 lint 通过。
- **影响面**：管理后台商品列表的关键字搜索在开发环境同样会 500（此前浏览器 e2e 该用例为前端 mock，未触达真后端）——UAT 真链路验收直接抓出。

### 3.3 Storefront 首页响应契约脱节致恒 404（`storefront`）

- **现象**：已发布站点 SSR 首页恒 404（`/products` 等页面正常），错误态 `Page Not Found`。
- **根因**：`/api/public/storefront/pages` 后端返回**平铺**页面数据（`slug/blocks/seoI18n/...`），而前端 `StorefrontPageResponse` 类型与 `StorefrontPageView` 组件按**嵌套 `page` 字段**假设编写——`pageData.page` 恒为 undefined，组件判定「页面不存在」抛 404。开发模式从未对真实已发布站点渲染过首页，契约脱节未暴露。
- **修复**：前端类型与组件对齐后端平铺契约（后端 VO 为事实源）；storefront 单测 13/13 通过。

## 4. 业务链冒烟结果（deploy/uat/smoke.py，17 项）

对部署实例走完整业务链：登录鉴权 → 权限点装配（105 项）→ 建站绑域 → 首页页面与区块（HERO / PRODUCT_GRID / INQUIRY_FORM）→ 商品 + SKU 创建 → 站点产品上架 → 发布联检（8 项逐项可见，无阻塞项）→ 发布快照冻结 → 站点启用（草稿 → 启用，启用前置校验发布版本快照存在）→ Storefront Host 解析与 SSR 渲染 → 公开询盘受理与幂等重放 → Outbox 任务生产与 Worker 消费 → 经营看板运维总览。

最终结果：**17/17 通过**（缺陷修复后）。

## 5. 浏览器端到端验收（对部署实例）

`E2E_BASE_URL=http://localhost:8080 pnpm test:e2e:web`——e2e 外部基址模式（不拉起开发服务，用例内 `/api` 相对路径经部署实例反代访问后端）。

最终结果：**35/35 通过**。

## 6. 遗留事项

- Storefront 公开页面的浏览器侧 API 经 `NUXT_PUBLIC_API_BASE` 指向管理后台源（UAT 本地无同源反代）；生产部署按域名形态在同源 nginx 反代 `/api`。
- 真实邮箱收发（Mailpit 收件箱 :8025 已就绪）与企微推送属计划 PL-04 真实环境接入验证范围，本地 UAT 以基础设施连通为准。
