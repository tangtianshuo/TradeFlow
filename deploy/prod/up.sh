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
  AI_SANDBOX_TOKEN=$(openssl rand -hex 24)
  AI_MCP_TOKEN=$(openssl rand -hex 24)
  sed \
    -e "s|^\(DB_PASSWORD=\).*|\1$DB_PASSWORD|" \
    -e "s|^\(JWT_SECRET=\).*|\1$JWT_SECRET|" \
    -e "s|^\(SIGNATURE_SECRET=\).*|\1$SIGNATURE_SECRET|" \
    -e "s|^\(S3_ACCESS_KEY_ID=\).*|\1$S3_ACCESS_KEY_ID|" \
    -e "s|^\(S3_SECRET_ACCESS_KEY=\).*|\1$S3_SECRET_ACCESS_KEY|" \
    -e "s|^\(CREDENTIALS_MASTER_KEY=\).*|\1$CREDENTIALS_MASTER_KEY|" \
    -e "s|^\(AI_SANDBOX_TOKEN=\).*|\1$AI_SANDBOX_TOKEN|" \
    -e "s|^\(AI_MCP_TOKEN=\).*|\1$AI_MCP_TOKEN|" \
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

# 国内构建机 alpine apk 源提速（沙箱镜像构建参数，compose 经 ${ALPINE_MIRROR:-} 插值；官方源可达可不传）
export ALPINE_MIRROR=https://mirrors.tuna.tsinghua.edu.cn/alpine

echo "== 构建镜像 $IMAGE =="
# BuildKit 构建（docker 29 无 buildx 插件时 legacy builder 会挂死；更低版本无内置 BuildKit 时移除本行）
export DOCKER_BUILDKIT=1
# 国内构建机走 npmmirror 注册源提速（Dockerfile 的 ARG NPM_REGISTRY 默认官方源）
docker build -t "$IMAGE" -t tradeflow:latest \
  --build-arg VITE_SIGN_SECRET="$SIGNATURE_SECRET" \
  --build-arg NPM_REGISTRY=https://registry.npmmirror.com .

# 沙箱镜像显式构建（含 dispatcher.js 更新随发布同步；compose up 对已存在镜像不会自动重建）
echo "== 构建沙箱镜像 =="
$COMPOSE build sandbox

# 3. 拉起编排（TRAFEFLOW_IMAGE 经 shell 环境注入插值，优先于 --env-file）
echo "== 拉起编排 =="
export TRAFEFLOW_IMAGE="$IMAGE"
$COMPOSE up -d

# 4. S3 桶就绪（幂等；宿主机 python3 + boto3 经 127.0.0.1:9000 访问——国内服务器拉不到
#    amazon/aws-cli 镜像，改用 python 生态；boto3 装在一次性 venv，不污染系统环境）
BUCKET=$(grep '^S3_BUCKET=' "$ENV_FILE" | cut -d= -f2-)
S3_KEY=$(grep '^S3_ACCESS_KEY_ID=' "$ENV_FILE" | cut -d= -f2-)
S3_SECRET=$(grep '^S3_SECRET_ACCESS_KEY=' "$ENV_FILE" | cut -d= -f2-)
echo "== S3 桶就绪（$BUCKET）=="
i=0
until curl -s -o /dev/null --max-time 3 http://127.0.0.1:9000/ || [ $i -ge 30 ]; do
  sleep 2
  i=$((i + 2))
done
PY_BIN=python3
if ! $PY_BIN -c "import boto3" 2>/dev/null; then
  echo "安装 boto3（一次性 venv + 阿里 PyPI 源）"
  $PY_BIN -m venv /tmp/tf-s3env 2>/dev/null || {
    command -v apt-get >/dev/null 2>&1 && sudo apt-get install -y python3-venv >/dev/null
    $PY_BIN -m venv /tmp/tf-s3env
  }
  /tmp/tf-s3env/bin/pip install -q -i https://mirrors.aliyun.com/pypi/simple boto3
  PY_BIN=/tmp/tf-s3env/bin/python3
fi
$PY_BIN - <<PYEOF
import boto3, botocore

s3 = boto3.client(
    "s3", endpoint_url="http://127.0.0.1:9000", region_name="us-east-1",
    aws_access_key_id="$S3_KEY", aws_secret_access_key="$S3_SECRET",
)
try:
    s3.head_bucket(Bucket="$BUCKET")
    print("桶已存在")
except botocore.exceptions.ClientError as e:
    code = e.response.get("Error", {}).get("Code", "")
    if code in ("404", "NoSuchBucket"):
        s3.create_bucket(Bucket="$BUCKET")
        print("桶已创建")
    else:
        raise
PYEOF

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
