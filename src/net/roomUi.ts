/**
 * 联机第 ③ 步：联机大厅 / 房间界面（HTML 浮层，叠在画布上；对局开始后隐藏）。
 * 打开链接 → 输名字 → 建房 / 从列表加入 / 输房号加入（或直接打开分享链接 ?room=12345）。不需要登录、没有房间密码。
 * 蓝方 1–5 个真人，其余位置和红方全部由电脑补位；房主点「开始」进入选英雄（沿用现有的随机选英雄界面）。
 */
import { listRooms, type Member, type RoomInfo } from './netClient';

// M2c：浮层按 env(safe-area-inset-*) 留边（刘海 / Home 条）；桌面 env() = 0，尺寸和原来一样
const CSS = `
.nr-root{position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);background:rgba(1,10,19,.72);font:14px/1.5 "Microsoft YaHei","PingFang SC",sans-serif;color:#a09b8c}
.nr-box{width:min(720px,94%);max-height:min(90vh,calc(100% - 8px));overflow:auto;background:linear-gradient(#0a1428,#010a13);border:1.5px solid #c8aa6e;box-shadow:0 0 40px #000;padding:22px 26px;box-sizing:border-box}
.nr-box h2{margin:0 0 4px;color:#f0e6d2;font-size:22px;font-weight:600;letter-spacing:1px}
.nr-sub{color:#7b7a72;font-size:12px;margin-bottom:14px}
.nr-row{display:flex;gap:10px;align-items:center;margin:8px 0;flex-wrap:wrap}
.nr-root input{background:#010a13;border:1px solid #785a28;color:#f0e6d2;padding:8px 10px;font-size:15px;outline:none;min-width:0}
.nr-root input:focus{border-color:#c8aa6e}
.nr-btn{background:#1e2328;border:1.5px solid #c8aa6e;color:#f0e6d2;padding:8px 18px;cursor:pointer;font-size:15px;user-select:none}
.nr-btn:hover{background:#2b3138}.nr-btn[disabled]{opacity:.4;cursor:default}
.nr-btn.gold{background:linear-gradient(#c8aa6e,#785a28);color:#010a13;font-weight:600}
.nr-list{border:1px solid #3c3c41;min-height:120px;max-height:300px;overflow:auto;margin-top:6px}
.nr-item{display:flex;gap:10px;align-items:center;padding:8px 10px;border-bottom:1px solid #1e2328}
.nr-item .t{flex:1;color:#f0e6d2}.nr-item .n{width:60px;text-align:right}.nr-item .s{width:70px;color:#7b7a72}
.nr-empty{padding:30px;text-align:center;color:#5b5a56}
.nr-seats{display:grid;grid-template-columns:1fr;gap:6px;margin:10px 0}
.nr-seat{display:flex;gap:10px;align-items:center;padding:8px 12px;border:1px solid #1e3a4a;background:rgba(10,150,170,.06)}
.nr-seat.me{border-color:#c8aa6e}.nr-seat .nm{flex:1;color:#f0e6d2}.nr-seat .tag{font-size:12px;color:#c8aa6e}.nr-seat.off .nm{color:#5b5a56}
.nr-seat.bot .nm{color:#5b5a56}
.nr-link{flex:1;font-size:13px;color:#cdbe91;word-break:break-all}
.nr-msg{min-height:20px;color:#e84057;font-size:13px}
.nr-mini{position:fixed;left:50%;top:calc(6px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:40;background:rgba(1,10,19,.8);border:1px solid #785a28;color:#cdbe91;font:12px "Microsoft YaHei",sans-serif;padding:3px 10px;pointer-events:none}
`;

