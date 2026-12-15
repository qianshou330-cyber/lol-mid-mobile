/**
 * 峡谷手机版 B3：地图分段下载进度条（loader.onMapProgress 接到界面）。
 * 只有 map.json 带 parts（峡谷上线包 / 本机分段测试）才会收到进度；现有大乱斗包走单文件 map.bin 不发进度 = 这条永远不出现。
 * 下载期间顶部居中显示「下载地图 xx% · a / b MB」（按安全区留边），同时把开局加载页（gameApp loadLabel）那行字换成同样的进度；下完自己收起。
 * 样式取手机 HUD 的深蓝底金边（mobileStyle.ts），尺寸非 wad 读数。
 */
const CSS = `#mlb{position:fixed;left:50%;top:calc(6px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:45;min-width:220px;padding:4px 10px 6px;box-sizing:border-box;
background:linear-gradient(180deg,rgba(10,20,40,.9),rgba(1,10,19,.9));border:1px solid rgba(200,170,110,.6);border-radius:6px;color:#f0e6d2;font:600 12px/16px system-ui,"PingFang SC","Microsoft YaHei",sans-serif;text-align:center;pointer-events:none}
#mlb .tr{margin-top:3px;height:6px;border-radius:3px;background:rgba(0,0,0,.7);border:1px solid rgba(200,170,110,.45);overflow:hidden}
#mlb .tr i{display:block;height:100%;width:0;background:linear-gradient(90deg,#0a96aa,#5fd3e6)}`;
const mb = (n: number) => (n / 1048576).toFixed(1);
export function mapProgressText(loaded: number, total: number) { return `下载地图 ${total > 0 ? Math.floor(100 * loaded / total) : 0}% · ${mb(loaded)} / ${mb(total)} MB`; }
export class MapLoadBar {
  private root: HTMLElement | null = null; private txt!: HTMLElement; private fill!: HTMLElement; private hideT = 0;
  /** 自测用：收到过的最后一次进度 */
  last: { loaded: number; total: number; n: number } = { loaded: 0, total: 0, n: 0 };
  constructor(private onText?: (s: string) => void) {}
  progress(loaded: number, total: number) {
    this.last = { loaded, total, n: this.last.n + 1 };
    if (!this.root) {
      const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
      this.root = document.createElement('div'); this.root.id = 'mlb'; this.txt = document.createElement('div'); const tr = document.createElement('div'); tr.className = 'tr'; this.fill = document.createElement('i');
      tr.appendChild(this.fill); this.root.append(this.txt, tr); document.body.appendChild(this.root);
    }
    const s = mapProgressText(loaded, total); this.txt.textContent = s; this.fill.style.width = `${total > 0 ? Math.min(100, 100 * loaded / total) : 0}%`; this.onText?.(s);
    clearTimeout(this.hideT); if (total > 0 && loaded >= total) this.hideT = window.setTimeout(() => { this.root?.remove(); this.root = null; }, 600);
  }
}
