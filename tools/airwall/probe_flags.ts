import { loadRaw, loadGame } from './nav_load';
for (const [map, f] of [['map11', 'aipath'], ['map11', 'aipath_srx_2'], ['map12', 'aipath']]) {
  const r = loadRaw(map, f); const g = loadGame(map);
  const hist: Record<number, number> = {}; for (const v of r.flags) hist[v] = (hist[v] ?? 0) + 1;
  const bits: number[] = Array(16).fill(0); for (const v of r.flags) for (let b = 0; b < 16; b++) if (v & (1 << b)) bits[b]++;
  let diffFlags = 0, diffWall = 0, diffH = 0; for (let i = 0; i < r.flags.length; i++) { if (r.flags[i] !== g.flags[i]) diffFlags++; if ((r.flags[i] & 2) !== (g.flags[i] & 2)) diffWall++; if (Math.abs(r.heights[i] - g.heights[i]) > 1e-3) diffH++; }
  console.log(map, f, 'ver', r.version, 'min', r.min.map(v => +v.toFixed(2)), 'max', r.max.map(v => +v.toFixed(2)), 'cell', r.cellSize, r.width, 'x', r.height);
  console.log('  game hdr', g.h.min.map((v: number) => +v.toFixed(2)), g.h.cellSize, g.h.width, g.h.height, 'sameDims', g.h.width === r.width && g.h.height === r.height);
  console.log('  bits', bits.map((c, b) => c ? `b${b}(${1 << b}):${c}` : '').filter(Boolean).join(' '));
  console.log('  top flags', Object.entries(hist).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${v}`).join(' '));
  console.log('  diff vs game: flags', diffFlags, 'wallbit', diffWall, 'height', diffH);
}
