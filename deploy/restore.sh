#!/bin/sh
# 作者: Void
# 创建: 2026-12-11
# 描述: TradeFlow 安全恢复脚本（v2.0 §6.2 规范）：恢复数据库与文件卷后默认暂停对外投递通道，防止重复发信/提醒

set -e

if [ $# -lt 1 ]; then
  echo "用法: $0 <备份目录路径> [--confirm-restore]" >&2
  exit 1
fi

BACKUP_DIR=$1
CONFIRM_FLAG=${2:-""}
STORAGE_ROOT=${STORAGE_LOCAL_ROOT:-/opt/tradeflow/storage}
ENV_FILE=${SERVER_ENV_FILE:-/opt/tradeflow/server.env}

if [ "$CONFIRM_FLAG" != "--confirm-restore" ]; then
  echo "安全拦截：恢复将覆盖目标库与文件卷，请显式传入 --confirm-restore 确认执行" >&2
  exit 1
fi

if [ ! -d "$BACKUP_DIR" ]; then
  echo "错误：备份目录不存在 ${BACKUP_DIR}" >&2
  exit 1
fi

if [ -f "$ENV_FILE" ]; then
  set -a && . "$ENV_FILE" && set +a
fi

DB_HOST=${DB_HOST:-127.0.0.1}
DB_PORT=${DB_PORT:-5432}
DB_USERNAME=${DB_USERNAME:-tradeflow}
DB_DATABASE=${DB_DATABASE:-tradeflow}
DUMP_FILE="${BACKUP_DIR}/postgres_${DB_DATABASE}.dump"

if [ ! -f "$DUMP_FILE" ]; then
  echo "错误：缺少数据库备份文件 ${DUMP_FILE}" >&2
  exit 1
fi

echo "== [1/4] 强制暂停 Worker 对外投递开关 (WORKER_PAUSE_OUTBOUND=true) =="
# fail-closed：无法确认暂停已生效时明确停止，绝不在投递状态未知的情况下继续恢复
if [ ! -f "$ENV_FILE" ]; then
  echo "错误：环境文件 ${ENV_FILE} 不存在，无法写入暂停开关。" >&2
  echo "请先手动停止全部 Worker 进程（或补齐环境文件后重试），确认对外投递已暂停后再执行恢复。" >&2
  exit 1
fi
if grep -q '^WORKER_PAUSE_OUTBOUND=' "$ENV_FILE"; then
  sed -i.bak 's/^WORKER_PAUSE_OUTBOUND=.*/WORKER_PAUSE_OUTBOUND=true/' "$ENV_FILE"
else
  echo "WORKER_PAUSE_OUTBOUND=true" >> "$ENV_FILE"
fi
echo "已写入暂停开关。请确认 Worker 已重启并处于暂停状态（日志应出现「对外投递通道已暂停」）后再继续。" 

echo "== [2/4] 校验备份 SHA256 =="
if [ -f "${BACKUP_DIR}/SHA256SUMS" ]; then
  (cd "$BACKUP_DIR" && (sha256sum -c SHA256SUMS 2>/dev/null || shasum -a 256 -c SHA256SUMS))
fi

echo "== [3/4] 恢复 PostgreSQL 数据库 (${DB_DATABASE}) =="
PGPASSWORD="${DB_PASSWORD}" pg_restore \
  -h "$DB_HOST" \
  -p "$DB_PORT" \
  -U "$DB_USERNAME" \
  -d "$DB_DATABASE" \
  --clean \
  --if-exists \
  "$DUMP_FILE"

echo "== [4/4] 恢复本地存储卷（如存在） =="
if [ -f "${BACKUP_DIR}/storage.tar.gz" ]; then
  mkdir -p "$STORAGE_ROOT"
  tar -xzf "${BACKUP_DIR}/storage.tar.gz" -C "$STORAGE_ROOT"
fi

echo "恢复完成！"
echo "重要安全提醒："
echo "1. 已强制设置 WORKER_PAUSE_OUTBOUND=true，请先以暂停模式启动 Worker。"
echo "2. 登录后台「系统管理 -> 异步任务队列」核对历史 PENDING/UNKNOWN 任务与邮箱游标，必要时批量取消陈旧对外任务。"
echo "3. 核对无误后再将 WORKER_PAUSE_OUTBOUND 置回 false 并重启 Worker。"
