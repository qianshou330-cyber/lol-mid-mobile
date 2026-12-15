// 第 4 批：藏品页、碎片升级、大厅橙萃、穿上皮肤进对局。
// 用法：GAP_PORT=4234 npx tsx tools/shots/gap_store_skins.ts [输出目录]
import { mkdirSync } from 'node:fs';
import { open } from './gap_lib';

const OUT = process.argv[2] ?? '/workspace/share/aram3d/gaps/store';
const SHOTS = `${OUT}/screens`;
mkdirSync(SHOTS, { recursive: true });

const STARTER = ['Annie', 'Ashe', 'Garen', 'Lux', 'Teemo'];

async function click(rec: Awaited<ReturnType<typeof open>>, label: string) {
  const c = await rec.G(`G.flow.button(${JSON.stringify(label)})`);
  if (!c) throw new Error('找不到按钮 ' + label);
  await rec.p.mouse.move(c.x, c.y);
  await rec.hold(0.15);
  await rec.p.mouse.click(c.x, c.y);
  await rec.hold(0.1);
  await rec.flush();
}

const rec = await open('capture=1&fog=0&lobby=1', '/tmp/store_skins_frames');
await rec.hold(0.6);
const w = await rec.G(`G.flow.debugEnsureWallet({ be: 2000, oe: 2000, owned: ${JSON.stringify(STARTER)}, level: 5, xp: 0, firstWinAt: null, skinShards: [{ champ: 'Garen', skin: 10 }] })`);
if (!w || w.oe !== 2000) throw new Error('测试存档橙萃不对 ' + JSON.stringify(w));
await rec.hold(1.2);
await rec.snap(`${SHOTS}/08_lobby_oe.png`);
rec.cap('大厅顶栏同时显示橙色精萃和蓝色精萃', 2.2);
console.log('lobby wallet', { be: w.be, oe: w.oe, shards: w.skinShards });

rec.cap('商城皮肤页：只列在售皮肤，不能用蓝色精萃直接解锁', 2.8);
await click(rec, '商城');
await rec.hold(0.8);
await click(rec, '皮肤');
await rec.hold(1.0);
await rec.snap(`${SHOTS}/09_store_skins.png`);

await click(rec, '返回');
await rec.hold(0.5);
rec.cap('藏品页：盖伦有一块铁血帝皇碎片，可消耗橙萃升级', 3);
await rec.G(`G.flow.debugOpenCollection('Garen')`);
await rec.flush();
await rec.hold(1.0);
await rec.snap(`${SHOTS}/10_collection_garen.png`);

await rec.G(`G.flow.debugCollectionConfirm('upgrade', 'Garen', 10)`);
await rec.flush();
await rec.hold(0.8);
await rec.snap(`${SHOTS}/11_upgrade_confirm.png`);
rec.cap('确认用 450 橙色精萃把碎片升级成皮肤（975-300 的规则对 750 皮是 450）', 2.8);

const up = await rec.G(`G.flow.debugUpgradeShard('Garen', 10)`);
if (!up?.ok) throw new Error('升级失败 ' + JSON.stringify(up));
await rec.flush();
await rec.hold(1.0);
const data = await rec.G(`(function(){ const raw = localStorage.getItem('aram3d.wallet.v1'); return raw ? JSON.parse(raw) : null; })()`);
console.log('after upgrade', { up, oe: data?.oe, skins: data?.skins, selected: data?.selected, shards: data?.skinShards });
if (!data || data.oe !== 1550) throw new Error('升级后橙萃应为 1550，实际 ' + data?.oe);
if (!data.skins?.Garen?.includes(10)) throw new Error('未写入已拥有皮肤 ' + JSON.stringify(data.skins));
if (data.selected?.Garen !== 10) throw new Error('未自动选用 ' + JSON.stringify(data.selected));
await rec.snap(`${SHOTS}/12_upgraded.png`);
rec.cap('升级成功：皮肤已解锁并自动选用，余额扣除 450', 2.2);

await click(rec, '返回');
await rec.hold(0.6);
rec.cap('带着已选用的铁血帝皇皮肤进入对局', 2.5);
console.log('starting game as Garen…');
await rec.p.evaluate(() => (window as any).__game.pick('Garen'), { timeout: 600000 });
await rec.p.waitForFunction(() => (window as any).__game?.player, { timeout: 600000 });
await rec.flush();
const pinfo = await rec.G(`({ id: G.player?.def?.id, key: G.player?.def?.key, name: G.player?.name, x: G.player?.x, z: G.player?.z, team: G.player?.team })`);
console.log('player', pinfo);
await rec.G(`G.lookAt(G.player.x, G.player.z); G.cam.dist = 900; G.cam.pitch = 0.7;`);
await rec.G(`G.ff(1)`);
await rec.flush();
await rec.hold(2.5);
await rec.snap(`${SHOTS}/13_ingame_garen10.png`);
rec.cap('对局里玩家英雄穿上已选皮肤（只改自己，其他单位不变）', 3);

const fin = await rec.finish(`${OUT}/store_skins.mp4`, true);
console.log('done', fin?.frames, 'mix', fin?.mix);
await rec.b.close();
