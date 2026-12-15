/**
 * gap/wr_ui batch2：峡谷手机端「技能说明」浮层（Wild Rift ability-information 参考图）。只由 TouchHud 在峡谷局内（world().classic）长按技能键时调用；大乱斗 / 桌面不建。
 * 参考图量（3840×2160 → 852×393，按高等比 0.182，中心相对屏幕中线 +35px）：面板 252×183，左上 (209+dx, 140)；标题 12.5px 粗体；第二行 沙漏 + 冷却、水滴 + 耗蓝；正文 10px 行高 1.45。
 * 文案 = Data Dragon zh_CN（英雄 def.dd.spells[i]：name / cooldown / cost / description），和桌面技能栏悬停提示同源；只读，不改 sim。
 */
import type { Unit } from '../../game/sim/world';
import { SLOTS, type Slot } from '../../game/sim/data';
import { spellInfo } from '../../game/sim/spells';
import { GOLD_TEXT, SERIF_FAMILY, ensureSerifP3 } from './wrPolish3'; // polish3：海克斯金属浮层 CSS / 衬线子集字
const HOURGLASS = '<svg viewBox="0 0 12 12"><path d="M2.5 1h7M2.5 11h7M3.2 1.2c0 3 5.6 3.2 5.6 4.8S3.2 7.8 3.2 10.8M8.8 1.2c0 3-5.6 3.2-5.6 4.8s5.6 1.8 5.6 4.8" stroke="#a487e6" stroke-width="1.2" fill="none"/></svg>';
const DROP = '<svg viewBox="0 0 12 12"><path d="M6 1C4.6 3.6 2.8 5.4 2.8 7.6A3.2 3.2 0 0 0 9.2 7.6C9.2 5.4 7.4 3.6 6 1z" fill="#3aa0e8"/></svg>';
export const WR_ABILITY_CSS = `
#wr-abi{position:fixed;left:calc(50% - 91px);top:140px;width:252px;min-height:120px;max-height:205px;z-index:25;display:none;box-sizing:border-box;padding:11px 12px 10px;background:rgba(20,22,24,.93);border:1px solid #77705f;pointer-events:none;
  font-family:system-ui,"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;color:#d6d3cc;overflow:hidden}
#wr-abi.on{display:block}
#wr-abi .t{font-size:12.5px;font-weight:800;color:#f4f1ea;letter-spacing:.3px}
#wr-abi .m{display:flex;gap:16px;margin-top:9px;font-size:9.5px;color:#cfcac0}
#wr-abi .m span{display:flex;align-items:center;gap:4px}#wr-abi .m svg{width:10px;height:10px}
#wr-abi .b{margin-top:10px;font-size:10px;line-height:1.45;color:#c9c5bc;white-space:pre-line}
#wr-abi .b em{font-style:normal;color:#f0d189}
`
/* polish3：1:1 精修 —— 半透明海克斯底板（深蓝玻璃渐变 + 斜纹 + 顶部青光）+ 渐变金框 + 四角金色直角饰 + 顶部中心展开金线；
   标题行 = 技能图标（金色双圈圆框）+ 鎏金标题；冷却 / 耗蓝胶囊；正文数字白粗、伤害类型 / 关键属性按原版高对比着色 */ + `
#wr-abi{border:1px solid transparent;padding:12px 13px 11px;background:linear-gradient(180deg,rgba(26,40,56,.95) 0%,rgba(14,22,32,.95) 38%,rgba(9,14,21,.95) 100%) padding-box,linear-gradient(170deg,#f3dc9c,#8a6a30 40%,#4e3a18 70%,#b8955a) border-box;max-height:222px}
#wr-abi:before{content:"";position:absolute;inset:3px;border:1px solid rgba(52,140,170,.28);pointer-events:none;background:repeating-linear-gradient(135deg,rgba(120,170,210,.035) 0 1px,transparent 1px 6px),radial-gradient(ellipse 70% 40% at 50% 0%,rgba(80,170,220,.16),transparent 70%)}
#wr-abi:after{content:"";position:absolute;left:0;right:0;top:0;height:1.5px;background:linear-gradient(90deg,transparent 4%,#c8aa6e 25%,#fff2c4 50%,#c8aa6e 75%,transparent 96%)}
#wr-abi .cn{position:absolute;width:9px;height:9px;border:0 solid #f0d595}
#wr-abi .cn.k1{left:2px;top:2px;border-left-width:1.5px;border-top-width:1.5px}#wr-abi .cn.k2{right:2px;top:2px;border-right-width:1.5px;border-top-width:1.5px}
#wr-abi .cn.k3{left:2px;bottom:2px;border-left-width:1.5px;border-bottom-width:1.5px}#wr-abi .cn.k4{right:2px;bottom:2px;border-right-width:1.5px;border-bottom-width:1.5px}
#wr-abi .hd{position:relative;display:flex;align-items:center;gap:9px}
#wr-abi .ic{flex:none;position:relative;width:30px;height:30px;border-radius:50%;padding:2px;box-sizing:border-box;background:linear-gradient(160deg,#fff1c4,#c8a25a 40%,#5e4620 75%,#e2c27a)}
#wr-abi .ic i{display:block;width:100%;height:100%;border-radius:50%;background:#0a121c center/cover no-repeat;outline:1px solid rgba(10,16,24,.9);outline-offset:-1px}
#wr-abi .ic b{position:absolute;right:-4px;bottom:-3px;min-width:13px;height:13px;padding:0 2px;box-sizing:border-box;border-radius:7px;background:linear-gradient(#2d5f86,#0f2c44);border:1px solid #c8aa6e;font:800 8px/11px system-ui,sans-serif;color:#fff;text-align:center}
#wr-abi .t{font-family:${SERIF_FAMILY};font-size:14px;font-weight:900;letter-spacing:.6px;${GOLD_TEXT}}
#wr-abi .t small{display:block;margin-top:1px;font:600 8.5px/1 system-ui,"Noto Sans CJK SC",sans-serif;letter-spacing:.5px;color:#8fb8cc;-webkit-text-fill-color:#8fb8cc}
#wr-abi .m{position:relative;gap:6px;margin-top:9px;font-size:9.5px;font-weight:700}
#wr-abi .m span{padding:2px 7px 2px 5px;border-radius:9px;background:linear-gradient(#18283a,#0e1824);border:1px solid rgba(120,150,180,.35)}
#wr-abi .m span.cd{color:#d4c4ff}#wr-abi .m span.mp{color:#9fd6ff}
#wr-abi .sep{position:relative;height:1px;margin:9px 0 0;background:linear-gradient(90deg,rgba(200,170,110,.7),rgba(200,170,110,.15) 70%,transparent)}
#wr-abi .b{position:relative;margin-top:8px;color:#c9cdd2}
#wr-abi .b .n{color:#ffffff;font-weight:800}
/* pixel_fix_v3 P1-10：原版浮层 = 无边框平底深灰半透明面板 + 白色标题；去掉金色渐变描边 / 四角饰 / 顶部金线 / 内框斜纹，技能图标去金圈 */
#wr-abi{border:none;background:rgba(22,24,27,.86);box-shadow:none}
#wr-abi:before,#wr-abi:after{display:none}
#wr-abi .cn{display:none}
#wr-abi .ic{background:none;padding:0}
#wr-abi .ic i{outline:none}
#wr-abi .t{font-family:system-ui,"Noto Sans CJK SC",sans-serif;font-weight:800;background:none;-webkit-background-clip:border-box;background-clip:border-box;color:#f4f1ea;-webkit-text-fill-color:#f4f1ea;text-shadow:none;filter:none}
#wr-abi .m span{background:none;border:none;padding:0 6px 0 0}
#wr-abi .sep{background:rgba(255,255,255,.08)}
#wr-abi .b .ad{color:#ff9a4a;font-weight:700}#wr-abi .b .ap{color:#8fb4ff;font-weight:700}#wr-abi .b .as{color:#f3d68a;font-weight:700}#wr-abi .b .mn{color:#5fc4ff;font-weight:700}#wr-abi .b .hp{color:#7fe08a;font-weight:700}#wr-abi .b .nm{color:#f4f1ea;font-weight:700}
`;
/** polish3：正文着色（先转义再标注）：数字 / 百分比 = 白粗；物理 = 橙、魔法 = 淡蓝紫、攻速 / 射程类 = 金、法力 = 青蓝、治疗 / 护盾 = 绿；「“xx”」武器 / 形态名 = 亮白 */
const KW: [RegExp, string][] = [
  [/(物理伤害|攻击力|暴击)/g, 'ad'], [/(魔法伤害|法术强度|真实伤害)/g, 'ap'], [/(攻击速度|攻击距离|移动速度|射程)/g, 'as'], [/(法力值|法力)/g, 'mn'], [/(治疗|护盾|生命值)/g, 'hp'],
];
function paint(s: string) {
  let h = s.replace(/(“[^”]{1,8}”)/g, '<span class="nm">$1</span>');
  for (const [re, c] of KW) h = h.replace(re, `<span class="${c}">$1</span>`);
  return h.replace(/(\d+(?:\.\d+)?%?)/g, '<span class="n">$1</span>');
}
const clean = (s: string) => String(s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export class WrAbilityInfo {
  root: HTMLElement; slot: Slot | null = null;
  constructor() {
    ensureSerifP3(); const st = document.createElement('style'); st.textContent = WR_ABILITY_CSS; document.head.appendChild(st);
    this.root = document.createElement('div'); this.root.id = 'wr-abi'; document.body.appendChild(this.root);
  }
  show(P: Unit, slot: Slot) {
    const i = SLOTS.indexOf(slot); const sp = (P as any).def?.dd?.spells?.[i]; if (!sp) return;
    const rank = P.spells[i]?.rank ?? 0; const r = Math.max(0, rank - 1);
    const cd = Number(sp.cooldown?.[r] ?? sp.cooldown?.[0] ?? 0);
    const cost = rank > 0 ? spellInfo(P, slot).cost : Number(sp.cost?.[0] ?? 0);
    let body = clean(sp.description ?? ''); if (body.length > 190) body = body.slice(0, 188) + '…';
    const key = slot.toUpperCase(), img = String(sp.image ?? ''); // polish3：标题行加技能图标（同技能键贴图）+ 等级角标 + 键位小字
    this.root.innerHTML = '<i class="cn k1"></i><i class="cn k2"></i><i class="cn k3"></i><i class="cn k4"></i>'
      + `<div class="hd">${img ? `<div class="ic"><i style="background-image:url('${esc(img)}')"></i>${rank > 0 ? `<b>${rank}</b>` : ''}</div>` : ''}<div class="t">${esc(sp.name ?? key)}<small>技能 ${key}</small></div></div>`
      + `<div class="m"><span class="cd">${HOURGLASS}${cd}秒</span>${cost > 0 ? `<span class="mp">${DROP}${Math.round(cost)}</span>` : ''}</div><div class="sep"></div><div class="b">${paint(esc(body))}</div>`;
    this.root.classList.add('on'); this.slot = slot;
  }
  hide() { if (this.slot) { this.root.classList.remove('on'); this.slot = null; } }
}
