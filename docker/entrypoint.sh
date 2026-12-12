#!/bin/sh
# TradeFlow 容器入口（单镜像三角色，经 TF_ROLE 区分）：
#   app（默认）  等数据库 → 执行迁移（ADR-005）→ 拉起 nginx → exec node dist/main.js（管理后台 + API）
#   worker       等数据库 → exec node dist/worker/main.js（PG Outbox Worker，迁移由 app 角色负责）
#   storefront   等数据库 → exec node storefront/.output/server/index.mjs（Nuxt SSR，迁移由 app 角色负责）
# node 接管 PID 1：docker stop 的 SIGTERM 直达应用进程，触发 enableShutdownHooks 优雅关停
set -e

TF_ROLE=${TF_ROLE:-app}

# 数据库探测：pg 客户端直连验证（DB_* 由 compose env_file 注入）
WAIT_TIMEOUT=${DB_WAIT_TIMEOUT:-120}
elapsed=0
until node -e "const { Client } = require('pg')
const c = new Client({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
})
c.connect().then(() => c.end()).then(() => process.exit(0)).catch(() => process.exit(1))"; do
  if [ "$elapsed" -ge "$WAIT_TIMEOUT" ]; then
    echo "数据库等待超时（${WAIT_TIMEOUT}s），容器退出" >&2
    exit 1
  fi
  echo "等待数据库就绪（已等 ${elapsed}s）..."
  sleep 2
  elapsed=$((elapsed + 2))
done

if [ "$TF_ROLE" = "worker" ]; then
  echo "启动 Outbox Worker..."
  exec node dist/worker/main.js
fi

if [ "$TF_ROLE" = "storefront" ]; then
  echo "启动 Storefront SSR（PORT=${PORT:-3100}）..."
  exec node /app/storefront/.output/server/index.mjs
fi

echo "执行数据库迁移..."
./node_modules/.bin/typeorm migration:run -d dist/data-source.js

echo "启动 nginx 与应用..."
nginx

# node 接管 PID 1：docker stop 的 SIGTERM 直达应用，触发优雅关停
exec node dist/main.js
