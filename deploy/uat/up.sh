#!/bin/sh
# TradeFlow 本地 UAT 一键启动：生成运行配置 → 就绪 UAT 数据库与 S3 桶 → 拉起编排 → 冒烟输出
# 前置：infra 编排已启动（docker compose -f deploy/docker-compose.infra.yml up -d），
#       镜像已构建（docker build -t tradeflow:uat --build-arg VITE_SIGN_SECRET=dev-sign-secret .）
set -e
cd "$(dirname "$0")/../.."   # 仓库根

ENV_FILE=deploy/uat/server.env
COMPOSE="docker compose -f deploy/docker-compose.uat.yml"
PG_CONTAINER=tradeflow-postgres
S3_CONTAINER=tradeflow-s3
DB_NAME=tradeflow_uat
BUCKET=tradeflow-uat

# 1. 运行配置：不存在则从模板生成（实例文件不入库）
if [ ! -f "$ENV_FILE" ]; then
  echo "生成 $ENV_FILE（自模板）"
  cp deploy/uat/server.env.example "$ENV_FILE"
fi

# 2. infra 前置检查
docker inspect "$PG_CONTAINER" >/dev/null 2>&1 || { echo "缺少 $PG_CONTAINER：先执行 docker compose -f deploy/docker-compose.infra.yml up -d"; exit 1; }

# 3. UAT 数据库就绪（独立库，与开发数据隔离；幂等）
if ! docker exec "$PG_CONTAINER" psql -U tradeflow -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1; then
  echo "创建数据库 $DB_NAME"
  docker exec "$PG_CONTAINER" psql -U tradeflow -d postgres -c "CREATE DATABASE $DB_NAME"
fi

# 4. S3 桶就绪（幂等；经一次性 aws-cli 容器访问宿主机映射的 9000；RustFS 要求显式 region 匹配）
if ! docker run --rm --network host \
    -e AWS_ACCESS_KEY_ID=tradeflow -e AWS_SECRET_ACCESS_KEY=tradeflow-s3-2026 \
    amazon/aws-cli --region us-east-1 --endpoint-url http://localhost:9000 s3 ls 2>/dev/null | grep -q "$BUCKET"; then
  echo "创建 S3 桶 $BUCKET"
  docker run --rm --network host \
    -e AWS_ACCESS_KEY_ID=tradeflow -e AWS_SECRET_ACCESS_KEY=tradeflow-s3-2026 \
    amazon/aws-cli --region us-east-1 --endpoint-url http://localhost:9000 s3 mb "s3://$BUCKET"
fi

# 5. 拉起 UAT 编排（首次启动 app 内自动执行全量迁移）
$COMPOSE up -d

# 6. 等待 app 健康（迁移在容器启动期完成）
echo "等待 app 健康..."
i=0
until [ "$($COMPOSE ps app | grep -c healthy)" -ge 1 ] || [ $i -ge 60 ]; do
  sleep 2
  i=$((i + 2))
done
$COMPOSE ps

# 7. 冒烟输出
echo "--- /api/health ---"
curl -fsS http://localhost:8080/api/health || echo "（后端未就绪，查看日志：docker logs tradeflow-uat-app）"
echo ""
echo "--- 管理后台（http://localhost:8080）---"
curl -fsS -o /dev/null -w "HTTP %{http_code}\n" http://localhost:8080/ || true
echo "--- Storefront SSR（http://localhost:3100，按 Host 解析站点）---"
curl -fsS -o /dev/null -w "HTTP %{http_code}\n" http://localhost:3100/ || true
echo ""
echo "UAT 入口：管理后台 http://localhost:8080（种子账号 admin / USER_INIT_PASSWORD，默认 admin123）"
echo "         Storefront  http://localhost:3100（curl -H 'Host: <站点域名>' http://localhost:3100/）"
echo "         Mailpit     http://localhost:8025（infra 编排的本地邮件收件箱）"
