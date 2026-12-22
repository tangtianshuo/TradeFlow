/*
 * 作者: Harley-xk
 * 创建: 2026-09-10
 *
 * 描述: 环境配置工厂：统一从环境变量读取配置项，未设置时使用默认值，供 ConfigModule 加载
 */

import type { DataSourceOptions } from 'typeorm'

/** JWT 开发默认密钥：本地零配置可跑；生产沿用该值时 SystemModule 启动 fail-fast（见 system.module.ts） */
export const DEFAULT_JWT_SECRET = 'dev-jwt-secret-change-me'

export default () => ({
  // 运行环境：development / test / production（DB_SYNC 收紧等安全开关按此判断）
  env: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),
  swaggerEnabled: process.env.SWAGGER_ENABLED !== 'false',
  jwt: {
    // 签名密钥：默认开发值仅供本地；生产必须配置独立 JWT_SECRET（SystemModule 启动校验）
    secret: process.env.JWT_SECRET ?? DEFAULT_JWT_SECRET,
    // token 有效期（ADR-003 实施定稿：8 小时；无刷新 token，过期重新登录）
    expiresIn: process.env.JWT_EXPIRES ?? '8h',
  },
  user: {
    // 新建用户初始口令：不传口令创建时使用（批次五迁入参数表驱动）
    initPassword: process.env.USER_INIT_PASSWORD ?? 'admin123',
  },
  signature: {
    // 写方法签名校验开关：默认关闭（存量环境零影响），.env.example 模板值为 true 引导新项目启用
    enabled: process.env.SIGNATURE_ENABLED === 'true',
    // HMAC 密钥：enabled 且为空时 SignatureModule 启动 fail-fast（安全机制不得静默失效）
    secret: process.env.SIGNATURE_SECRET ?? '',
    // 签名有效时间窗（毫秒），默认 5 分钟；同时决定 nonce 防重放窗口（2 倍时间窗）
    expireMs: parseInt(process.env.SIGNATURE_EXPIRE_MS ?? String(5 * 60 * 1000), 10),
  },
  database: {
    // 数据库类型：默认 postgres（首选），经 DB_TYPE 按项目需要切换（仅承诺主流数据库，不做国产适配）
    type: (process.env.DB_TYPE ?? 'postgres') as DataSourceOptions['type'],
    host: process.env.DB_HOST ?? 'localhost',
    port: parseInt(process.env.DB_PORT ?? '5432', 10),
    username: process.env.DB_USERNAME ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    database: process.env.DB_DATABASE ?? 'tradeflow',
    synchronize: process.env.DB_SYNC === 'true',
  },
  prospect: {
    replyAi: process.env.PROSPECT_REPLY_AI_ENABLED === 'true',
    hunterKey: process.env.HUNTER_API_KEY ?? '',
    hunterLimit: Number(process.env.PROSPECT_HUNTER_DAILY_CREDITS ?? 5),
    tavilyKey: process.env.TAVILY_API_KEY ?? '',
    importyetiKey: process.env.IMPORTYETI_API_KEY ?? '',
    tavilyLimit: Number(process.env.PROSPECT_TAVILY_DAILY_CREDITS ?? 10),
    importyetiLimit: Number(process.env.PROSPECT_IMPORTYETI_DAILY_CREDITS ?? 10),
  },
  rateLimit: {
    // 滑动窗口默认阈值与窗口长度（毫秒），各接口可通过 @RateLimit 覆写
    limit: parseInt(process.env.RATE_LIMIT_MAX ?? '60', 10),
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS ?? '60000', 10),
  },
  crypto: {
    // 凭据加密主密钥（AES-256-GCM）：支持 64 位 Hex 或 32 字节 Base64；生产必须显式配置
    masterKey: process.env.CREDENTIALS_MASTER_KEY ?? '',
  },
  ai: {
    sandbox: {
      // 代码沙箱 sidecar 地址（docker compose 服务名）；本地不起容器时保持默认即可
      url: process.env.AI_SANDBOX_URL ?? 'http://sandbox:3081',
      // Bearer 令牌：与 sandbox 容器侧 AI_SANDBOX_TOKEN 一致；缺省 = 沙箱未启用（run_script 工具自动摘除）
      token: process.env.AI_SANDBOX_TOKEN ?? '',
      // 单次脚本执行超时（毫秒），sidecar 侧同样钳制
      timeoutMs: parseInt(process.env.AI_SANDBOX_TIMEOUT_MS ?? '30000', 10),
    },
    mcp: {
      // MCP 工具桥 Bearer 令牌（内网执行平面接入站内工具）；缺省 = MCP 端点整体禁用（404）
      token: process.env.AI_MCP_TOKEN ?? '',
    },
  },
  storage: {
    driver: (process.env.STORAGE_DRIVER ?? 'local') as 'local' | 's3',
    localRoot: process.env.STORAGE_LOCAL_ROOT ?? './storage',
    publicBaseUrl: process.env.STORAGE_PUBLIC_BASE_URL ?? '',
    s3: {
      endpoint: process.env.S3_ENDPOINT ?? '',
      region: process.env.S3_REGION ?? 'auto',
      bucket: process.env.S3_BUCKET ?? '',
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    },
  },
  worker: {
    pollIntervalMs: parseInt(process.env.WORKER_POLL_INTERVAL_MS ?? '2000', 10),
    leaseMs: parseInt(process.env.WORKER_LEASE_MS ?? '60000', 10),
    batchSize: parseInt(process.env.WORKER_BATCH_SIZE ?? '20', 10),
    maxAttempts: parseInt(process.env.WORKER_MAX_ATTEMPTS ?? '5', 10),
    // 恢复演练安全开关：置 true 后暂停所有对外投递任务（is_outbound=true），仅消费入站/内部任务
    pauseOutbound: process.env.WORKER_PAUSE_OUTBOUND === 'true',
  },
  mail: {
    // ESP 授权群发通用 REST 网关基础地址（如 https://esp-gw.example.com），未配置时群发投递拒绝执行
    espApiBaseUrl: process.env.MAIL_ESP_API_BASE_URL ?? '',
  },
  datahub: {
    // NovaDataHub 数据开放平台（独立部署）：基础地址 / 内部租户凭据与容错参数；
    // appId+secret 未配置时客户端 isConfigured() 为 false，调用方据此隐藏入口（见 docs/数据开放平台/TradeFlow对接实现设计.md）
    baseUrl: process.env.DATAHUB_BASE_URL ?? 'http://localhost:3101',
    appId: process.env.DATAHUB_APP_ID ?? '',
    appSecret: process.env.DATAHUB_APP_SECRET ?? '',
    timeoutMs: parseInt(process.env.DATAHUB_TIMEOUT_MS ?? '10000', 10),
    breakerThreshold: parseInt(process.env.DATAHUB_BREAKER_THRESHOLD ?? '5', 10),
    breakerCooldownMs: parseInt(process.env.DATAHUB_BREAKER_COOLDOWN_MS ?? '60000', 10),
  },
})
