#!/bin/sh
# TradeFlow 生产单机一键部署：首次生成运行配置（随机密钥）→ 构建镜像 → 拉起编排 → 建桶 → 冒烟
# 运行于目标服务器仓库目录（git clone 后整目录，含 deploy/prod/）；
# 日常发布：重跑本脚本即可（server.env 已存在则沿用，镜像按当前 HEAD 重打 tag 滚动重建）
# 前置：docker + compose 插件（见 docs/指南/Docker打包与部署指南.md §4）
set -e
cd "$(dirname "$0")/../.."   # 仓库根

PROD_DIR=deploy/prod
ENV_FILE=$PROD_DIR/server.env
COMPOSE="docker compose -f $PROD_DIR/docker-compose.yml --env-file $ENV_FILE"

# 1. 运行配置：不存在则从模板生成并注入随机密钥（每键独立随机；幂等：已存在则沿用）
if [ ! -f "$ENV_FILE" ]; then
  echo "生成 $ENV_FILE（自模板 + 随机密钥）"
  DB_PASSWORD=$(openssl rand -hex 24)
  JWT_SECRET=$(openssl rand -hex 24)
  SIGNATURE_SECRET=$(openssl rand -hex 24)
  S3_ACCESS_KEY_ID=$(openssl rand -hex 24)
  S3_SECRET_ACCESS_KEY=$(openssl rand -hex 24)
  CREDENTIALS_MASTER_KEY=$(openssl rand -hex 32)
  sed \
    -e "s|^\(DB_PASSWORD=\).*|\1$DB_PASSWORD|" \
    -e "s|^\(JWT_SECRET=\).*|\1$JWT_SECRET|" \
    -e "s|^\(SIGNATURE_SECRET=\).*|\1$SIGNATURE_SECRET|" \
    -e "s|^\(S3_ACCESS_KEY_ID=\).*|\1$S3_ACCESS_KEY_ID|" \
    -e "s|^\(S3_SECRET_ACCESS_KEY=\).*|\1$S3_SECRET_ACCESS_KEY|" \
    -e "s|^\(CREDENTIALS_MASTER_KEY=\).*|\1$CREDENTIALS_MASTER_KEY|" \
    "$PROD_DIR/server.env.example" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  echo "（已生成随机密钥并限制权限 600；admin 初始口令见 server.env 的 USER_INIT_PASSWORD）"
fi

# 2. 镜像构建：tag 按当前 commit（服务器侧回滚定位），VITE_SIGN_SECRET 与 SIGNATURE_SECRET 同源注入
if command -v git >/dev/null 2>&1 && git rev-parse --short HEAD >/dev/null 2>&1; then
  SHORT_SHA=$(git rev-parse --short HEAD)
else
  SHORT_SHA=local
fi
IMAGE=tradeflow:shanghai-$SHORT_SHA
SIGNATURE_SECRET=$(grep '^SIGNATURE_SECRET=' "$ENV_FILE" | cut -d= -f2-)

echo "== 构建镜像 $IMAGE =="
docker build -t "$IMAGE" -t tradeflow:latest \
  --build-arg VITE_SIGN_SECRET="$SIGNATURE_SECRET" .

# 3. 拉起编排（TRAFEFLOW_IMAGE 经 shell 环境注入插值，优先于 --env-file）
echo "== 拉起编排 =="
export TRAFEFLOW_IMAGE="$IMAGE"
$COMPOSE up -d

# 4. S3 桶就绪（幂等；aws-cli 一次性容器走 compose 网络，等 s3 就绪后再建桶）
BUCKET=$(grep '^S3_BUCKET=' "$ENV_FILE" | cut -d= -f2-)
S3_KEY=$(grep '^S3_ACCESS_KEY_ID=' "$ENV_FILE" | cut -d= -f2-)
S3_SECRET=$(grep '^S3_SECRET_ACCESS_KEY=' "$ENV_FILE" | cut -d= -f2-)
AWSCLI="docker run --rm --network tradeflow_default -e AWS_ACCESS_KEY_ID=$S3_KEY -e AWS_SECRET_ACCESS_KEY=$S3_SECRET amazon/aws-cli --region us-east-1 --endpoint-url http://s3:9000"
echo "== S3 桶就绪（$BUCKET）=="
i=0
until $AWSCLI s3 ls >/dev/null 2>&1 || [ $i -ge 30 ]; do
  sleep 2
  i=$((i + 2))
done
if ! $AWSCLI s3 ls 2>/dev/null | grep -q "$BUCKET"; then
  $AWSCLI s3 mb "s3://$BUCKET"
fi

# 5. 等待 app 健康（启动期自动完成迁移）
echo "== 等待 app 健康 =="
i=0
until [ "$($COMPOSE ps app | grep -c healthy)" -ge 1 ] || [ $i -ge 90 ]; do
  sleep 2
  i=$((i + 2))
done
$COMPOSE ps

# 6. 冒烟输出
echo "--- /api/health ---"
curl -fsS http://localhost:8080/api/health || echo "（后端未就绪：docker logs tradeflow-app）"
echo ""
echo "--- 管理后台 ---"
curl -fsS -o /dev/null -w "HTTP %{http_code}\n" http://localhost:8080/ || true
echo "--- Storefront SSR（按 Host 解析站点，全新库暂无站点时返回 4xx 属预期）---"
curl -s -o /dev/null -w "HTTP %{http_code}\n" http://localhost:3100/ || true
echo ""
echo "入口：管理后台 http://<服务器IP>:8080（admin / server.env 的 USER_INIT_PASSWORD）"
echo "      Storefront  http://<服务器IP>:3100"
