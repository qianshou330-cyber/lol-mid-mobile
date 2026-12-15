// gap #7 右键移动落点：原版 Shared/Particles/Cursor_Moveto（shared bin，controls 包，tools/convert/vfx_controls.py 生成，不进 git）。
// 只走 StructureVfx 公开接口：preloadPack('controls') + playSystem(path, false, { at, ground })。
// isGroundLayer：原版这个系统的 6 个发射器都没写 isGroundLayer（report.json 里记着），所以按原数据不投地；
// 落点高度取点击处地形高度，ground 照样传进去（发射器写了 isGroundLayer 时由运行时自己投地，这里不另做处理）。
import * as THREE from 'three';
import type { StructureVfx } from '../render/vfx/runtime';

export const MOVETO_SYSTEM = 'Shared/Particles/Cursor_Moveto';

export class MoveClickFx {
  private ready = false;
  /** 录屏 / 对比用：最近几次播放 */
  log: { t: number; x: number; z: number; ok: boolean }[] = [];
  constructor(private svfx: StructureVfx, private height: (x: number, z: number) => number) {
    void svfx.preloadPack('controls').then(() => { this.ready = !!svfx.findDef(MOVETO_SYSTEM); }).catch(() => { this.ready = false; });
  }
  /** LoL 坐标的落点（地面右键移动成功下达之后调用） */
  play(x: number, z: number) {
    const ok = this.ready && !!this.svfx.playSystem(MOVETO_SYSTEM, false, { at: new THREE.Vector3(x, this.height(x, z), z), ground: this.height });
    this.log.push({ t: performance.now() / 1000, x, z, ok }); if (this.log.length > 20) this.log.shift();
    return ok;
  }
}
