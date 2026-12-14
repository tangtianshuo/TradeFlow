# Docker 打包与部署指南

n-1 提供两种可选部署方案：[发布包直部署](发布包打包与部署指南.md)与 **Docker 镜像部署**（本指南），两者平级、按目标环境选型（选型对比见[发布包打包与部署指南 §1](发布包打包与部署指南.md#1-方案选型)）。本指南是 docker 打包编译工具链与服务器部署的唯一设计依据：镜像结构、构建流程、流水线接入、服务器初始化与日常发布 / 回滚操作均以本文为准。

> TradeFlow 相对 n-1 底座的扩展（三角色单镜像与本地 UAT 编排）见 §8、§9；底座原有一体化部署形态见 §1-§7（约定继续有效）。

## 1. 部署形态与网络拓扑

```mermaid
flowchart TB
    Browser["浏览器"] -->|"HTTPS / HTTP"| Nginx["Ubuntu 服务器 · 全局 nginx（已有）<br/>deploy/nginx-gateway.conf.example"]
    Nginx -->|"proxy_pass http://127.0.0.1:8080"| Container["Docker 容器 n1<br/>（前后端单镜像，镜像内 nginx :80）"]
    Container -->|"静态资源 /usr/share/nginx/html<br/>（SPA，try_files 回退）"| Static["前端产物（镜像内）"]
    Container -->|"/api、/api-docs 反代"| Nest["容器内 NestJS<br/>node dist/main.js :3000"]
    Nest --> DB[("外置 PostgreSQL（DB_* 配置指向）")]
```

要点：

- **两级 nginx**：服务器全局 nginx 只认一个 upstream（`127.0.0.1:8080`），不感知容器内部结构；镜像内 nginx 负责静态资源与 API 分流（对比发布包直部署方案多一层镜像内 nginx）。镜像自包含，可整体迁移。
- **入口脚本**：容器启动时 `entrypoint.sh` 依次执行——用 `pg` 探测数据库连通性（每 2 秒重试，超时上限 `DB_WAIT_TIMEOUT`，默认 120s）→ 执行迁移（ADR-005）→ 拉起 nginx → `exec node dist/main.js` 作为 PID 1（`docker stop` 的 SIGTERM 直达应用进程，触发 `enableShutdownHooks` 优雅关停）。迁移失败时容器启动即退出，由 `restart: unless-stopped` 自动重试，故障显性化。
- **端口仅本机监听**：compose 将容器 80 映射到 `127.0.0.1:8080`，外部无法绕过全局 nginx 直连容器。
- **数据库外置**：容器经 `DB_*` 环境变量连接外部 PostgreSQL；数据库与服务器同机时 `DB_HOST` 填 `host.docker.internal`（compose 已配置 host-gateway 映射）。
- **配置外置**：`deploy/server.env` 放服务器工作目录，经 compose `env_file` 注入容器——容器启动时读取宿主机文件，镜像内不含任何环境差异配置。
- **健康检查**：后端 `/api/health` 为 `@Public` 健康检查接口（`app.controller.ts`），compose 以 `wget http://127.0.0.1/api/health` 探活（经镜像内 nginx 转发到应用）。

## 2. 工具链文件清单

| 文件 | 职责 |
| --- | --- |
| `Dockerfile`（根） | 多阶段构建：依赖安装 → 前后端 + Storefront 编译 → 生产依赖提取 → 运行时镜像组装 |
| `.dockerignore`（根） | 排除 `.git`、`node_modules`、`dist`、`server/.env` 等，瘦身构建上下文并防止配置泄入镜像 |
| `docker/nginx.conf` | 镜像内 nginx 站点配置：静态资源缓存、SPA 回退、`/api` 反代 |
| `docker/entrypoint.sh` | 容器入口（角色化，`TF_ROLE` 区分）：等数据库 → （app）跑迁移 → 起 nginx → exec node（PID 1，SIGTERM 优雅关停） |
| `deploy/docker-compose.yml` | 服务器运行编排：端口映射、env_file、健康检查、重启策略（放 `/opt/n1/`） |
| `deploy/server.env.example` | 外置运行配置模板（复制为 `server.env` 后修改，放 `/opt/n1/`） |
| `deploy/nginx-gateway.conf.example` | 服务器全局 nginx 站点配置示例（纯转发到容器 8080） |
| `deploy/deploy.sh` | 部署阶段执行脚本：`docker load` + `docker compose up -d` + 清理悬空层 |
| `deploy/prod/docker-compose.yml` | 生产单机编排：PostgreSQL + RustFS S3 + 三角色（见 §10） |
| `deploy/prod/server.env.example` | 生产运行配置模板（实例 `server.env` 不入库） |
| `deploy/prod/up.sh` | 生产单机一键部署：生成配置（随机密钥）→ 构建镜像 → 拉起 → 建桶 → 冒烟 |
| `deploy/docker-compose.uat.yml` | 本地 UAT 编排：单镜像三角色（app / worker / storefront），见 §9 |
| `deploy/uat/server.env.example` | 本地 UAT 运行配置模板（实例 `server.env` 不入库） |
| `deploy/uat/up.sh` | 本地 UAT 一键启动：生成配置 → 就绪库与桶 → 拉起编排 → 冒烟输出 |

## 3. 镜像设计

### 3.1 多阶段构建（Dockerfile）

```mermaid
flowchart LR
    A["阶段 build<br/>全量安装依赖 → 构建前端<br/>（注入 VITE_SIGN_SECRET）<br/>→ 构建后端（nest build → dist）"] --> B["阶段 prod-deps<br/>仅安装 server 生产依赖<br/>（--prod，不含 devDependencies）"] --> C["运行时镜像<br/>node:22-alpine + nginx<br/>workspace 依赖布局 + 前后端 dist<br/>+ nginx 配置与入口脚本"]
```

- 基础镜像 `node:22-alpine`、pnpm 锁 `11.6.0`，与开发环境（node 22 + pnpm 11）对齐——pnpm 11 的 lockfile 须同代 pnpm 消费。
- pnpm workspace 的 `server/node_modules` 以符号链接指向根 `node_modules/.pnpm`，运行时镜像按 workspace 布局整体拷贝（`COPY --from=prod-deps /app /app`），工作目录 `/app/server`。
- 前端签名密钥经构建参数注入：`VITE_SIGN_SECRET` 未传时回退到与 `web/.env.production` 相同的占位值（Vite 规则：进程环境变量优先于 `.env` 文件）。
- apk 源换为阿里云镜像（`dl-cdn.alpinelinux.org` 国内网络可达性差）。

## 4. 服务器初始化（一次性）

以下命令在 Ubuntu 服务器上以 root / sudo 执行，文件内容取自仓库 `deploy/` 目录：

```bash
# 1. 安装 Docker（已装可跳过；官方源自带 docker compose 插件）
curl -fsSL https://get.docker.com | sh

# 2. 创建部署目录，放入编排与配置文件
mkdir -p /opt/n1
#   - deploy/docker-compose.yml      → /opt/n1/docker-compose.yml
#   - deploy/server.env.example      → /opt/n1/server.env（务必修改占位值）
vim /opt/n1/server.env

# 3. 全局 nginx 站点配置（按实际域名 / 证书补全后软链或拷入 conf.d）
#   deploy/nginx-gateway.conf.example → /etc/nginx/conf.d/n1.conf
nginx -t && nginx -s reload

# 4. 首次拉起（镜像由部署脚本加载后自动完成；也可先手动拉起验证链路）
docker compose -f /opt/n1/docker-compose.yml up -d
```

`server.env` 必改项见[发布包打包与部署指南 §8 配置参考](发布包打包与部署指南.md#8-配置参考serverenv)（两方案共用同一份配置，仅注入方式不同）；占位密钥未改时应用会启动失败（fail-fast 校验），属预期防护。

## 5. CI/CD 流水线接入

工具链不绑定具体平台（主流 CI/CD 均可接入），流水线按通用三段形态组织：

```mermaid
flowchart LR
    Repo["代码仓库<br/>push 触发"] --> Build["构建阶段<br/>需 docker CLI 与 daemon"]
    Build -->|"docker build + docker save"| Artifact["产物归档<br/>n1-image.tar.gz + deploy/ 目录"]
    Artifact -->|"CI 产物库 / scp / rsync"| Deploy["目标服务器<br/>产物目录执行部署脚本"]
    Deploy -->|"sh deploy/deploy.sh"| Done["load 镜像 → compose up -d → 清理悬空层"]
```

接入要点：

1. **触发**：代码 push 到 `main` 分支（或各平台等价机制）。
2. **加密变量**：`VITE_SIGN_SECRET`——值为前端签名密钥，**必须与 `server.env` 中 `SIGNATURE_SECRET` 完全一致**，不一致表现为登录后所有写请求被签名校验拒绝。
3. **构建**：构建环境需具备 docker CLI 与 daemon（托管构建环境无 daemon 时，改用自托管构建机或 kaniko 类无 daemon 构建工具），命令：

```bash
set -e

# 构建镜像：latest 供 compose 引用，编号 tag 供服务器侧回滚定位
docker build -t n1:latest -t "n1:${BUILD_NUMBER:-local}" \
  --build-arg VITE_SIGN_SECRET="$VITE_SIGN_SECRET" .

# 导出压缩 tar 作为构建产物（同时保留两个 tag）
docker save n1:latest "n1:${BUILD_NUMBER:-local}" | gzip > n1-image.tar.gz
```

4. **产物**：归档 `n1-image.tar.gz` 与 `deploy/` 目录（后者供首次初始化与部署脚本使用）。
5. **部署**：将产物送达服务器任意临时目录，以具备 docker 权限的账号执行 `sh deploy/deploy.sh`——校验 `/opt/n1/server.env` 与 `docker-compose.yml` 就位 → `docker load -i n1-image.tar.gz` → `docker compose up -d` → 清理悬空层（保留带 tag 的历史镜像供回滚）→ 输出容器状态。

## 6. 日常发布与回滚

- **发布**：push 到 `main` 即全链路自动执行；进度与日志在 CI 平台查看。
- **验证**：部署后访问全局 nginx 域名的 `/api/health` 应返回健康信息；服务器上 `docker ps` 应见 `n1` 容器 `(healthy)`。
- **回滚（快速）**：服务器上历史镜像以流水线编号为 tag 保留，执行：
  ```bash
  docker tag n1:<历史编号> n1:latest
  docker compose -f /opt/n1/docker-compose.yml up -d
  ```
- **回滚（重建）**：重发历史构建产物重新执行部署阶段（CI 产物库保留历史版本时），或 revert 提交后重新触发流水线，适合历史镜像已被清理的场景。

## 7. 常见问题

| 现象 | 排查 |
| --- | --- |
| 容器反复重启，日志含数据库等待超时 | `server.env` 的 `DB_*` 配置有误或数据库未放行容器访问；同机数据库确认 PostgreSQL 监听地址包含 docker 网桥（`listen_addresses` 与 `pg_hba.conf`） |
| 登录成功但所有写请求失败 | 前端 `VITE_SIGN_SECRET`（构建期注入）与后端 `SIGNATURE_SECRET`（运行期注入）不一致，两边对齐后重新构建 / 重启 |
| 页面白屏 / 静态资源 404 | 全局 nginx 与镜像内 nginx 均约定部署在域名根路径（`/`），子路径部署需调整 Vite `base` 与两份 nginx 配置 |
| 上传文件 413 | 两级 nginx 均已设 `client_max_body_size 20m`，超限自行上调（`deploy/nginx-gateway.conf.example` 与 `docker/nginx.conf` 同步改） |
| 发版后页面未更新 | 浏览器缓存了旧 `index.html`；镜像内 nginx 已对该文件设 `no-cache`，强制刷新一次即可 |

## 8. TradeFlow 扩展：单镜像三角色

TradeFlow 在 n-1 单镜像（管理后台 + API）基础上扩展为**单镜像三角色**：镜像内同时包含三类运行产物，启动时经环境变量 `TF_ROLE` 选择进程角色，编排上按角色各起一个容器。

| 角色（`TF_ROLE`） | 进程 | 职责 | 镜像内产物 |
| --- | --- | --- | --- |
| `app`（默认） | nginx + `node dist/main.js` | 管理后台静态资源 + API + 启动期执行迁移 | `web/dist`、`server/dist` |
| `worker` | `node dist/worker/main.js` | PG Outbox Worker（任务轮询与投递，迁移由 app 角色负责，编排上依赖 app 健康后启动） | `server/dist/worker` |
| `storefront` | `node storefront/.output/server/index.mjs` | 多独立站 SSR 渲染（Nuxt nitro 自包含输出，容器内监听 `PORT`） | `storefront/.output` |

- 三角色共享同一份等库探测逻辑；迁移**只在 app 角色执行**（并发迁移无锁竞争），worker / storefront 由编排的 `depends_on: service_healthy` 保证在 app 迁移完成后启动。
- 构建扩展（相对 n-1 原镜像）：`pnpm install` 增加 `--filter storefront`；新增 `pnpm --filter storefront run build`（Nuxt nitro 输出自包含，无需随 workspace 依赖进运行时）；`prod-deps` 阶段补拷 `storefront/package.json`（workspace 清单须与 lockfile importers 一致，`--ignore-scripts` 跳过容器内无 git 的 lefthook prepare）。
- storefont 浏览器侧 API 基址经 `NUXT_PUBLIC_API_BASE` 注入：生产同域名反代时填 `/api`，跨源直连时填后端绝对地址（后端 CORS 已全局启用）；SSR 服务端直连经 `NUXT_API_INTERNAL_BASE` 注入（compose 网络内以服务名访问，如 `http://app:3000/api`）。

## 9. 本地 UAT 部署与验收

本地 Docker 全栈 UAT：复用 infra 编排的基础设施（PostgreSQL / RustFS S3 / Mailpit），应用侧起 app / worker / storefront 三容器，数据库使用独立 UAT 库（`tradeflow_uat`，与开发数据隔离，可整体销毁重建）。

```bash
# 0. 前置：基础设施（已启动可跳过）
docker compose -f deploy/docker-compose.infra.yml up -d

# 1. 构建镜像（VITE_SIGN_SECRET 必须与 deploy/uat/server.env 的 SIGNATURE_SECRET 一致）
docker build -t tradeflow:uat --build-arg VITE_SIGN_SECRET=dev-sign-secret .

# 2. 一键启动（生成配置 → 建库建桶 → compose up → 等待健康 → 冒烟输出）
sh deploy/uat/up.sh
```

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| 管理后台 + API | `http://localhost:8080` | 种子账号 `admin` / `USER_INIT_PASSWORD`（模板默认 `admin123`） |
| Storefront SSR | `http://localhost:3100` | 按请求 Host 解析站点：`curl -H 'Host: <站点域名>' http://localhost:3100/` |
| Mailpit 收件箱 | `http://localhost:8025` | infra 编排的本地邮件测试（SMTP :1025 / IMAP :1025） |

**对 UAT 部署跑浏览器验收**（e2e 支持外部基址模式，不拉起开发服务，用例内 `/api` 相对路径自动拼接该基址）：

```bash
E2E_BASE_URL=http://localhost:8080 pnpm test:e2e:web
```

销毁重建（数据库隔离设计下可随时干净重来）：`docker compose -f deploy/docker-compose.uat.yml down -v && docker exec tradeflow-postgres psql -U tradeflow -d postgres -c "DROP DATABASE tradeflow_uat"`（S3 桶同理删除）。

## 10. 生产单机部署（prod 编排）

云服务器单机生产形态（如上海服务器）：基础设施与应用同编排，PostgreSQL + RustFS S3 + 三角色共 5 服务，数据落命名卷持久化（`tradeflow_pg_data` / `tradeflow_s3_data`）。与 §4 底座形态的差异：

1. **无需外部数据库**：PostgreSQL 编排内自起，`DB_HOST` 填服务名 `postgres`（compose 网络互访），不映射宿主端口——仅编排内可达，运维经 `docker exec tradeflow-postgres psql ...` 进入。
2. **各服务设内存上限**（`mem_limit`）：postgres 512m / s3 256m / app 768m / worker 512m / storefront 512m，小规格服务器与既有业务共存时防单服务拖垮整机。
3. **端口直出**：app `8080`、storefront `3100` 绑 `0.0.0.0`（无全局网关时按 `IP:端口` 访问；安全组需放行两端口）。后续上域名时收紧回 `127.0.0.1` 并前置网关（Caddy / nginx）做同源反代，storefront 的 `NUXT_PUBLIC_API_BASE` 相应改为 `/api`。
4. **密钥自动化**：`deploy/prod/up.sh` 首次运行时自模板生成 `server.env`，逐键注入 `openssl rand -hex` 随机密钥（`chmod 600`）；`VITE_SIGN_SECRET` 构建期从该文件读取注入，保证与 `SIGNATURE_SECRET` 同源一致。
5. **国内网络适配**：镜像按 commit 短 SHA 打 tag（`tradeflow:shanghai-<短SHA>`）；S3 桶创建经宿主机 `python3 + boto3`（一次性 venv + 阿里 PyPI 源，RustFS 映射 `127.0.0.1:9000` 供其访问）——国内拉不到 `amazon/aws-cli` 镜像时的等价路径；源码送达推荐 `git bundle` 离线传输（国内服务器直连 GitHub clone 常不通）：
   ```bash
   # 本机：打包 → 传输 → 服务器解开为带 git 元数据的仓库目录（后续镜像 tag 可取 commit）
   git bundle create /tmp/tradeflow.bundle main
   scp /tmp/tradeflow.bundle server:/tmp/
   # 服务器：
   git clone /tmp/tradeflow.bundle -b main /opt/tradeflow
   ```

```bash
# 服务器上（git clone 仓库后整目录执行；日常发布重跑即可，镜像按 HEAD 重打 tag）
sh deploy/prod/up.sh
```

- 镜像 tag：`tradeflow:shanghai-<commit 短 SHA>`（回滚：改 `docker-compose.yml` 引用历史 tag 或 `docker tag` 后 `$COMPOSE up -d`）。
- 冒烟：`/api/health` 返回健康信息；管理后台 `HTTP 200`；storefront 全新库无站点时返回 4xx（站点不存在语义）属预期。
- 迁移在 app 容器启动期自动执行（失败即退出、由 `restart: unless-stopped` 重试，故障显性化）。
