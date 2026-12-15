#!/bin/bash
# 第九轮：命中白/护盾圆盘/回城环/遮挡 二分 + 改后验证 + 艾希 E2E（预算守卫：E2E 前留 150 s）
# 硬上限 8 分钟（外层 timeout 475s）。录制输出到 /tmp/vfx_r9cap（不覆盖第六轮的 /tmp/vfx_ingame）。
# 锁外先做：E2E 树合并 gap/vfx_ingame，bash tools/wrfx/assemble_e2e_site.sh <E2E 树> /workspace/vfx_ingame_e2e_site_r6 /workspace/vfx_ingame_e2e_site_r8b
# 用法：flock -w 5400 /workspace/share/aram3d/chrome.lock timeout --kill-after=5 475 bash /tmp/vfx_ingame/segR8.sh
T0=$(date +%s)
CAP=465
SITE=/workspace/vfx_ingame_e2e_site_r9
CAPDIR=/tmp/vfx_r9cap; mkdir -p $CAPDIR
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
E2E_RESERVE=0
# 阿狸 Q 去程白色长光束复录（最多 40 秒）
: # r8 不重录阿狸 Q
# 场景次序 = 优先级（turretocc → turretfront → turret（验证跳过 Shatter_03）→ shield → asheR → recall → 艾希 E2E）；时间不够时后面的被预算守卫跳过；recall 先原版到达(wad)，再 wr 重建到达（?wrarrive=wr，文件名后缀 _wr）
for item in "asheR|&wrp=asheR.impact_fan_gain=0.16|_a1" "asheR|&wrp=asheR.impact_fan_gain=0.16;asheR.impact_r_over_h=2.1|_a2" "asheR|&wrp=asheR.impact_fan_gain=0.12;asheR.impact_r_over_h=2.1;asheR.impact_pad_alpha=1.0|_a3" "asheR|&wrp=asheR.impact_fan_gain=0.2;asheR.impact_r_over_h=2.15|_a4" "shield|&wrp=shield.screen_calib=1.17|_c1" "shield|&wrp=shield.screen_calib=1.24|_c2" "shield|&wrp=shield.screen_calib=1.32|_c3" "recall|&wrarrive=wr|_wr"; do
  s=${item%%|*}; rest=${item#*|}; xq=${rest%%|*}; SUF=${rest#*|}
  LEFTC=$(( CAP - E2E_RESERVE - $(el) ))
  if [ $LEFTC -lt 30 ]; then echo "[$(date +%T)] 时间预算不足，跳过 $s $xq (el=$(el)s)"; continue; fi
  TO=90; [ $s = turretocc2 ] && TO=50; [ $LEFTC -lt $TO ] && TO=$LEFTC
  echo "[$(date +%T)] $s $xq$SUF after ($(el)s, timeout $TO)"; OUT=$CAPDIR EXTRA_Q="$xq" DIR_SUFFIX="$SUF" timeout --kill-after=3 $TO npx tsx tools/shots/vfx_ingame.ts $s after 4275 2>&1 | tail -1 | cut -c1-200
done
killpid $VP
echo "[$(date +%T)] captures done ($(el)s)"
exit 0
O=/workspace/share/aram3d/gaps/vfx_1to1/ingame/round9/e2e; mkdir -p $O; rm -rf $O/shots
cd /workspace/aram3d_vfx_e2e
setsid nohup python3 -m http.server 4276 --bind 127.0.0.1 --directory $SITE > $CAPDIR/site276.log 2>&1 9>&- 8>&- 7>&- 3>&- & echo $! > $SP
sleep 2
LEFT=$(( CAP - $(el) - 10 ))
echo "[$(date +%T)] e2e ashe left=$LEFT s"
if [ $LEFT -gt 30 ]; then
  E2E_ROUNDS=1 E2E_CONTROL=no E2E_ONLY=ashe timeout $LEFT npx tsx tools/shots/vfx_ingame_e2e.ts 4276 $O 2>&1 | tail -30 | cut -c1-300
else
  echo "剩余时间不足，跳过 E2E"
fi
echo "[$(date +%T)] e2e done ($(el)s)"
