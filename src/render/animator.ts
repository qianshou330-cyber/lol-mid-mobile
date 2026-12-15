import type { LogicalClip } from '../assets/model';
import type { UnitView } from './unitView';

/**
 * 动作状态机（表现层）。
 *  - 移动层：速度 > 阈值 → run（播放倍率 = 实际移速 / 动作参考移速），否则 idle；切换交叉淡入淡出。
 *  - 动作层：attack / Q / W / E / R 一次性播放，结束后回到移动层；移动时施法会打断成跑步（与原版一致：移动指令取消后摇）。
 * 参考移速：run 动作制作时对应的移速，取 DDragon 基础移速（英雄）或 325（小兵）。
 */
export type AnimState = 'idle' | 'run' | 'action';
export class Animator {
  state: AnimState = 'idle';
  action: LogicalClip | null = null;
  moveSpeed = 0;
  fade = { loco: 0.2, action: 0.1, back: 0.25 };
  constructor(public view: UnitView, public refSpeed = 335) { view.play('idle', { loop: true }); }

  /** 设置当前移速（游戏单位/秒） */
  setMove(speed: number) { this.moveSpeed = speed; if (speed > 1 && this.state === 'action' && this.action !== 'attack') this.toLoco(true); }
  /** 播放一次性动作（attack/Q/W/E/R），speed 为攻速倍率 */
  cast(clip: LogicalClip, speed = 1) {
    if (!this.view.data.clips[clip]) return false;
    this.state = 'action'; this.action = clip;
    this.view.play(clip, { loop: false, fade: this.fade.action, speed });
    return true;
  }
  /** M5.5：回城动作（clip recall，播完若有 recall_loop 就接着循环）。移动 / 被打断由 setMove / endChannel 退回移动层。没有 recall 动作的单位什么也不做 */
  channel() {
    if (!this.view.data.clips.recall) return false;
    this.state = 'action'; this.action = 'recall'; this.view.play('recall', { loop: false, fade: this.fade.action }); return true;
  }
  /** 回城结束（打断 / 到达）：回到待机 / 跑步（wad mNoWinddownIfCancelled = true：被打断不播 winddown） */
  endChannel() { if (this.state === 'action' && (this.action === 'recall' || this.action === 'recall_loop')) this.toLoco(true); }
  private toLoco(force = false) {
    const want: AnimState = this.moveSpeed > 1 ? 'run' : 'idle';
    if (!force && want === this.state) return;
    const fade = this.state === 'action' ? this.fade.back : this.fade.loco;
    this.state = want; this.action = null;
    this.view.play(want === 'run' ? 'run' : 'idle', { loop: true, fade });
  }
  update(dt: number) {
    if (this.state === 'action') {
      if (this.view.finished) {
        if (this.action === 'recall' && this.view.data.clips.recall_loop) { this.action = 'recall_loop'; this.view.play('recall_loop', { loop: true, fade: this.fade.back }); }
        else if (this.action === 'recall_loop') { /* 循环段不会 finished */ }
        else this.toLoco(true);
      }
    }
    else this.toLoco();
    if (this.state === 'run') this.view.speed = Math.max(0.3, this.moveSpeed / this.refSpeed);
    this.view.update(dt);
  }
}
