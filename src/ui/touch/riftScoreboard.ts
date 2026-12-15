/**
 * 峡谷局内计分板（DOM，挂在 mobileHud 的 .mh-sb 上，只在 #tc-root.map11 加 .rift-sb 类时生效；大乱斗 / 桌面不走这里）。
 * gap/wr_ui batch3：按 Wild Rift 参考图 Interface In Game scoreboard.png 1:1 重排（3840×2160 按画布高等比缩放、横向以中线对齐：
 * 参考坐标 v（参考图左缘起，393 高下的 CSS 像素）→ 画布 x = W/2 + (v − 349.3)·k，k = H/393）。
 *   面板：y 36.4–356 一整条深色底（上下各一道暗金线），顶上 36px 让出给局内顶栏（参考图里顶栏露在计分板上方）
 *   表头：两枚队徽 +「我方击杀 VS 敌方击杀」（VS 在 v 331.8）、右上 ✕（v 680）；表头下沿一道细亮线 y 75
 *   两列各 5 行（行顶 85 + 53.5·i，行高 47）：左缘 2.5px 队色条、召唤师技能（参考图 2 技能 + 2 符文；本作没有符文 → 只放技能那一列）、
 *   头像 34px + 等级圆标（阵亡灰掉 + 红色复活倒计时）、名字（玩家名 / 「英雄名（电脑）」）+ 第二行英雄名、K/D/A、金币（右对齐）、6 格装备 + 饰品；
 *   敌方列行末一枚米色小喇叭（参考图只有敌方列有；本作没有语音 → 只画外观，点它和点面板别处一样是关闭）
 *   右侧标签栏 4 格（总览 / 数据 / 英雄 / 其它，/ref/pages/sb/tab_*.png）：只有第一格是真的（高亮），其余三格本作没有对应统计 → 只画外观
 *   跳过：头像右下在线绿点、符文、装备格右上的强化标记
 * 数据只读 world（Unit 字段、summoners.slots、wards.states.get —— 不调 trinketState，免得给没建的单位插表项）；玩家名只读 localStorage（不调 front.guestName，不碰随机数）。
 * 点面板任意处关闭（沿用原来的 tap(this.sb)）。缺裁图 → 背景图加载失败只是不显示，不出白块。
 */
import type { World, Unit } from '../../game/sim/world';
import { summonerIcon } from '../summonerBar';
import { TRINKET_ID } from '../wardHud';
import { cham } from './wrPolish3'; // polish3：计分板 1:1 精修（阵营渐变行 + 切角 + 金属格）

