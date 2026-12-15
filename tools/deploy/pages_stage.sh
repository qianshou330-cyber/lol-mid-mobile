#!/usr/bin/env bash
# 联机第 ③ 步：给 Cloudflare Pages 准备「站点 + Functions + 绑定」的发布目录（本地 wrangler pages dev 和正式发布共用）。
#   $1 = 站点目录（build_site.sh 的输出，默认 /workspace/aram3d_site_net）  $2 = 发布目录（默认 /tmp/aram3d_pages_stage）
# 发布目录里：functions/（仓库 functions/ 拷贝）、wrangler.toml（Pages 项目配置：pages_build_output_dir 指向站点目录的绝对路径；ROOMS 绑定到 Worker aram3d-rooms 的 RoomDO）。
# （不用软链接：实测 wrangler pages dev 对软链接的站点目录一直不响应。）
# 不读任何密钥，不联网。
set -euo pipefail
cd "$(dirname "$0")/../.."
SITE=$(realpath "${1:-/workspace/aram3d_site_net}")
STAGE=${2:-/tmp/aram3d_pages_stage}
PROJECT=${PROJECT:-snowbridge-arena-7q2}
[ -f "$SITE/index.html" ] || { echo "缺少 $SITE/index.html，先跑 build_site.sh"; exit 1; }
[ -f "$SITE/_routes.json" ] || { echo "缺少 $SITE/_routes.json（build_site.sh 会写）"; exit 1; }
rm -rf "$STAGE"; mkdir -p "$STAGE"
cp -r functions "$STAGE/functions"
# wrangler 会往上找 node_modules/.cache；系统根目录的 /node_modules 不可写，所以在发布目录里放一个可写的
mkdir -p "$STAGE/node_modules/.cache/wrangler"
cat > "$STAGE/wrangler.toml" <<TOML
# 由 tools/deploy/pages_stage.sh 生成
name = "$PROJECT"
pages_build_output_dir = "$SITE"
compatibility_date = "2025-11-30"

[[durable_objects.bindings]]
name = "ROOMS"
class_name = "RoomDO"
script_name = "aram3d-rooms"
TOML
echo "发布目录 $STAGE：站点 $SITE，functions $(find "$STAGE/functions" -name '*.js' | wc -l) 个"
