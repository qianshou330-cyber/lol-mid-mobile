/**
 * 审查 P1-8（audit_4_perf.md）：WebGL 上下文丢失 / 恢复。
 *  - webglcontextlost：preventDefault（允许浏览器之后恢复），置 lost，回调里给提示；主循环看到 lost 只排下一帧、不渲染不推进（gameApp loop）。
 *  - webglcontextrestored：最小代价恢复 = 整页重载（GPU 资源全部重建；three 自己的恢复只重建渲染器状态，本项目的贴图 / 离屏缓冲 / 特效缓存不会自动回来）。
 * 只影响渲染与主循环，不碰模拟。
 */
export interface GlContextState { readonly lost: boolean; lostAt: number; count: number }
export function watchGlContext(canvas: HTMLCanvasElement, onLost: () => void, onRestored: () => void = () => location.reload()): GlContextState {
  const st = { lost: false, lostAt: 0, count: 0 };
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); st.lost = true; st.lostAt = performance.now(); st.count++; console.warn('[gl] WebGL 上下文丢失，等待恢复'); try { onLost(); } catch (err) { console.warn(err); } }, false);
  canvas.addEventListener('webglcontextrestored', () => { console.warn('[gl] WebGL 上下文已恢复，重新加载页面'); onRestored(); }, false);
  return st;
}
