#!/usr/bin/env bash
# gap vfx_aim：把 Effekseer for WebGL 运行时 + 局内用的 4 个特效包拷进生产输出目录的 /vfx/efk/（src/render/riftVfx/efkFx.ts 运行时从 /vfx/efk/ 动态加载：
#   runtime/effekseer.min.js、runtime/effekseer.wasm、fx/*.efkefc，以及这些特效引用的 fx/Parts/*、fx/Texture/* 贴图 / 材质 / 模型，都是相对 .efkefc 的路径）。
# 素材是外部 MIT 文件（附 LICENSE_EffekseerForWebGL.txt），放在 .gap_assets/public/vfx/efk，不进 git；这里只拷进输出目录（输出目录也不进 git）。
# 用法：tools/deploy/copy_efk.sh <输出目录>。源目录缺失：打印警告并以 0 退出（和运行时「缺文件 = 静默不出 Effekseer 特效」一致，但构建日志里要看得见）。
set -euo pipefail
SITE=${1:?用法: copy_efk.sh <输出目录>}
SRC="$(cd "$(dirname "$0")/../.." && pwd)/.gap_assets/public/vfx/efk"
if [ ! -f "$SRC/runtime/effekseer.min.js" ] || [ ! -f "$SRC/runtime/effekseer.wasm" ]; then echo "警告：$SRC 缺 effekseer.min.js / effekseer.wasm —— 生产包里所有 Effekseer 局内特效会静默不加载（/vfx/efk/ 404）"; exit 0; fi
rm -rf "$SITE/vfx/efk"; mkdir -p "$SITE/vfx"; cp -r "$SRC" "$SITE/vfx/efk"
echo "已拷 Effekseer 运行时和特效包 → $SITE/vfx/efk（$(find "$SITE/vfx/efk" -type f | wc -l) 个文件，$(du -sh "$SITE/vfx/efk" | cut -f1)）"
