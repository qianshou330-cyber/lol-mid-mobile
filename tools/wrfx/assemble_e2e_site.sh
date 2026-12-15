#!/usr/bin/env bash
# 第七轮：组装 E2E 站点（构建 + 拷素材 + 拷 Effekseer 运行时 + 检查）。只在本机，不上传、不部署。
# 用法：bash tools/wrfx/assemble_e2e_site.sh <E2E 树> <基础站点（含 riot/ riot_m512/ local/ ref/）> <输出站点> [Effekseer 源目录]
# Effekseer 源目录缺省 = <E2E 树>/.gap_assets/public/vfx/efk，其次 /workspace/aram3d_vfx_ingame/.gap_assets/public/vfx/efk。
# 第六轮 E2E 站点漏拷了 vfx/efk，艾希 E2E 里 /vfx/efk/runtime/effekseer.min.js 404；本脚本把它放进「拷素材」步骤，并用 check_site_assets.py 检查。
set -euo pipefail
TREE=$1; BASE=$2; OUT=$3
EFK=${4:-}
HERE=$(cd "$(dirname "$0")" && pwd)
if [ -z "$EFK" ]; then for c in "$TREE/.gap_assets/public/vfx/efk" /workspace/aram3d_vfx_ingame/.gap_assets/public/vfx/efk; do if [ -f "$c/runtime/effekseer.min.js" ]; then EFK=$c; break; fi; done; fi
[ -f "$EFK/runtime/effekseer.min.js" ] || { echo "找不到 Effekseer 运行时（$EFK）"; exit 1; }
cd "$TREE"
rm -rf "$OUT"
E2E_HOOKS=1 ARAM3D_RIFT=1 ARAM3D_SITE_OUT="$OUT" npx vite build --config vite.prod.config.ts
for d in riot riot_m512 local ref; do [ -e "$BASE/$d" ] || { echo "基础站点缺 $d/"; exit 1; }; { cp -al "$BASE/$d" "$OUT/$d" 2>/dev/null || cp -a "$BASE/$d" "$OUT/$d"; }; done
mkdir -p "$OUT/vfx"; cp -a "$EFK" "$OUT/vfx/efk"
python3 "$HERE/check_site_assets.py" "$OUT" src
