import { hudSound } from '../../audio/hudSound'; // gameplay1 A2
/**
 * T-33 P-B2（牵手 12-05 13:2x：「设置页（IIG：操作/画质/通用/声音，只接已有设置项，没有的显示但禁用或跳过并记录）」）：峡谷手机设置页（DOM 整屏）。
 * 参考：IIG league-of-legends-wild-rift-{general,graphics,sound,controls}.png（录屏没拍设置页）。
 *   顶栏：‹ 设置（返回）；底栏大标签：通用 | 操作 | 快捷消息（禁用）| 屏蔽名单（禁用）；「通用」里左侧小标签：通用 / 画质 / 声音
 *   卡片 = 标题 + 一排单选（圆钮 + 字）或一条滑条，两列排；禁用卡变暗、右上写「暂不支持」，点了没反应
 * 只接已有设置（存 localStorage 的原地方，默认值不变）：
 *   画质：Quality.choose（自动 / 低 / 中 / 高，aram3d.quality）、PerfMon.show（显示帧率）
 *   声音：audio.setVol（音效 sfx / 英雄语音 voice / 音乐 music / 总音量 master）
 * 其余 IIG 项本作没有 → 显示但禁用（清单见 ui_pages/PLAN.md P-B2）；语言 / 账号设置 / 退出登录 / 隐私政策 / 服务条款 / 客服、「自定义按键布局」「恢复默认」顶部按钮 → 跳过。
 */
import { audio, type Vol } from '../../audio/audio';
import type { Quality, QChoice } from '../../render/quality';
import type { PerfMon } from '../../render/perf';

