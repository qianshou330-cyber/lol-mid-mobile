#!/bin/bash
# M5.5 第 2 批对照合成：左 = 完整回城（B → 起手 0.5 s → 引导 8 s → 到泉水），右 = 被打断（移动 / 受伤各一次）；并排带声（音轨 1 = 左、2 = 右）。
# 输入 /tmp/m55b2/recall_{full,interrupt}.mp4（tools/shots/m55_b2_recall.ts 产出）；输出 $1/recall_sbs.mp4
OUT=${1:-/workspace/share/aram3d/M5/M5.5/batch2}
FONT=/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf
T() { echo "drawtext=fontfile=$FONT:text='$1':x=20:y=$2:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=8:enable='between(t,$3,$4)'"; }
ffmpeg -y -loglevel error -i /tmp/m55b2/recall_full.mp4 -i /tmp/m55b2/recall_interrupt.mp4 -filter_complex \
"[0:v]$(T '完整回城' 20 0 12),$(T '0.5s 按 B（起手）' 64 0.5 1.0),$(T '1.0s 开始引导 8 秒' 64 1.0 9.0),$(T '9.0s 到达泉水' 64 9.0 12)[l];\
 [1:v]$(T '被打断' 20 0 12),$(T '0.5s 按 B' 64 0.5 1.0),$(T '1.0s 引导中' 64 1.0 4.5),$(T '4.5s 下达移动命令 → 打断' 64 4.5 6.5),$(T '6.5s 再按 B' 64 6.5 7.0),$(T '7.0s 引导中' 64 7.0 9.5),$(T '9.5s 受到伤害 → 打断' 64 9.5 12)[r];\
 [l][r]hstack=inputs=2[v]" -map "[v]" -map 0:a -map 1:a -c:v libx264 -pix_fmt yuv420p -crf 21 -c:a aac -b:a 160k -metadata:s:a:0 title=full -metadata:s:a:1 title=interrupt "$OUT/recall_sbs.mp4"
