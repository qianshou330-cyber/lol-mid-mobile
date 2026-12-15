import { CURSORS, CURSOR_URL, type CursorState } from './cursorDefs';

/**
 * 原版鼠标指针（gap #7）。默认用 CSS cursor（浏览器画，延迟最低）；?capture 录屏时浏览器截图里没有系统指针，改为在页面上自绘一张同样的贴图（pointer-events:none）。
 * ui.ts 在 pointermove 里会把 canvas.style.cursor 设成 pointer/default；本类的监听注册在它之后，同一事件里再覆盖成原版指针（不改 ui.ts）。
 */
export class GameCursor {
  state: CursorState = 'normal';
  private img: HTMLImageElement | null = null; private x = -100; private y = -100; private on = false;
  constructor(private canvas: HTMLCanvasElement, private dom = false) {
    for (const c of Object.values(CURSORS)) { const i = new Image(); i.src = CURSOR_URL(c.file); } // 预载，避免第一次切换闪默认箭头
    if (dom) {
      const i = this.img = document.createElement('img'); i.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:99999;display:none;image-rendering:auto';
      document.body.appendChild(i);
    }
    canvas.addEventListener('pointermove', e => { this.x = e.clientX; this.y = e.clientY; this.apply(); });
  }
  /** 局内才用原版指针；局外（大厅 / 选人）恢复浏览器默认 */
  enable(on: boolean) { this.on = on; this.apply(); }
  set(s: CursorState) { if (s !== this.state) { this.state = s; this.apply(); } }
  private apply() {
    const c = CURSORS[this.state];
    if (this.img) this.img.style.display = this.on ? 'block' : 'none';
    if (!this.on) { if (this.canvas.style.cursor.startsWith('url(') || this.canvas.style.cursor === 'none') this.canvas.style.cursor = 'default'; return; } // 局外交给 ui.ts（按钮手型）
    if (this.img) {
      this.canvas.style.cursor = 'none';
      if (!this.img.src.endsWith(CURSOR_URL(c.file))) this.img.src = CURSOR_URL(c.file);
      this.img.style.transform = `translate(${this.x - c.hot[0]}px, ${this.y - c.hot[1]}px)`;
    } else this.canvas.style.cursor = `url(${CURSOR_URL(c.file)}) ${c.hot[0]} ${c.hot[1]}, auto`;
  }
}
