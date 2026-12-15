/**
 * 手机版 M1：是否启用触控层。
 * - 默认：主指针是粗指针（pointer: coarse），或有触点（maxTouchPoints > 0）且没有可悬停的主指针（hover: none）。
 *   带触屏的 Windows 笔记本主指针仍是鼠标（fine + hover），不会误开；纯手机 / 平板会开。
 * - URL 覆盖：?touch=1 强制开（桌面调试用），?touch=0 强制关。
 * 桌面版（不满足上面条件）什么都不挂：不加样式、不改 viewport、不建 DOM。
 */
export function wantTouchUi(search = location.search): boolean {
  const q = new URLSearchParams(search).get('touch');
  if (q === '1') return true; if (q === '0') return false;
  const mm = (s: string) => typeof matchMedia === 'function' && matchMedia(s).matches;
  return mm('(pointer: coarse)') || ((navigator.maxTouchPoints ?? 0) > 0 && mm('(hover: none)'));
}
