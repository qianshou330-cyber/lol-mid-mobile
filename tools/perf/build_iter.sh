#!/usr/bin/env bash
# 性能迭代用的快速打包：只跑 vite 生产打包（同 vite.prod.config.ts），素材用软链指向已瘦身目录，不复制 360MB。
# 只用于本地测量；最终验证仍用 tools/deploy/build_site.sh 的完整输出。
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=${1:-/workspace/aram3d_site_perf_iter}
SLIM=${ARAM3D_SLIM_DIR:-/workspace/aram3d_assets_slim}
ARAM3D_SITE_OUT="$OUT" npx vite build --config vite.prod.config.ts --logLevel warn ${MINIFY:+--minify $MINIFY}
ln -sfn "$SLIM/riot" "$OUT/riot"
mkdir -p "$OUT/local" && ln -sfn "$PWD/assets_local/billboard" "$OUT/local/billboard"
printf 'User-agent: *\nDisallow: /\n' > "$OUT/robots.txt"
echo "built $OUT"
