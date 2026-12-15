#!/bin/bash
# M5.5 第 1 批对照合成：左 = ?fx=old（第 1 批之前：泉水塔没有原版光束 / 命中特效、通用塔声），右 = 新；并排带声（音轨 1 = 新、2 = 旧）。
# 输入 /tmp/m55b1/fountain_{old,new}.mp4（tools/shots/m55_b1_fountain.ts 产出）；输出 $1/fountain_sbs.mp4
OUT=${1:-/workspace/share/aram3d/M5/M5.5/batch1}
FONT=/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf
ffmpeg -y -loglevel error -i /tmp/m55b1/fountain_old.mp4 -i /tmp/m55b1/fountain_new.mp4 -filter_complex \
"[0:v]drawtext=fontfile=$FONT:text='旧（第 1 批之前）':x=20:y=20:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=8[l];\
 [1:v]drawtext=fontfile=$FONT:text='新（泉水激光 + 命中特效）':x=20:y=20:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=8[r];\
 [l][r]hstack=inputs=2[v]" -map "[v]" -map 1:a -map 0:a -c:v libx264 -pix_fmt yuv420p -crf 21 -c:a aac -b:a 160k -metadata:s:a:0 title=new -metadata:s:a:1 title=old "$OUT/fountain_sbs.mp4"
