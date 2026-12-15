// r3 摧塔 P1：塔镀层碎裂（'plate'）/ 镀层脱落（'plateFall'）时，不再生成程序画的金/白碎片（riftObjFx 旧 burst()：BoxGeometry 44×60×8，金 0xf2c14e / 亮金 0xffe08a）。
// 原版的对应表现（PreSeason_Palisade_Pip / SRU_*Turret1_break*）本机贴图和动画缺失，没法播，所以是「去掉」而不是「替换」。依据见 gaps/r3_turret_debris/README.md。
// node 里跑，不开浏览器。运行：npx tsx tools/vfx/turretDebrisRemoved.test.ts（有一条检查不过就 exit 1）
import * as THREE from 'three';
import { RiftObjFx } from '../../src/render/riftObjFx';

const scene = new THREE.Scene();
const fx = new RiftObjFx(scene, (x, y, z) => new THREE.Vector3(-x, y, z), () => 0, () => 100);
const turrets = Array.from({ length: 4 }, (_, i) => ({ id: 100 + i, kind: 'turret', sub: 'outer', team: i < 2 ? 100 : 200, alive: true, x: i * 500, z: 0, radius: 88, ai: { plates: 5, bulwark: 1 } }));
const W: any = { classic: true, time: 0, units: turrets };
const meshes = () => { const a: THREE.Mesh[] = []; scene.traverse(o => { if ((o as THREE.Mesh).isMesh) a.push(o as THREE.Mesh); }); return a; };
const boxes = () => meshes().filter(m => m.geometry.type === 'BoxGeometry');

const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail: string) => { results.push({ name, ok, detail }); };

fx.update(W); // 建塔上的镀片
const base = meshes().length; check('基线：建完镀片后没有 BoxGeometry', boxes().length === 0, 'box=' + boxes().length);

// 事件 1：打掉一块镀片（旧版发 12 片）
turrets[0].ai.plates = 4; fx.onEvent({ t: 'plate', u: turrets[0], left: 4 } as any, W);
check("'plate' 事件后不生成碎片网格", boxes().length === 0 && meshes().length === base, `box=${boxes().length} meshes=${meshes().length} 基线=${base}`);

// 事件 2：14:00 全部镀层脱落（旧版每座塔 18 片）
for (const u of turrets) u.ai.plates = 0; fx.onEvent({ t: 'plateFall', us: turrets } as any, W);
check("'plateFall' 事件后不生成碎片网格", boxes().length === 0 && meshes().length === base, `box=${boxes().length} meshes=${meshes().length} 基线=${base}`);

// 步进 40 帧（旧版碎片 1.1 秒落地）期间也不出现
let maxBox = 0, maxMesh = 0;
for (let f = 0; f < 40; f++) { W.time += 0.05; fx.update(W); maxBox = Math.max(maxBox, boxes().length); maxMesh = Math.max(maxMesh, meshes().length); }
check('步进 40 帧期间任何时刻都没有 BoxGeometry / 多余网格', maxBox === 0 && maxMesh <= base, `maxBox=${maxBox} maxMesh=${maxMesh} 基线=${base}`);

// 塔摧毁：镀片刚碎、塔紧接着死亡（摧塔当帧的真实顺序），死亡后那一帧场景里也没有 BoxGeometry
turrets[1].ai.plates = 3; fx.onEvent({ t: 'plate', u: turrets[1], left: 3 } as any, W); turrets[1].alive = false; W.time += 0.05; fx.update(W);
check('塔镀片碎裂后紧接着摧毁，那一帧场景里没有 BoxGeometry', boxes().length === 0, 'box=' + boxes().length);

// 材质缓存里不再有碎片材质；统计里不再有 shards 字段；note 日志照常记（plate / plateFall）
const mats: Map<string, unknown> = (fx as any).mats;
check("材质缓存里没有 'shard' / 'shardHi'", !mats.has('shard') && !mats.has('shardHi'), 'keys=' + [...mats.keys()].filter(k => !k.startsWith('bulwark')).join(','));
const st: any = fx.stats();
check('stats() 没有 shards 字段', !('shards' in st), 'keys=' + Object.keys(st).join(','));
check("事件日志仍记录 plate / plateFall", fx.log.some(l => l.ev === 'plate' && l.n === 4) && fx.log.some(l => l.ev === 'plateFall' && l.n === 4), JSON.stringify(fx.log.map(l => l.ev + ':' + l.n)));

// 非 classic（大乱斗）：onEvent 直接返回，不加任何东西
const fx2 = new RiftObjFx(new THREE.Scene(), (x, y, z) => new THREE.Vector3(-x, y, z), () => 0, () => 100);
fx2.onEvent({ t: 'plate', u: turrets[2], left: 1 } as any, { classic: false, time: 0, units: [] } as any);
check('大乱斗（classic=false）事件无任何表现', (fx2 as any).root === null, 'root=' + (fx2 as any).root);

fx.clear();
check('clear() 之后场景为空', scene.children.length === 0, 'children=' + scene.children.length);

let fail = 0;
for (const r of results) { console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + '  [' + r.detail + ']'); if (!r.ok) fail++; }
console.log(`turretDebrisRemoved: ${results.length - fail} 条通过 / ${fail} 条失败 / 共 ${results.length} 条`);
process.exit(fail ? 1 : 0);