export interface RoomUiHost {
  defaultName(): string;
  create(name: string): Promise<void>;
  join(code: string, name: string): Promise<void>;
  start(): void;
  leave(): void;
  close(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, html?: string) { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; parent?.appendChild(e); return e; }
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export class RoomUi {
  root: HTMLElement; private box: HTMLElement; private timer = 0; private mini: HTMLElement;
  view: 'off' | 'entry' | 'room' = 'off';
  constructor(private h: RoomUiHost) {
    if (!document.getElementById('nr-css')) { const st = el('style', ''); st.id = 'nr-css'; st.textContent = CSS; document.head.appendChild(st); }
    this.root = el('div', 'nr-root', document.body); this.root.style.display = 'none'; this.root.dataset.net = 'room';
    this.box = el('div', 'nr-box', this.root);
    this.mini = el('div', 'nr-mini', document.body); this.mini.style.display = 'none';
    // 浮层里的键盘输入不要漏给游戏（快捷键）
    for (const k of ['keydown', 'keyup', 'pointerdown', 'contextmenu', 'wheel'] as const) this.root.addEventListener(k, e => e.stopPropagation());
  }
  hide() { this.view = 'off'; this.root.style.display = 'none'; clearInterval(this.timer); }
  status(s: string) { this.mini.textContent = s; this.mini.style.display = s ? '' : 'none'; }
  private name(): string { const i = this.box.querySelector<HTMLInputElement>('#nr-name'); const v = (i?.value ?? '').trim().slice(0, 16); if (v) try { localStorage.setItem('aram3d.net.name', v); } catch { /* 忽略 */ } return v; }
  private msg(s: string) { const m = this.box.querySelector('.nr-msg'); if (m) m.textContent = s; }
  /** 大厅：名字 + 建房 + 房间列表 + 输房号加入 */
  showEntry(err = '', code = '') {
    this.view = 'entry'; this.root.style.display = ''; clearInterval(this.timer);
    let nm = ''; try { nm = localStorage.getItem('aram3d.net.name') ?? ''; } catch { /* 忽略 */ } nm ||= this.h.defaultName();
    this.box.innerHTML = '';
    el('h2', '', this.box, '联机 · 和朋友一起打电脑');
    el('div', 'nr-sub', this.box, '不用登录，没有密码。蓝方 1–5 个真人，空位和红方由电脑补位。把房间链接发给朋友，打开就能进。');
    const r1 = el('div', 'nr-row', this.box); el('span', '', r1, '你的名字');
    const ni = el('input', '', r1) as HTMLInputElement; ni.id = 'nr-name'; ni.maxLength = 16; ni.value = nm; ni.style.flex = '1';
    const cb = el('button', 'nr-btn gold', r1, '创建房间') as HTMLButtonElement; cb.id = 'nr-create';
    cb.onclick = async () => { const n = this.name(); if (!n) return this.msg('先输入名字'); cb.disabled = true; this.msg(''); try { await this.h.create(n); } catch (e) { this.msg('创建失败：' + (e as Error).message); cb.disabled = false; } };
    const r2 = el('div', 'nr-row', this.box); el('span', '', r2, '房号');
    const ci = el('input', '', r2) as HTMLInputElement; ci.id = 'nr-code'; ci.maxLength = 5; ci.placeholder = '5 位数字'; ci.value = code; ci.style.width = '110px'; ci.inputMode = 'numeric';
    const jb = el('button', 'nr-btn', r2, '加入') as HTMLButtonElement; jb.id = 'nr-join';
    jb.onclick = () => { const n = this.name(), c = ci.value.trim(); if (!n) return this.msg('先输入名字'); if (!/^\d{5}$/.test(c)) return this.msg('房号是 5 位数字'); void this.h.join(c, n); };
    el('span', '', r2).style.flex = '1';
    const back = el('button', 'nr-btn', r2, '返回') as HTMLButtonElement; back.onclick = () => { this.hide(); this.h.close(); };
    el('div', 'nr-msg', this.box, esc(err));
    const lh = el('div', 'nr-row', this.box); el('b', '', lh, '房间列表').style.color = '#f0e6d2'; el('span', 'nr-sub', lh, '（每 4 秒刷新）').style.margin = '0';
    const list = el('div', 'nr-list', this.box); list.id = 'nr-list';
    const refresh = async () => {
      let rooms: RoomInfo[] = []; try { rooms = await listRooms(); } catch { list.innerHTML = '<div class="nr-empty">房间列表暂时取不到（服务器没连上）</div>'; return; }
      if (this.view !== 'entry') return;
      list.innerHTML = rooms.length ? '' : '<div class="nr-empty">现在没有房间，创建一个吧</div>';
      for (const r of rooms) {
        const it = el('div', 'nr-item', list); it.dataset.code = r.code;
        el('span', 't', it, `${esc(r.title || r.code)} <span style="color:#7b7a72">#${r.code}</span>`);
        el('span', 'n', it, `${r.n}/${r.max}`); el('span', 's', it, r.stage === 'lobby' ? '等待中' : '对局中');
        const b = el('button', 'nr-btn', it, '加入') as HTMLButtonElement; b.disabled = r.stage !== 'lobby' || r.n >= r.max;
        b.onclick = () => { const n = this.name(); if (!n) return this.msg('先输入名字'); void this.h.join(r.code, n); };
      }
    };
    void refresh(); this.timer = window.setInterval(() => void refresh(), 4000);
  }
  /** 房间：成员 / 分享链接 / 开始 */
  showRoom(o: { code: string; title: string; me: string; host: string; members: Member[]; stage: string; err?: string }) {
    if (this.view !== 'room') { this.view = 'room'; this.root.style.display = ''; clearInterval(this.timer); }
    const isHost = o.me === o.host;
    this.box.innerHTML = '';
    el('h2', '', this.box, `${esc(o.title)} <span style="font-size:14px;color:#7b7a72">房号 ${o.code}</span>`);
    el('div', 'nr-sub', this.box, isHost ? '你是房主：人到齐后点「开始」进入选英雄。空位由电脑补位。' : '等待房主开始…');
    const link = `${location.origin}${location.pathname}?room=${o.code}`;
    const r = el('div', 'nr-row', this.box); el('span', '', r, '分享链接'); const l = el('span', 'nr-link', r, esc(link)); l.id = 'nr-link';
    const cp = el('button', 'nr-btn', r, '复制') as HTMLButtonElement; cp.onclick = () => { void navigator.clipboard?.writeText(link).then(() => (cp.textContent = '已复制')).catch(() => {}); };
    const seats = el('div', 'nr-seats', this.box);
    for (let s = 0; s < 5; s++) {
      const m = o.members.find(x => x.seat === s);
      const d = el('div', 'nr-seat' + (m?.cid === o.me ? ' me' : '') + (m && !m.online ? ' off' : '') + (m ? '' : ' bot'), seats); d.dataset.seat = String(s);
      el('span', '', d, `蓝方 ${s + 1}`).style.width = '60px';
      el('span', 'nm', d, m ? esc(m.name) + (m.cid === o.me ? '（你）' : '') : '电脑补位');
      el('span', 'tag', d, m ? (m.cid === o.host ? '房主' : m.online ? '' : '掉线') : '');
    }
    el('div', 'nr-sub', this.box, '红方：5 个电脑');
    const r2 = el('div', 'nr-row', this.box);
    const st = el('button', 'nr-btn gold', r2, '开始') as HTMLButtonElement; st.id = 'nr-start'; st.disabled = !isHost || o.stage !== 'lobby'; st.onclick = () => { st.disabled = true; this.h.start(); };
    el('span', '', r2).style.flex = '1';
    const lv = el('button', 'nr-btn', r2, '离开房间') as HTMLButtonElement; lv.onclick = () => this.h.leave();
    el('div', 'nr-msg', this.box, esc(o.err ?? ''));
  }
}
