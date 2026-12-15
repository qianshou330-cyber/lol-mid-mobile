#!/bin/bash
# 第八轮：一次占锁完成 录制（turretocc / turretfront / turret / shield / asheR / recall）+ 艾希 E2E；时间不够时按优先级跳过后面的
# 硬上限 8 分钟（外层 timeout 475s）。录制输出到 /tmp/vfx_r8cap（不覆盖第六轮的 /tmp/vfx_ingame）。
# 锁外先做：E2E 树合并 gap/vfx_ingame，bash tools/wrfx/assemble_e2e_site.sh <E2E 树> /workspace/vfx_ingame_e2e_site_r6 /workspace/vfx_ingame_e2e_site_r8b
# 用法：flock -w 5400 /workspace/share/aram3d/chrome.lock timeout --kill-after=5 475 bash /tmp/vfx_ingame/segR8.sh
T0=$(date +%s)
CAP=465
SITE=/workspace/vfx_ingame_e2e_site_r8b
CAPDIR=/tmp/vfx_r8cap; mkdir -p $CAPDIR
cd /workspace/aram3d_vfx_ingame
VP=$CAPDIR/vite275.pid; SP=$CAPDIR/site276.pid
el() { echo $(( $(date +%s) - T0 )); }
killpid() { local f=$1; if [ -f $f ]; then local p=$(cat $f); kill -- -$p 2>/dev/null; kill $p 2>/dev/null; for c in $(pgrep -P $p 2>/dev/null); do kill $c 2>/dev/null; done; rm -f $f; fi; }
desc() { local c; for c in $(pgrep -P $1 2>/dev/null); do echo $c; desc $c; done; }
PRE=" $(pgrep -x chrome | tr "\n" " ") "  # 开跑前已有的 chrome（不是我的，不碰）
killchrome2() { local p; for p in $(pgrep -x chrome); do case "$PRE" in *" $p "*) ;; *) kill -9 $p 2>/dev/null;; esac; done; }
killchrome() { local p n; for p in $(desc $$); do n=$(ps -o comm= -p $p 2>/dev/null); case "$n" in chrome*|google-chrome*|node|npx|tsx) kill -9 $p 2>/dev/null;; esac; done; }
cleanup() { killchrome; killchrome2; killpid $VP; killpid $SP; sleep 1; echo "[$(date +%T)] 本脚本之外新增的 chrome 残留: $(for p in $(pgrep -x chrome); do case "$PRE" in *" $p "*) ;; *) echo $p;; esac; done | wc -l)"; echo "[$(date +%T)] cleanup; 用时 $(el)s; ports 4275/4276:"; ss -ltn | awk '{print $4}' | grep -E ':(4275|4276)$' || echo "  free"; echo "[$(date +%T)] SCRIPT END"; }
trap cleanup EXIT
trap 'exit 143' TERM INT
echo "[$(date +%T)] start (lock held by caller)"
echo "[$(date +%T)] site asset check (含 Effekseer 运行时)"
( python3 tools/wrfx/check_site_assets.py $SITE src | tail -3 | cut -c1-300 ) || echo "警告：站点检查有 MISSING（见上）"
for d in riot riot_m512 local ref; do [ -e $SITE/$d ] || echo "警告：站点缺 $d/"; done
setsid nohup npx vite --config vite.cap.config.ts --port 4275 --strictPort > $CAPDIR/vite275.log 2>&1 9>&- 8>&- 7>&- 3>&- & echo $! > $VP
for i in $(seq 1 30); do ss -ltn | awk '{print $4}' | grep -q ':4275$' && break; sleep 1; done
sleep 4
echo "[$(date +%T)] turret wrdebris=off"
OUT=$CAPDIR EXTRA_Q="wrdebris=off" DIR_SUFFIX="_nodeb" timeout --kill-after=3 90 npx tsx tools/shots/vfx_ingame.ts turret after 4275 2>&1 | tail -1 | cut -c1-200
echo "[$(date +%T)] done ($(el)s)"
