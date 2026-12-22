# TradeFlow 对接 NovaDataHub 实现设计

> 对应整体方案《数据开放平台整体方案设计.md》§3.1 集成边界的 API 通道落地；平台侧开放网关（B2）与检索 DSL 契约（C3）已由 NovaDataHub 仓库交付，本文只覆盖 TradeFlow 侧消费者 `datahub-client` 的实现。

## 1. 背景与范围

NovaDataHub 为独立部署的数据开放平台（本地开发 `:3101`），经 `/api/open/v1` 开放网关对外提供公共采购数据检索。TradeFlow 作为首个内部租户（appid `flow-internal`，全 scope 高配额）经 HTTPS Bearer token 消费数据。

本次落地**最小对接闭环**：

| 交付物 | 说明 |
| --- | --- |
| `server/src/modules/datahub-client/` | 薄客户端模块：token 自动换发与缓存、熔断降级、六个开放端点封装 |
| 冒烟脚本 `server/scripts/datahub-smoke.ts` | 对真实平台的连通性验证工具（部署后运维可复用） |
| 获客来源适配器 `datahub` 源 | **不在本次范围**——属 C4 批次后续，待数据审计结论确定转化口径后再挂 `prospect-sources` |
| AI worker 出站 MCP 客户端 | **不在本次范围**——属 C8 批次，走平台 `/api/open/mcp` 通道 |

平台数据进入 TradeFlow 后按外部数据处理：落证据 / 审核链，**不直写 CRM**（既有原则，见整体方案 §3.1）。

## 2. 凭据与配置

```mermaid
sequenceDiagram
    participant TF as TradeFlow datahub-client
    participant NH as NovaDataHub /api/open/v1
    TF->>NH: POST /auth/token { appId, appSecret }
    NH-->>TF: { token (2h JWT), expiresIn }
    Note over TF: 缓存 token，临过期 60s 内自动重换发
    TF->>NH: GET /procurement/processes?keyword=... (Bearer token)
    NH-->>TF: { code: 0, data: { list, pagination, meta } }
    Note over TF: 401 → 强制重换发一次重试<br/>429 → 专用错误（上层降级）<br/>连续失败达阈值 → 熔断冷却
```

- 平台侧种子应用 `flow-internal` 由 NovaDataHub 迁移 `DatahubOpenSeed` 创建（secret AES-GCM 加密落库，本地开发值为 `OPEN_FLOW_INTERNAL_SECRET`）
- TradeFlow 侧凭据经 `.env` 注入（`DATAHUB_APP_ID` / `DATAHUB_APP_SECRET`），与 hunter / tavily key 同模式；C4 完整闭环时迁移至**凭据保管库**注入，对 AI 员工不可见
- 未配置凭据时 `isConfigured()` 返回 false、调用抛配置错误——调用方据此隐藏入口（与 `AI_SANDBOX_TOKEN` 缺省隐藏同模式）

### 配置项（`configuration.ts` → `datahub` 段）

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DATAHUB_BASE_URL` | `http://localhost:3101` | 平台基础地址（生产为独立域名） |
| `DATAHUB_APP_ID` | 空 | 开放应用 appid |
| `DATAHUB_APP_SECRET` | 空 | 开放应用 secret |
| `DATAHUB_TIMEOUT_MS` | `10000` | 单请求超时 |
| `DATAHUB_BREAKER_THRESHOLD` | `5` | 连续失败熔断阈值 |
| `DATAHUB_BREAKER_COOLDOWN_MS` | `60000` | 熔断冷却时长 |

## 3. 客户端设计

### 3.1 端点映射

| 方法 | 平台端点 | scope | 分页契约 |
| --- | --- | --- | --- |
| `searchProcesses` | `GET /procurement/processes` | processes | keyset 游标（`pagination.cursor` null = 末页） |
| `getProcessDetail` | `GET /procurement/processes/:id` | processes | 单条（awards / contracts / items / parties 聚合，联系方式仅 `hasContact`） |
| `searchAwards` | `GET /procurement/awards` | processes | keyset 游标 |
| `searchCompanies` | `GET /companies` | companies | offset 分页（`{ list, total }`） |
| `getCompanyDetail` | `GET /companies/:id` | companies | 单条 + 最近参与流程 |
| `getDatasets` | `GET /datasets` | datasets | 数据集健康 |

类型自持（跨仓库不共享代码）：`datahub-client.types.ts` 镜像平台 `search.dto.ts` / `open.dto.ts` 的公开 VO 契约。

### 3.2 容错行为

| 场景 | 行为 |
| --- | --- |
| token 缺失或临过期（< 60s） | 自动换发并缓存 |
| 请求返回 401 | 强制重换发一次后重试（仅一次，防循环） |
| 请求返回 429 | 抛 `DatahubRateLimitedError`（携带平台返回的重置时间），不计入熔断——配额耗尽属正常业务态 |
| 网络错误 / 5xx | 瞬断重试一次；再失败计入连续失败计数 |
| 连续失败达阈值（默认 5） | 熔断：冷却期内直接抛 `DatahubUnavailableError`，不发网络请求；冷却后放行一次试探 |
| 业务 code ≠ 0 | 抛 `DatahubBusinessError` 携带平台分段错误码 |
| 请求超时 | `AbortController` 按 `DATAHUB_TIMEOUT_MS` 中止，计入失败 |

GET 请求天然不经平台签名校验（开放端点全 GET + 换发端点 `@SkipSignature`），client 无需签名逻辑。

## 4. 验证

1. **单元测试**：换发缓存复用、临过期重换发、401 重换发一次、429 专用错误、熔断开/合、业务错误码透传、参数拼接、未配置守卫
2. **真实冒烟**：`pnpm --filter server exec ts-node scripts/datahub-smoke.ts`——真实换发 + 三端点检索（对本地 `:3101`），部署后改 `DATAHUB_BASE_URL` 可复用
3. **回归**：`pnpm check` 全绿
