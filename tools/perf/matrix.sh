#!/usr/bin/env bash
# 桌面性能：前后对比矩阵（基线 = 只加了打点的旧渲染；新版 = 高 / 中 / 低三档），各测「刚进游戏」和「团战」。
# 用法：bash tools/perf/matrix.sh <基线端口> <新版端口> <输出目录>
set -u
cd "$(dirname "$0")/../.."
BP=$1; NP=$2; D=$3; mkdir -p "$D" "$D/../shots"
run() { echo "== $*"; env "$@" FIGHT_T=62 timeout 900 npx tsx tools/perf/measure.ts "$OUTF" open fight 2>&1 | grep -E '^(open|fight) '; }
for DPR in 1 1.5; do
  OUTF=$D/base_dpr$DPR.json run SITE_PORT=$BP DPR=$DPR
  for Q in high mid low; do
    S=""; [ "$DPR" = 1 ] && S="SHOTS=$D/../shots TAG=${Q}_"
    OUTF=$D/${Q}_dpr$DPR.json run SITE_PORT=$NP DPR=$DPR Q=$Q $S
  done
done