export interface RiftSettingsDeps { quality?: Quality; perf?: PerfMon; onClose(): void }
type Card = { t: string; full?: boolean; off?: boolean; radio?: { v: string; n: string }[]; get?(): string; set?(v: string): void; slider?: keyof Vol; note?(): string };
export const RIFT_SET_CSS = `
#rset{position:fixed;inset:0;z-index:31;display:none;flex-direction:column;color:#d8d2c4;font:600 13px/1.25 system-ui,"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;touch-action:none;-webkit-user-select:none;user-select:none;
  background:url(/ref/pages/settings/bg.jpg) center/cover no-repeat,radial-gradient(120% 90% at 70% 30%,#1d3a55 0%,#10233a 55%,#0a1626 100%); /* 美术底图（缺图时只剩下面的渐变）*/
  padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);box-sizing:border-box}
#rset.on{display:flex}
#rset .top{flex:none;height:44px;display:flex;align-items:center}
#rset .back{height:44px;min-width:110px;display:flex;align-items:center;gap:8px;padding-right:8px;font-size:16px;color:#f0e6d2;letter-spacing:1px}
#rset .back svg{width:26px;height:26px}
#rset .body{flex:1;min-height:0;display:flex}
#rset .side{flex:none;width:88px;display:flex;flex-direction:column;justify-content:center;gap:4px}
#rset .side div{height:48px;display:flex;align-items:center;justify-content:center;font-size:14px;color:#aeb6bf;border-right:3px solid transparent}
#rset .side div.on{color:#f0e6d2;border-right-color:#c8aa6e;background:linear-gradient(90deg,rgba(200,170,110,.04),rgba(200,170,110,.24))}
#rset .main{flex:1;min-width:0;position:relative;overflow:hidden}
#rset .grid{display:flex;flex-wrap:wrap;gap:6px;padding:4px 6px 10px}
#rset .card{position:relative;width:calc(50% - 3px);box-sizing:border-box;background:rgba(40,70,100,.42);border-top:1px solid rgba(120,160,200,.18)}
#rset .card.full{width:100%}
#rset .card h5{margin:0;padding:6px 10px 0;font-size:12px;color:#a9b8c8;letter-spacing:1px;font-weight:600}
#rset .card.off{opacity:.45}
#rset .card .na{position:absolute;right:8px;top:6px;font-size:12px;color:#8a96a4}
#rset .opts{display:flex;flex-wrap:wrap;padding:0 4px}
#rset .op{height:44px;min-width:44px;display:flex;align-items:center;gap:6px;padding:0 10px 0 6px;font-size:13px;color:#8e9aa8}
#rset .op i{width:16px;height:16px;border-radius:50%;border:2px solid #8a7550;background:#0b1520;box-sizing:border-box;flex:none}
#rset .op.on{color:#f0e6d2}#rset .op.on i{border-color:#c8aa6e;background:radial-gradient(circle,#4fb3ff 0 38%,#0e3a5a 44% 100%)}
#rset .sl{height:44px;margin:0 14px;position:relative}
#rset .sl .tk{position:absolute;left:0;right:0;top:20px;height:4px;background:#0a121c;border-radius:2px}
#rset .sl .fl{position:absolute;left:0;top:20px;height:4px;background:#2c8fd6;border-radius:2px}
#rset .sl .kb{position:absolute;top:10px;width:24px;height:24px;margin-left:-12px;border-radius:50%;border:2px solid #c8aa6e;background:radial-gradient(circle,#4fb3ff 0 45%,#14476c 52% 100%);box-sizing:border-box}
#rset .sl .vv{position:absolute;right:-6px;top:-14px;font-size:12px;color:#a9b8c8}
#rset .card.off .vv{display:none}
#rset .nt{padding:0 10px 6px;font-size:12px;color:#ffd36b}
#rset .tabs{flex:none;height:44px;display:flex;border-top:1px solid #c8aa6e;background:linear-gradient(#0f1c2b,#08111b)}
#rset .tabs div{flex:1;display:flex;align-items:center;justify-content:center;font-size:15px;color:#9aa6b2;letter-spacing:1px;border-right:1px solid rgba(200,170,110,.25)}
#rset .tabs div:last-child{border-right:0}
#rset .tabs div.on{color:#f0e6d2;background:radial-gradient(80% 120% at 50% 100%,rgba(240,200,110,.35),transparent 70%)}
#rset .tabs div.dis{opacity:.4}
/* pixel_fix_v3 P1-7：顶行三键 + 左下退出登录（禁用）、卡片蓝灰实底、选中页签金色弧光 */
#rset .top{justify-content:space-between}
#rset .tbtns{display:flex;gap:8px;padding-right:12px}
#rset .tb{height:28px;min-width:76px;padding:0 12px;display:flex;align-items:center;justify-content:center;font-size:12.5px;color:#d8dee6;background:linear-gradient(#2a4058,#1c2c40);border:1px solid rgba(150,180,210,.35);box-sizing:border-box}
#rset .tb.dis{opacity:.72}
#rset .sidew{flex:none;width:88px;display:flex;flex-direction:column}
#rset .sidew .side{flex:1}
/* pixel_fix_v5：原版 SIGN OUT = 暗底 + 暗红细边 + 红色警示三角 + 白字（不是整块大红渐变） */
#rset .logout{margin:0 6px 8px;height:28px;display:flex;align-items:center;justify-content:center;gap:5px;font-size:12px;letter-spacing:1px;color:#f0e6e0;background:linear-gradient(#1c1414,#120c0d);border:1px solid #8a2a2e;box-sizing:border-box}
#rset .logout svg{width:14px;height:13px;flex:none}
#rset .logout.dis{opacity:.85}
#rset .card{background:rgba(48,72,98,.86);border-top:1px solid rgba(140,175,210,.22)}
#rset .tabs div{position:relative}
#rset .tabs div.on{background:radial-gradient(70% 110% at 50% 100%,rgba(240,200,110,.32),transparent 72%)}
#rset .tabs div.on::before{content:"";position:absolute;left:18%;right:18%;top:-1px;height:10px;border-top:2px solid #f0c86a;border-radius:50% 50% 0 0/100% 100% 0 0;box-shadow:0 -2px 8px rgba(240,200,110,.55);pointer-events:none}
`;
const BACK_SVG = '<svg viewBox="0 0 24 24"><path d="M15 3 6 12l9 9" stroke="#c8aa6e" stroke-width="3" fill="none"/><path d="M19 7l-5 5 5 5" stroke="#c8aa6e" stroke-width="2" fill="none" opacity=".7"/></svg>';
const el = (tag: string, cls: string, parent: HTMLElement, html = '') => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; parent.appendChild(e); return e; };
const OO = [{ v: 'on', n: '开' }, { v: 'off', n: '关' }];
const LMH = [{ v: 'low', n: '低' }, { v: 'mid', n: '中' }, { v: 'high', n: '高' }];
/** 禁用卡：选项照 IIG 列出，但不点亮任何一个（本作没有这个设置，点亮哪个都是编的；_cur = IIG 截图里的选中项，只留作记录） */
const off = (t: string, radio = OO, _cur = 0, full = false): Card => ({ t, off: true, radio, full, get: () => '' });

