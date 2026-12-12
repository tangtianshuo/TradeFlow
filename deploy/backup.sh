#!/bin/sh
# 作者: Void
# 创建: 2026-12-11
# 描述: TradeFlow 私有化备份脚本：备份 PostgreSQL 数据库（pg_dump）与私有/公开存储卷快照

set -e

BACKUP_ROOT=${BACKUP_ROOT:-/opt/tradeflow/backups}
STORAGE_ROOT=${STORAGE_LOCAL_ROOT:-/opt/tradeflow/storage}
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
TARGET_DIR="${BACKUP_ROOT}/${TIMESTAMP}"

if [ -f /opt/tradeflow/server.env ]; then
  set -a && . /opt/tradeflow/server.env && set +a
fi

DB_HOST=${DB_HOST:-127.0.0.1}
DB_PORT=${DB_PORT:-5432}
DB_USERNAME=${DB_USERNAME:-tradeflow}
DB_DATABASE=${DB_DATABASE:-tradeflow}

mkdir -p "$TARGET_DIR"

echo "== [1/3] 备份 PostgreSQL 数据库 (${DB_DATABASE}) =="
PGPASSWORD="${DB_PASSWORD}" pg_dump \
  -h "$DB_HOST" \
  -p "$DB_PORT" \
  -U "$DB_USERNAME" \
  -F c \
  -f "${TARGET_DIR}/postgres_${DB_DATABASE}.dump" \
  "$DB_DATABASE"

echo "== [2/3] 备份存储卷 (${STORAGE_ROOT}) =="
if [ -d "$STORAGE_ROOT" ]; then
  tar -czf "${TARGET_DIR}/storage.tar.gz" -C "$STORAGE_ROOT" .
else
  echo "警告：未找到本地存储目录 ${STORAGE_ROOT}，若使用独立 S3/OSS 请确保对象存储跨区/快照备份已启用"
fi

echo "== [3/3] 生成备份校验清单 =="
sha256sum "${TARGET_DIR}/postgres_${DB_DATABASE}.dump" > "${TARGET_DIR}/SHA256SUMS" 2>/dev/null || shasum -a 256 "${TARGET_DIR}/postgres_${DB_DATABASE}.dump" > "${TARGET_DIR}/SHA256SUMS"
if [ -f "${TARGET_DIR}/storage.tar.gz" ]; then
  sha256sum "${TARGET_DIR}/storage.tar.gz" >> "${TARGET_DIR}/SHA256SUMS" 2>/dev/null || shasum -a 256 "${TARGET_DIR}/storage.tar.gz" >> "${TARGET_DIR}/SHA256SUMS"
fi

echo "备份完成：${TARGET_DIR}"
