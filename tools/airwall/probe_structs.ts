import { makeWorld } from './world_kit';
for (const map of ['map11', 'map12'] as const) {
  const { w, nav } = makeWorld(map);
  console.log(map, 'classic', w.classic, 'jungle', !!w.jungle, 'units', w.units.length);
  const S = w.units.filter(u => u.isStructure);
  for (const s of S) { const i = nav.idx(...nav.cellOf(s.x, s.z)); let wallN = 0, tot = 0; for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const j = nav.idx(...nav.cellOf(s.x + dx * 50, s.z + dz * 50)); tot++; if (j >= 0 && nav.flags[j] & 2) wallN++; }
    console.log(' ', s.kind, s.sub, s.team, s.laneName ?? '', Math.round(s.x), Math.round(s.z), 'r', s.radius, 'flag', nav.flags[i], 'wall7x7', wallN + '/' + tot); }
}