const REF = '/ref/pages/sb/';
const S = '#tc-root .mh-sb.rift-sb';
export const RIFT_SB_CSS = `
${S}{z-index:25;background:none;border:none;border-radius:0;box-shadow:none;padding:0;font-family:inherit;color:#e8e4da}
${S} .rs-in{position:absolute;inset:0}
${S} .rs-bg{position:absolute;left:0;right:0;background:rgba(14,18,20,.9);border-top:1px solid #57503a;border-bottom:1px solid #4a4330;box-sizing:border-box}
${S} .rs-hl{position:absolute;left:0;right:0;height:1px;background:rgba(150,150,140,.28)}
${S} .rs-ab{position:absolute;white-space:nowrap;line-height:1}
${S} .rs-em{position:absolute;background:center/contain no-repeat}
${S} .rs-sc{font-weight:700;letter-spacing:.2px}
${S} .rs-x{position:absolute;display:flex;align-items:center;justify-content:center}
${S} .rs-x svg{width:100%;height:100%}
${S} .rs-tabs{position:absolute;border-left:1px solid rgba(120,106,70,.55);box-sizing:border-box}
${S} .rs-tab{position:absolute;left:0;right:0;background:center/var(--ti) no-repeat;opacity:.45}
${S} .rs-tab.on{opacity:1;background-color:rgba(60,60,52,.75);box-shadow:inset 1.5px 0 0 #8a7a50}
${S} .rs-row{position:absolute;overflow:visible}
${S} .rs-row>*{position:absolute}
${S} .rs-bar{left:0;top:0;bottom:0}
${S} .rs-sp{border-radius:50%;background:#0a0e12 center/cover no-repeat;box-shadow:0 0 0 .5px rgba(0,0,0,.6)}
${S} .rs-av{border-radius:50%;background:#0a1018 center/cover no-repeat;box-sizing:border-box}
${S} .rs-av.dead{filter:grayscale(1) brightness(.55)}
${S} .rs-lv{border-radius:50%;background:#0b0f12;border:1px solid #6a6f72;box-sizing:border-box;color:#fff;text-align:center;font-weight:700}
${S} .rs-rs{display:flex;align-items:center;justify-content:center;color:#ff3a30;font-weight:700;text-shadow:0 0 3px #000}
${S} .rs-nm{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.1}
${S} .rs-sub{color:#9aa0a4;white-space:nowrap;overflow:hidden;line-height:1.1}
${S} .rs-kda{font-weight:700;color:#f2f2ee;line-height:1}
${S} .rs-g{font-weight:700;color:#dcb45a;text-align:right;line-height:1}
${S} .rs-it{border:1px solid #6e5f3c;background:rgba(0,0,0,.35) center/cover no-repeat;box-sizing:border-box}
${S} .rs-it.tk{border-radius:50%}
${S} .rs-mu{border-radius:50%;background:#ccbd95;display:flex;align-items:center;justify-content:center}
${S} .rs-mu svg{width:62%;height:62%}
`
/* polish3：1:1 精修 —— 面板 = 深海蓝半透明渐变 + 上下金线（中间亮）+ 表头队色光晕；行 = 阵营渐变底（我方湛蓝冷调 / 敌方暗红暖调，通透不死黑）+ 切角 + 顶部 1px 高光 + 队色左条；
   自己那行 = 更亮的蓝 + 金框（outline）+ 金色左条 + 左侧暖光；装备格 = 暗金外框 + 亮金内描边，饰品格银边；比分 = 队色渐变粗字；右侧标签 = 选中暖金底 + 金色左条 */ + `
${S} .rs-bg{background:linear-gradient(180deg,rgba(14,26,40,.92),rgba(8,14,22,.9) 60%,rgba(10,18,28,.92));border-top:1px solid #8a7444;border-bottom:1px solid #6e5a32}
${S} .rs-bg:before,${S} .rs-bg:after{content:"";position:absolute;left:8%;right:8%;height:1px;background:linear-gradient(90deg,transparent,#fff0c0 50%,transparent)}
${S} .rs-bg:before{top:-1px}${S} .rs-bg:after{bottom:-1px;opacity:.7}
${S} .rs-glw{position:absolute;pointer-events:none}
${S} .rs-hl{background:linear-gradient(90deg,transparent,rgba(200,170,110,.55) 30%,rgba(255,240,192,.7) 50%,rgba(200,170,110,.55) 70%,transparent)}
${S} .rs-sc{font-size:1.15em;font-weight:900;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}
${S} .rs-sc.b{background-image:linear-gradient(180deg,#e8f8ff,#5ab8f0 55%,#2a7ec0)}${S} .rs-sc.r{background-image:linear-gradient(180deg,#ffe8e0,#f06a50 55%,#b8382a)}
${S} .rs-row{clip-path:${cham(5)}}
${S} .rs-row:before{content:"";position:absolute;left:0;right:0;top:0;height:1px;background:linear-gradient(90deg,rgba(200,230,255,.28),rgba(200,230,255,.04) 70%)}
${S} .rs-row.en:before{background:linear-gradient(90deg,rgba(255,200,190,.22),rgba(255,200,190,.03) 70%)}
${S} .rs-row.me{outline:1.5px solid #e8c878;outline-offset:-1.5px}
${S} .rs-row.me:after{content:"";position:absolute;left:0;top:0;bottom:0;width:40%;background:linear-gradient(90deg,rgba(255,214,120,.16),transparent);pointer-events:none}
${S} .rs-it{border:1px solid #7a6638;outline:1px solid rgba(255,226,160,.18);outline-offset:-2px;background-color:rgba(4,8,12,.55)}
${S} .rs-it.tk{border-color:#9aa4ae;outline-color:rgba(230,240,250,.18)}
${S} .rs-lv{background:linear-gradient(#1c2834,#0a0f14);border-color:#c8aa6e}
${S} .rs-g{color:#f0c870}
${S} .rs-tabs{border-left:1px solid rgba(200,170,110,.5);background:linear-gradient(90deg,rgba(10,16,24,.5),rgba(16,24,34,.35))}
${S} .rs-tab{background-image:var(--tu)}
${S} .rs-tab.on{background-color:transparent;box-shadow:none;background-image:var(--tu),radial-gradient(ellipse 90% 70% at 0% 50%,rgba(240,200,110,.3),transparent 75%),linear-gradient(90deg,rgba(80,70,48,.55),rgba(40,40,36,.3));background-size:var(--ti),100% 100%,100% 100%;background-position:center}
${S} .rs-tab.on:before{content:"";position:absolute;left:0;top:6%;bottom:6%;width:2px;background:linear-gradient(transparent,#fff0c0 30%,#e0b860 70%,transparent)}
${S} .rs-tab:after{content:"";position:absolute;left:18%;right:18%;bottom:-2px;height:1px;background:rgba(200,170,110,.25)}
` /* pixel_fix_v3 P1-4：面板透明度降到约 55%（透出背后局内画面）；行去切角 / 金框 / 顶部高光，改 1px 细分隔线 */ + `
${S} .rs-bg{background:rgba(8,12,16,.84);border-top:1px solid rgba(138,116,68,.6);border-bottom:1px solid rgba(110,90,50,.5)}
${S} .rs-bg:before,${S} .rs-bg:after{display:none}
${S} .rs-row{clip-path:none;border-bottom:1px solid rgba(160,170,180,.16)}
${S} .rs-row:before{display:none}
${S} .rs-row.me{outline:none}
${S} .rs-row.me:after{display:none}
${S} .rs-glw{display:none}
`;
let styled = false;
function ensureStyle() { if (styled) return; styled = true; const st = document.createElement('style'); st.textContent = RIFT_SB_CSS; document.head.appendChild(st); }
const MU = '<svg viewBox="0 0 10 10"><path d="M7 1.5L2.5 5L7 8.5Z" fill="#1c1a16"/></svg>';
const XS = '<svg viewBox="0 0 16 16"><path d="M2.5 2.5L13.5 13.5M13.5 2.5L2.5 13.5" stroke="#e6e1d2" stroke-width="1.9" stroke-linecap="round"/></svg>';
const bgi = (u: string) => (u ? `background-image:url('${u}');` : '');
function myName(): string { try { return localStorage.getItem('aram3d.guestName') ?? ''; } catch { return ''; } }
/** 安全区 s（左 / 右 / 上 / 下内边距，这里只用来兜底窄屏）+ 面板尺寸 W×H（CSS 像素） */
export function riftScoreboardHtml(W: World, P: Unit, icon: (id: string) => string, s: { l: number; r: number; t: number; b: number }, PW: number, PH: number) {
  ensureStyle();
  const k = PH / 393, ox = Math.max(s.l - 1.7 * k, PW / 2 - 349.3 * k); // 参考图左缘在画布上的位置（窄屏时不让内容进安全区）
  const X = (v: number) => +(ox + v * k).toFixed(1), Y = (y: number) => +(y * k).toFixed(1), L = (v: number) => +(v * k).toFixed(1);
  const box = (x: number, y: number, w: number, h: number) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px;`;
  const ab = (x: number, y: number, fs: number, extra = '') => `<span class="rs-ab" style="left:${x}px;top:${y}px;font-size:${L(fs)}px;${extra}">`;
  const blueTeam = P.team === 100;
  const mine = [...W.champions(P.team)].sort((a, b) => (a === P ? -1 : b === P ? 1 : 0)) /* 参考图：自己排本队第一行 */, them = W.champions(blueTeam ? 200 : 100);
  const kills = (cs: Unit[]) => cs.reduce((n, c) => n + c.k, 0);
  const me = myName();
  const BLUE = { bar: '#3f86c4', ring: '#4c92c6', name: '#5aaae6' }, RED = { bar: '#a83a36', ring: '#c4463e', name: '#e8584e' };
  const row = (c: Unit, x0: number, y0: number, enemy: boolean) => {
    const T = enemy ? RED : BLUE, r = (v: number, y: number, w: number, h: number, cls: string, st = '', inner = '') => `<div class="${cls}" style="${box(L(v), L(y), L(w), L(h))}${st}">${inner}</div>`;
    const sp = (W.summoners?.slots(c) ?? []).slice(0, 2).map((x, i) => r(9.5, 8 + i * 14, 12.5, 12.5, 'rs-sp', bgi(summonerIcon(x, c)))).join('');
    const tid = TRINKET_ID[W.wards?.states.get(c)?.slot ?? ''] ?? '';
    const its = Array.from({ length: 6 }, (_, i) => r(183 + i * 17, 21.4, 15, 15, 'rs-it', bgi(c.items[i] ? icon(c.items[i]) : ''))).join('') + r(183 + 6 * 17, 21.4, 15, 15, 'rs-it tk', bgi(tid ? icon(tid) : ''));
    const dead = !c.alive, nm = c === P ? (me || c.name) : `${c.name}（电脑）`;
    const g = Math.round(c.goldEarned).toLocaleString('en-US');
    const cw = enemy ? 328.5 : 316.6;
    // polish3：阵营渐变底（自己 = 亮湛蓝、我方 = 湛蓝冷调、敌方 = 暗红暖调）+ me / en 类（金框 / 暖光 / 顶部高光色）
    // pixel_fix_v3 P1-4：原版每行 = 无框暗透明行（行间细分隔线），不再是阵营色粗边色块；自己那行只略亮一档
    const bgRow = c === P ? 'rgba(40,52,64,.55)' : 'rgba(12,18,24,.38)';
    return `<div class="rs-row${c === P ? ' me' : ''}${enemy ? ' en' : ''}" style="${box(X(x0), Y(y0), L(cw), L(47))}background:${bgRow}">`
      + r(0, 0, c === P ? 3 : 2.5, 47, 'rs-bar', `background:${c === P ? 'linear-gradient(#fff0c0,#c8a25a)' : T.bar};`) + sp
      + r(40, 4.3, 34, 34, `rs-av${dead ? ' dead' : ''}`, `${bgi(c.def?.dd.icon ?? '')}border:${L(1.6)}px solid ${T.ring};`)
      + r(39.5, 27.5, 12.4, 12.4, 'rs-lv', `font-size:${L(7.5)}px;line-height:${L(10.4)}px;`, String(c.level))
      + (dead ? r(40, 4.3, 34, 34, 'rs-rs', `font-size:${L(15)}px;`, String(Math.max(0, Math.ceil(c.respawnAt - W.time)))) : '')
      + r(80.6, 3.4, 98, 14, 'rs-nm', `font-size:${L(11.5)}px;color:${T.name};`, nm)
      + r(80.6, 21, 98, 13, 'rs-sub', `font-size:${L(10)}px;`, c.name)
      + r(183, 4.6, 70, 13, 'rs-kda', `font-size:${L(12)}px;`, `${c.k}/${c.d}/${c.a}`)
      + r(241.6, 4.6, 60, 13, 'rs-g', `font-size:${L(12)}px;`, g) + its
      + (enemy ? r(309.2, 24, 12, 12, 'rs-mu', '', MU) : '') + `</div>`;
  };
  const rows = (cs: Unit[], x0: number, enemy: boolean) => cs.slice(0, 5).map((c, i) => row(c, x0, 85 + i * 53.5, enemy)).join('');
  const tabs = ['tab_trophy', 'tab_stats', 'tab_champ', 'tab_misc'].map((t, i) => `<div class="rs-tab${i ? '' : ' on'}" style="top:${L(i * 70)}px;height:${L(66)}px;--ti:${L(19)}px;--tu:url('${REF}${t}.png')"></div>`).join('');
  const vs = 331.8;
  return `<div class="rs-in"><div class="rs-bg" style="top:${Y(36.4)}px;height:${Y(356.4) - Y(36.4)}px"></div><div class="rs-hl" style="top:${Y(75)}px"></div>`
    + `<div class="rs-glw" style="${box(X(150), Y(37), L(180), L(38))}background:radial-gradient(ellipse 50% 70% at 50% 0%,rgba(70,160,240,.28),transparent 75%)"></div><div class="rs-glw" style="${box(X(330), Y(37), L(180), L(38))}background:radial-gradient(ellipse 50% 70% at 50% 0%,rgba(240,90,70,.24),transparent 75%)"></div>` // polish3：表头两队色光晕
    + `<span class="rs-em" style="${box(X(244.6), Y(48.6), L(15.5), L(16))}background-image:url('${REF}${blueTeam ? 'team_blue' : 'team_gold'}.png')"></span>`
    + `<span class="rs-em" style="${box(X(263.3), Y(48.6), L(17), L(16))}background-image:url('${REF}${blueTeam ? 'team_gold' : 'team_blue'}.png')"></span>`
    + ab(X(vs - 18.5), Y(50), 15, `transform:translateX(-100%);color:#3fa2e6`) + `<b class="rs-sc b">${kills(mine)}</b></span>`
    + ab(X(vs), Y(51.4), 13, `transform:translateX(-50%);color:#8c8c88;font-weight:700`) + `VS</span>`
    + ab(X(vs + 20.5), Y(50), 15, `color:#e8543a`) + `<b class="rs-sc r">${kills(them)}</b></span>`
    + `<div class="rs-x" style="${box(X(674), Y(49), L(13), L(13))}">${XS}</div>`
    + `<div class="rs-tabs" style="${box(X(661.9), Y(75.4), L(32.4), Y(356) - Y(75.4))}">${tabs}</div>`
    + rows(mine, 1.7, false) + rows(them, 330.8, true) + `</div>`;
}
