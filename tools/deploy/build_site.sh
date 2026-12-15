#!/usr/bin/env bash
# 部署第 ① 步：一键重建生产输出目录（默认 /workspace/aram3d_site/）。只在本机打包，不上传、不部署。
#   1. 素材清单  tools/deploy/asset_manifest.py（代码 / config / JSON 引用 + capture/ 里的实测请求）
#   2. 素材瘦身  tools/deploy/slim_assets.py → /workspace/aram3d_assets_slim/（有缓存，重跑很快）
#   3. vite 生产打包  vite.prod.config.ts（__DEBUG_HOOKS__=false；ARAM3D_RIFT=1 时定义 __SITE_RIFT__=true，否则 false）
#   4. 拷素材、广告牌静态文件、robots.txt、404.html、_headers、_routes.json（联机 Functions 路由；Functions 本身在仓库 functions/，发布时由 pages_stage.sh 带上）
#   5. 检查  tools/deploy/check_site.py（单文件 / gzip 后 ≤ 25 MiB、文件数 ≤ 19000、noindex；ARAM3D_RIFT=1 时必须有 map11 与 riot_m512）
# 输出目录、瘦身素材、缓存都不进 git（都在仓库外）。
set -euo pipefail
cd "$(dirname "$0")/../.."
SITE=${ARAM3D_SITE_OUT:-/workspace/aram3d_site}
SLIM=${ARAM3D_SLIM_DIR:-/workspace/aram3d_assets_slim}
REPORT=${ARAM3D_REPORT_DIR:-/workspace/share/aram3d/deploy/1_assets_build}
mkdir -p "$REPORT"
# ARAM3D_RIFT=1 时：asset_manifest 收峡谷 + 分段 map + riot_m512；vite 定义 __SITE_RIFT__=true。不设则清单与现网逐字相同。
echo "ARAM3D_RIFT=${ARAM3D_RIFT:-（未设）}"
if [ "${ARAM3D_SLIM_READY:-0}" = 1 ]; then
  # 直接用已经瘦身好的素材目录（例如别的 worktree 按同一份素材清单打好的 $SLIM）：本工作区没有 .gap_assets 时用，不重新扫素材源
  [ -d "$SLIM/riot" ] || { echo "ARAM3D_SLIM_READY=1 但 $SLIM/riot 不存在"; exit 1; }
  echo "== 1-2/5 跳过素材清单 / 瘦身，直接用 $SLIM"
else
  echo "== 1/5 素材清单"; python3 tools/deploy/asset_manifest.py "$REPORT/manifest.json" "$REPORT/capture"
  echo "== 2/5 素材瘦身"; python3 tools/deploy/slim_assets.py "$REPORT/manifest.json" "$SLIM" "$REPORT/slim_stats.json"
fi
echo "== 3/5 vite 生产打包"; ARAM3D_SITE_OUT="$SITE" npx vite build --config vite.prod.config.ts
# 带峡谷时检查产物是否真把 SITE_RIFT 编进去（不能只靠环境变量）：NO_RIFT=false 时仍会读 ?map=
if [ "${ARAM3D_RIFT:-}" = 1 ]; then
  js=$(ls "$SITE"/assets/index-*.js 2>/dev/null || true)
  [ -n "$js" ] || { echo "ARAM3D_RIFT=1 但 $SITE/assets 里没有 index-*.js"; exit 1; }
  if ! grep -qE '\.get\(["'"'"']map["'"'"']\)' $js; then
    echo "ARAM3D_RIFT=1 但 vite 产物未见按 ?map= 选图（SITE_RIFT 可能没编进包）"; exit 1
  fi
fi
echo "== 4/5 拷素材与静态文件"
cp -r "$SLIM/riot" "$SITE/riot"
# 两条路径（瘦身 / ARAM3D_SLIM_READY=1 跳过瘦身）都经过这里：缺 riot_m512 直接失败
if [ "${ARAM3D_RIFT:-}" = 1 ]; then
  [ -d "$SLIM/riot_m512" ] && [ -f "$SLIM/riot_m512/index.json" ] || { echo "ARAM3D_RIFT=1 但 $SLIM/riot_m512 或 index.json 不存在（清单应含 riot_m512/index.json）"; exit 1; }
  cp -r "$SLIM/riot_m512" "$SITE/riot_m512"
fi
# T-32 P2：参考截图裁图（assets_ref/public/ref，不进 git）只随峡谷包走，运行时 /ref/…；没有这个目录时前端回退占位图，不报错
if [ "${ARAM3D_RIFT:-}" = 1 ] && [ -d assets_ref/public/ref ]; then cp -r assets_ref/public/ref "$SITE/ref"; fi
# round3 P1：Effekseer 运行时 + 局内特效包（/vfx/efk/，外部 MIT 文件，不进 git）只随峡谷包走；原来 dev server 有中间件、生产包没带 → 预览 / 部署后 effekseer.min.js 404、所有 Effekseer 特效静默不加载
if [ "${ARAM3D_RIFT:-}" = 1 ]; then bash tools/deploy/copy_efk.sh "$SITE"; fi
mkdir -p "$SITE/local/billboard" && cp assets_local/billboard/* "$SITE/local/billboard/"   # dev 的 /local/billboard/ 中间件 → 静态文件
printf 'User-agent: *\nDisallow: /\n' > "$SITE/robots.txt"
# 404.html：静态托管（如 Cloudflare Pages）没有 404.html 时会把缺失路径当单页应用回退成 index.html（200），缺素材就查不出来
cat > "$SITE/404.html" <<'HTML'
<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" /><meta name="robots" content="noindex,nofollow" /><title>404</title></head>
<body style="background:#05080d;color:#a09b8c;font:14px sans-serif;text-align:center;padding-top:20vh">404 · 页面不存在</body></html>
HTML
# _headers：Cloudflare Pages 的响应头配置（其它静态服务器忽略）：整站再加一层 noindex
printf '/*\n  X-Robots-Tag: noindex, nofollow\n' > "$SITE/_headers"
# _routes.json：联机第 ③ 步，只有 /ws（房间 WebSocket）和 /api/*（房间列表 / 新房号）走 Pages Functions，其余都是静态文件（不计 Functions 请求数）
printf '{\n  "version": 1,\n  "include": ["/ws", "/api/*"],\n  "exclude": []\n}\n' > "$SITE/_routes.json"
echo "== 5/5 检查"; python3 tools/deploy/check_site.py "$SITE" "$REPORT/site_stats.json"
