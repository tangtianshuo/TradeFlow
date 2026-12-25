#!/usr/bin/env bash
# TradeFlow 独立站一键迁移与幂等对账校验脚本（按站点执行：导出 -> dry-run -> apply -> 二次零新增校验）
#
# 用法示例：
#   LEGACY_DATABASE_URL="postgres://..." \
#   LEGACY_MEDIA_DIR="/path/to/sentra_media" \
#   bash deploy/migrate-site.sh poenyhome ./migration-work
set -euo pipefail

SITE_SLUG="${1:?请传入站点 slug，如 poenyhome 或 sentra}"
WORK_DIR="${2:-./migration-work}"
LEGACY_LIB_DIR="${LEGACY_LIB_DIR:-}"

mkdir -p "$WORK_DIR"
BUNDLE_PATH="$WORK_DIR/${SITE_SLUG}-bundle.json"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$(cd "$SCRIPT_DIR/../server" && pwd)"
cd "$SERVER_DIR"

echo "[1/4] 从旧站只读导出 ${SITE_SLUG} 数据包..."
EXPORT_ARGS=(--site "$SITE_SLUG" --out "$BUNDLE_PATH")
if [[ -n "$LEGACY_LIB_DIR" ]]; then
  EXPORT_ARGS+=(--legacy-lib "$LEGACY_LIB_DIR")
fi
npx ts-node -r tsconfig-paths/register src/modules/cms/migration/export-payload.ts "${EXPORT_ARGS[@]}"

echo "[2/4] 执行 --dry-run 预检（零写库）..."
npx ts-node -r tsconfig-paths/register src/modules/cms/migration/import-tradeflow.ts \
  --bundle "$BUNDLE_PATH" --site "$SITE_SLUG" --dry-run \
  --report "$WORK_DIR/${SITE_SLUG}-dryrun.json"

echo "[3/4] 执行首次 --apply 幂等导入..."
APPLY_ARGS=(--bundle "$BUNDLE_PATH" --site "$SITE_SLUG" --apply --report "$WORK_DIR/${SITE_SLUG}-reconcile-1.json")
if [[ -n "${LEGACY_MEDIA_DIR:-}" ]]; then
  APPLY_ARGS+=(--media-dir "$LEGACY_MEDIA_DIR")
fi
npx ts-node -r tsconfig-paths/register src/modules/cms/migration/import-tradeflow.ts "${APPLY_ARGS[@]}"

echo "[4/4] 执行二次 --apply 幂等校验（必须 totalCreated === 0）..."
APPLY_ARGS_2=(--bundle "$BUNDLE_PATH" --site "$SITE_SLUG" --apply --report "$WORK_DIR/${SITE_SLUG}-reconcile-2.json")
if [[ -n "${LEGACY_MEDIA_DIR:-}" ]]; then
  APPLY_ARGS_2+=(--media-dir "$LEGACY_MEDIA_DIR")
fi
npx ts-node -r tsconfig-paths/register src/modules/cms/migration/import-tradeflow.ts "${APPLY_ARGS_2[@]}"

CREATED_2=$(node -e "const r=require('$WORK_DIR/${SITE_SLUG}-reconcile-2.json'); console.log(r.totalCreated);")
if [[ "$CREATED_2" != "0" ]]; then
  echo "错误：二次导入新增了 ${CREATED_2} 条记录，幂等校验失败！" >&2
  exit 2
fi

echo "完成：${SITE_SLUG} 迁移与二次幂等对账全部通过，报告位于 ${WORK_DIR}/"
