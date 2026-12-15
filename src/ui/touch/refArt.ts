/**
 * T-32 P2（牵手 12-05 11:14「直接裁参考截图来用最好了」）：峡谷局内 HUD 用参考截图裁图（/ref/hud/…，assets_ref/public/ref，不进 git，
 * tools/ui/crop_ref_assets.py 生成；美术补好的同名覆盖）。只在峡谷（#tc-root.map11）生效；每张图先探测能否加载，能加载才给 #tc-root 挂 ref-<键> 类，
 * art.ts 里 `.map11.ref-<键>` 的规则才换图；加载不了就保持现有图集（hud_atlas / 单图），不会白块。大乱斗不挂 .map11 → 永远不换。
 */
export const REF_HUD: Record<string, string> = { atk: 'attack.png', cs: 'lasthit.png', skill: 'skillring.png', joy: 'joybase.png', knob: 'joyknob.png', mm: 'mmframe.png' };
const ok = new Map<string, Promise<boolean>>();
function probe(url: string) { let p = ok.get(url); if (!p) { p = new Promise<boolean>(r => { const im = new Image(); im.onload = () => r(true); im.onerror = () => r(false); im.src = url; }); ok.set(url, p); } return p; }
/** 峡谷：探测并挂 ref-* 类；非峡谷：全部摘掉 */
export function applyRefHud(root: HTMLElement, rift: boolean) {
  for (const [k, f] of Object.entries(REF_HUD)) {
    if (!rift) { root.classList.remove(`ref-${k}`); continue; }
    void probe(`/ref/hud/${f}`).then(v => { if (v && root.classList.contains('map11')) root.classList.add(`ref-${k}`); });
  }
}