export class RiftSettings {
  root: HTMLElement; private side: HTMLElement; private main: HTMLElement; private grid: HTMLElement; private tabs: HTMLElement;
  big: 'general' | 'controls' = 'general'; sub: 'general' | 'graphics' | 'sound' = 'graphics'; open = false; scroll = 0; log: string[] = [];
  private drag: { id: number; y0: number; s0: number; moved: boolean; t: HTMLElement | null; slider: HTMLElement | null } | null = null;
  constructor(private d: RiftSettingsDeps) {
    const st = document.createElement('style'); st.textContent = RIFT_SET_CSS; document.head.appendChild(st);
    const r = this.root = el('div', '', document.body); r.id = 'rset';
    const top = el('div', 'top', r); el('div', 'back', top, `${BACK_SVG}设置`).dataset.act = 'close';
    el('div', 'tbtns', top, '<div class="tb dis" data-act="na">语言</div><div class="tb dis" data-act="na">账号设置</div><div class="tb dis" data-act="na">恢复默认</div>'); // pixel_fix_v3 P1-7：原版顶行三键（本作没有对应功能 → 只显示禁用态，点了没反应）
    const body = el('div', 'body', r); const sideW = el('div', 'sidew', body); this.side = el('div', 'side', sideW); el('div', 'logout dis', sideW, '<svg viewBox="0 0 24 22"><path d="M12 1 23 21H1z" fill="#d8343a"/><path d="M12 8v6" stroke="#fff" stroke-width="2.6"/><circle cx="12" cy="17.6" r="1.5" fill="#fff"/></svg>退出登录').dataset.act = 'na'; // pixel_fix_v3 P1-7：左下红色「退出登录」（禁用态）
    void sideW; this.main = el('div', 'main', body); this.grid = el('div', 'grid', this.main);
    this.tabs = el('div', 'tabs', r, '<div data-act="big:general">通用</div><div data-act="big:controls">操作</div><div class="dis" data-act="na">快捷消息</div><div class="dis" data-act="na">屏蔽名单</div>');
    r.addEventListener('pointerdown', e => {
      e.preventDefault(); if (this.drag) return; try { r.setPointerCapture(e.pointerId); } catch { /* 合成事件 */ }
      const tg = e.target as HTMLElement; const slider = tg.closest('.sl[data-k]') as HTMLElement | null;
      this.drag = { id: e.pointerId, y0: e.clientY, s0: this.scroll, moved: false, t: tg.closest('[data-act]') as HTMLElement | null, slider };
      if (slider) this.slide(slider, e.clientX);
    });
    r.addEventListener('pointermove', e => { const g = this.drag; if (!g || g.id !== e.pointerId) return; if (g.slider) { this.slide(g.slider, e.clientX); return; } const dy = e.clientY - g.y0; if (Math.abs(dy) > 8) g.moved = true; if (g.moved) this.setScroll(g.s0 - dy); });
    const up = (e: PointerEvent, cancel: boolean) => { const g = this.drag; if (!g || g.id !== e.pointerId) return; this.drag = null; if (cancel || g.moved || g.slider || !g.t) return; const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-act]'); if (hit === g.t) this.act(g.t.dataset.act!); };
    r.addEventListener('pointerup', e => up(e, false)); r.addEventListener('pointercancel', e => up(e, true));
  }
  private setScroll(v: number) { const H = this.main.clientHeight, T = this.grid.scrollHeight; this.scroll = Math.max(0, Math.min(Math.max(0, T - H), v)); this.grid.style.transform = `translateY(${-this.scroll}px)`; }
  private slide(s: HTMLElement, x: number) { const k = s.dataset.k as keyof Vol; const r = s.getBoundingClientRect(); const v = Math.max(0, Math.min(1, (x - r.left) / r.width)); audio.setVol(k, v); this.paintSlider(s, v); }
  private paintSlider(s: HTMLElement, v: number) { (s.querySelector('.fl') as HTMLElement).style.width = `${v * 100}%`; (s.querySelector('.kb') as HTMLElement).style.left = `${v * 100}%`; (s.querySelector('.vv') as HTMLElement).textContent = String(Math.round(v * 100)); }
  show(on: boolean) { this.open = on; this.root.classList.toggle('on', on); if (on) this.render(); }
  act(a: string) {
    const [k, v] = a.split(':'); hudSound.riftPlay('buttonClick'); // gameplay1 A2：设置页按键音
    if (k === 'close') { this.show(false); this.d.onClose(); return; }
    if (k === 'big') { this.big = v as any; this.scroll = 0; this.render(); return; }
    if (k === 'sub') { this.sub = v as any; this.scroll = 0; this.render(); return; }
    if (k === 'op') { const [ci, val] = v.split('='); const c = this.cards()[Number(ci)]; if (c && !c.off && c.set) { c.set(val); this.log.push(`${c.t}=${val}`); this.render(); } return; }
  }
  cards(): Card[] {
    const q = this.d.quality, p = this.d.perf;
    if (this.big === 'controls') return [ // IIG controls.png：本作触控没有这些开关（都写死在 touchHud / 指令里）→ 全部禁用
      off('头像锁定'), off('目标优先级', [{ v: 'abs', n: '血量最低（绝对值）' }, { v: 'pct', n: '血量最低（%）' }], 1), off('强制攻击跟随', OO, 1), off('朝移动方向位移'),
      off('摇杆类型', [{ v: 'def', n: '默认' }, { v: 'follow', n: '跟随' }, { v: 'lock', n: '固定' }]), off('锁定按键中心', OO, 1)];
    if (this.sub === 'graphics') return [
      q ? { t: '画质', full: true, radio: [{ v: 'auto', n: '自动' }, { v: 'low', n: '低' }, { v: 'mid', n: '中' }, { v: 'high', n: '高' }], get: () => q.choice, set: v => q.choose(v as QChoice), note: () => `当前：${q.label}${q.needsReload ? '　抗锯齿刷新后生效' : ''}` } : off('画质', [{ v: 'auto', n: '自动' }], 0, true),
      p ? { t: '显示帧率', radio: OO, get: () => (p.shown ? 'on' : 'off'), set: v => p.show(v === 'on', true) } : off('显示帧率', OO, 1),
      off('阴影质量', LMH, 2), off('贴图质量', LMH, 1), off('模型质量', LMH, 1), off('特效质量', LMH, 1), off('60 帧', OO, 1), off('分辨率', LMH, 1)];
    if (this.sub === 'sound') return [
      { t: '音效', slider: 'sfx' }, { t: '英雄语音', slider: 'voice' }, { t: '音乐', slider: 'music' }, { t: '总音量', slider: 'master' },
      { t: '语音聊天', off: true, slider: 'voice' }, off('震动提醒')];
    return [off('局内聊天', [{ v: 'all', n: '全部' }, { v: 'team', n: '队伍' }, { v: 'off', n: '关' }], 2), off('显示对局结果'), off('公开邀请'), off('隐藏好友请求', OO, 1), off('邀请弹窗'), off('聊天过滤'), off('显示成就')];
  }
  render() {
    this.side.innerHTML = this.big === 'general' ? ['general:通用', 'graphics:画质', 'sound:声音'].map(s => { const [k, n] = s.split(':'); return `<div class="${k === this.sub ? 'on' : ''}" data-act="sub:${k}">${n}</div>`; }).join('') : '';
    this.tabs.querySelectorAll('[data-act^="big:"]').forEach(t => t.classList.toggle('on', (t as HTMLElement).dataset.act === 'big:' + this.big));
    this.grid.innerHTML = this.cards().map((c, i) => {
      let inner = '';
      if (c.slider) inner = `<div class="sl"${c.off ? '' : ` data-k="${c.slider}"`}><div class="tk"></div><div class="fl"></div><div class="kb"></div><div class="vv"></div></div>`;
      else if (c.radio) { const cur = c.get?.(); inner = `<div class="opts">${c.radio.map(o => `<div class="op${o.v === cur ? ' on' : ''}"${c.off ? '' : ` data-act="op:${i}=${o.v}"`}><i></i>${o.n}</div>`).join('')}</div>`; }
      return `<div class="card${c.full ? ' full' : ''}${c.off ? ' off' : ''}"><h5>${c.t}</h5>${c.off ? '<span class="na">暂不支持</span>' : ''}${inner}${c.note ? `<div class="nt">${c.note()}</div>` : ''}</div>`;
    }).join('');
    this.grid.querySelectorAll('.sl').forEach((s, n) => { const k = ((s as HTMLElement).dataset.k ?? 'voice') as keyof Vol; this.paintSlider(s as HTMLElement, (s as HTMLElement).dataset.k ? audio.vol[k] : 0.6); void n; });
    requestAnimationFrame(() => this.setScroll(this.scroll));
  }
  pos(act: string) { const e = this.root.querySelector(`[data-act="${act}"]`) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; }
  sliderPos(k: string) { const e = this.root.querySelector(`.sl[data-k="${k}"]`) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return { x0: r.left, x1: r.right, y: r.top + r.height / 2 }; }
}
