// M5 英雄技能特效对照场景（m5_skill_vfx.ts 用）：只在页面里钉住单位、直接调 tryCast，不改模拟代码。
// 模拟的 Math.random 与渲染层隔离（旧特效的精灵粒子会用 Math.random）：W.step / tryCast 期间换成独立的种子 LCG，
// 这样 ?fx=old 与新特效两次录制的模拟逐帧相同（同一 ?seed=）。
export const SETUP = (champ: string, foeDist: number) => `(async () => {
  const W = G.world; const SP = await import('/src/game/sim/spells.ts'); G.__SP = SP;
  let s = 777; const simRand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  G.__sim = f => { const r = Math.random; Math.random = simRand; try { return f(); } finally { Math.random = r; } };
  const me = G.player; const a = W.nexus[100], b = W.nexus[200];
  const cx = a.x * 0.5 + b.x * 0.5, cz = a.z * 0.5 + b.z * 0.5; const ang = Math.atan2(b.z - a.z, b.x - a.x);
  const at = (d, side) => [cx + Math.cos(ang) * d - Math.sin(ang) * side, cz + Math.sin(ang) * d + Math.cos(ang) * side];
  const champs = W.units.filter(u => u.kind === 'champion');
  const foe = champs.find(u => u.team === 200), ally = champs.find(u => u.team === 100 && u !== me);
  const pins = []; const pin = (u, p, hp = true) => pins.push({ u, x: p[0], z: p[1], hp });
  champs.forEach((u, i) => { if (u === me) return; if (u === foe) pin(u, at(${foeDist} - 250, 0)); else if (u === ally) pin(u, at(-250, -260)); else pin(u, u.team === 100 ? [a.x, a.z] : [b.x, b.z]); });
  G.__pins = pins; G.__foe = foe; G.__ally = ally; G.__home = at(-250, 0);
  me.x = me.px = G.__home[0]; me.z = me.pz = G.__home[1];
  const st = W.step.bind(W);
  W.step = (dt, th) => G.__sim(() => { st(dt, th); for (const q of pins) { if (!q.u.alive) continue; q.u.x = q.x; q.u.z = q.z; q.u.path = []; q.u.dest = null; q.u.target = null; q.u.windup = null; q.u.castLock = Math.max(q.u.castLock, 0.2); if (q.hp) q.u.hp = q.u.maxHp; } W.units.forEach(u => { if (u.kind === 'minion' && u.alive) W.kill(u, null); }); });
  for (const q of pins) { q.u.x = q.u.px = q.x; q.u.z = q.u.pz = q.z; }
  me.spells.forEach((sp, i) => { sp.rank = i === 3 ? 3 : 5; }); me.level = 18;
  G.__face = () => { me.face = Math.atan2(foe.x - me.x, foe.z - me.z); };
  G.__cast = (slot, tx, tz, unit) => G.__sim(() => { const i = 'QWER'.indexOf(slot); me.spells[i].cd = 0; me.mp = me.maxMp; me.castLock = 0; return SP.tryCast(W, me, slot, { x: tx ?? foe.x, z: tz ?? foe.z, unit: unit === undefined ? foe : unit }); });
  G.__atk = on => G.__sim(() => on ? W.cmdAttack(me, foe) : W.cmdStop(me));
  G.__home2 = () => { W.cmdStop(me); me.x = me.px = G.__home[0]; me.z = me.pz = G.__home[1]; me.path = []; me.dest = null; me.dash = null; G.__face(); };
  const D = await import('/src/game/sim/data.ts'); G.__SPELLS = D.SPELLS;
  G.__face();
  const m = at(${foeDist} / 2 - 250, 0); G.cam.locked = false; G.cam.dist = 1500; G.lookAt(m[0], m[1] - 60);
  return { champ: '${champ}', me: me.name, foe: foe.name, ally: ally?.name, t: W.time };
})()`;
/** 每个演示段：名字、时长、开始时执行的页面脚本 */
export type Seg = { id: string; label: string; sec: number; at: string; mid?: { t: number; js: string }[]; /** 关键帧：相对段起点的秒数（对准特效峰值；不写则合成时用 25%/45%/70%） */ keys?: number[] };
export const SEGS: Record<string, Seg[]> = {
  Lux: [
    { id: 'BA', label: '拉克丝 普攻（弹道 Lux_BA_mis / 命中 Lux_BA_tar）', sec: 3, keys: [0.7, 1.0, 2.2], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '拉克丝 Q 光之束缚（Lux_Q_cas / Lux_Q_mis / 禁锢 Lux_Q_tar）', sec: 3.2, keys: [0.3, 0.7, 1.3], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '拉克丝 W 曲光屏障（Lux_W_mis 去/回程 · 护盾 Lux_W_tar_shield）', sec: 3.4, keys: [0.35, 0.8, 1.15], at: 'G.__home2(); G.__cast("W", G.__ally.x, G.__ally.z, null)' },
    { id: 'E', label: '拉克丝 E 透光奇点（Lux_E_mis / Lux_E_tar_aoe_green / Lux_E_tar_nova）再按引爆', sec: 3.4, keys: [0.5, 1.3, 2.15], at: 'G.__home2(); G.__cast("E"); G.__ex = [G.__foe.x, G.__foe.z]', mid: [{ t: 2.0, js: 'G.__cast("E")' }] },
    { id: 'R', label: '拉克丝 R 终极闪光（Lux_R_cas / Lux_R_mis_beam / Lux_R_tar）', sec: 3.4, keys: [0.5, 1.00, 1.10], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '拉克丝 被动 光芒四射（Q 命中挂 Lux_P_debuff，普攻引爆 Lux_P_tar）', sec: 3.6, keys: [0.7, 1.85, 2.05], at: 'G.__home2(); G.__cast("Q")', mid: [{ t: 1.0, js: 'G.__atk(true)' }, { t: 3.2, js: 'G.__atk(false)' }] },
  ],
  Yasuo: [
    { id: 'BA', label: '亚索 普攻（刀光 Yasuo_BA_trail_1 / 命中 Yasuo_BA_hit_tar_01）', sec: 3, keys: [0.6, 0.85, 2.05], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '亚索 Q 斩钢闪（Yasuo_Q_WindStrike / Yasuo_Q_hit_tar）', sec: 2.4, keys: [0.15, 0.40, 1.45], at: 'G.__home2(); G.__cast("Q")', mid: [{ t: 1.2, js: 'G.__cast("Q")' }] },
    { id: 'W', label: '亚索 W 风之障壁（Yasuo_W_windwall5 / activate）', sec: 4, keys: [0.2, 1.5, 3.0], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '亚索 E 踏前斩（Yasuo_E_Dash / Yasuo_E_dash_hit）', sec: 2.4, keys: [0.25, 0.60, 1.2], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '亚索 R 狂风绝息斩（R_SwordGlow / R_land_tar / 击飞 R_tar_marker_01）', sec: 3.4, keys: [0.15, 0.32, 0.9], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '亚索 被动 浪客之道（护盾 Yasuo_Passive_Activate / 破裂 Yasuo_Passive_Burst）※模拟无 Flow，录屏强制触发视觉', sec: 3.4, keys: [0.35, 1.2, 2.15], at: 'G.__home2(); G.cfx?.demoYasuoShield(G.player, 1.8)' },
  ],
  Jinx: [
    { id: 'BA', label: '金克丝 普攻（Jinx_Q_Minigun_Cas / _Mis / _Tar）', sec: 3, keys: [0.5, 0.7, 2.15], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '金克丝 Q 枪炮交响曲（模拟 = 攻速 buff；原版是换枪，无对应光环）', sec: 3, keys: [0.7, 1.05, 2.15], at: 'G.__home2(); G.__cast("Q"); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'W', label: '金克丝 W 震荡电磁波（Jinx_W_Cas / Jinx_W_Mis / Jinx_W_Tar / 减速 Jinx_W_Slow）', sec: 3, keys: [0.15, 0.35, 0.85], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '金克丝 E 嚼火者手雷（Mine_Set / Ready_Green / Explosion / 禁锢 Mine_Debuff）', sec: 3.4, keys: [0.35, 0.85, 1.5], at: 'G.__home2(); G.__cast("E", G.__foe.x, G.__foe.z, null)' },
    { id: 'R', label: '金克丝 R 超究极死神飞弹（Jinx_R_Cas / R_Mis + R_Booster / R_Tar）', sec: 3, keys: [0.15, 0.32, 0.55], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '金克丝 被动 罪恶快感（击杀英雄：Passive_Buff_OnKill + Passive_Buff）', sec: 3.4, keys: [0.55, 0.75, 1.4], at: 'G.__home2(); G.__pins.find(q => q.u === G.__foe).hp = false; G.__foe.hp = 1; G.__atk(true)' },
  ],
  Garen: [
    { id: 'BA', label: '盖伦 普攻（Garen_AA_Atk_01/02 / 命中 Garen_AA_Tar）', sec: 3, keys: [0.5, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '盖伦 Q 致命打击（Garen_Q_Cas / Q_Buf / 命中 Garen_Q_Tar / 沉默 Q_Silence）', sec: 3.2, keys: [0.2, 0.7, 1.3], at: 'G.__home2(); G.__cast("Q"); G.__atk(true)', mid: [{ t: 2.8, js: 'G.__atk(false)' }] },
    { id: 'W', label: '盖伦 W 勇气（Garen_W_Cas / W_Buff / 坚韧 Garen_W_Avatar）', sec: 3.4, keys: [0.2, 0.8, 2.0], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '盖伦 E 审判（Garen_E_Cas / E_Spin / 命中 Garen_E_Tar）', sec: 4.2, keys: [0.25, 1.2, 2.6], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '盖伦 R 德玛西亚正义（Garen_R_Cas / R_Tar_Impact / R_Sword_Tar）', sec: 3.2, keys: [0.2, 0.55, 1.1], at: 'G.__home2(); G.__cast("R")' },
  ],
  Darius: [
    { id: 'BA', label: '德莱厄斯 普攻（Darius_BA / BA2）', sec: 3, keys: [0.5, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '德莱厄斯 Q 大杀四方（Darius_Q_Ring_Windup / Q_Ring / 命中 Q_tar + Q_tar_inner）', sec: 3.4, keys: [0.2, 0.75, 1.15], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '德莱厄斯 W 致残打击（Darius_W_weapon / 命中 Darius_W_tar）', sec: 3.2, keys: [0.2, 0.7, 1.3], at: 'G.__home2(); G.__cast("W"); G.__atk(true)', mid: [{ t: 2.8, js: 'G.__atk(false)' }] },
    { id: 'E', label: '德莱厄斯 E 钩捕（darius_E_weapon_trigger / Darius_E_tar）', sec: 2.8, keys: [0.15, 0.4, 1.0], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '德莱厄斯 R 诺克萨斯断头台（Darius_R_cast_axe / R_tar / R_tar_02）', sec: 3.2, keys: [0.2, 0.55, 1.1], at: 'G.__home2(); G.__cast("R")' },
  ],
  Annie: [
    { id: 'BA', label: '安妮 普攻（Annie_BA_mis / Annie_BA_tar）', sec: 3, keys: [0.5, 0.85, 2.15], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '安妮 Q 碎裂之火（Annie_Q_cas / Q_mis / Q_tar）', sec: 3, keys: [0.2, 0.55, 1.1], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '安妮 W 焚烧（Annie_W_cas_Left/Right / 命中 Annie_W_Hit）', sec: 2.8, keys: [0.15, 0.4, 1.0], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '安妮 E 熔岩护盾（Annie_E_buf）', sec: 3.4, keys: [0.2, 0.8, 2.0], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '安妮 R 提伯斯之怒落地爆发（Annie_R_cas；模拟无提伯斯单位）', sec: 3.2, keys: [0.25, 0.7, 1.3], at: 'G.__home2(); G.__cast("R", G.__foe.x, G.__foe.z, null)' },
  ],
  Ezreal: [
    { id: 'BA', label: '伊泽瑞尔 普攻（Ezreal_BA_cas / BA_mis / BA_tar）', sec: 3, keys: [0.5, 0.85, 2.15], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '伊泽瑞尔 Q 秘术射击（Ezreal_Q_bow01 / Q_mis / Q_tar）', sec: 3, keys: [0.2, 0.45, 0.9], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '伊泽瑞尔 W 精华跃动（Ezreal_W_Cas / W_mis / W_hit）', sec: 3, keys: [0.2, 0.5, 1.0], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '伊泽瑞尔 E 奥术跃迁（Ezreal_E_cas / E_Flash / E_mis / E_tar）', sec: 3, keys: [0.15, 0.45, 1.0], at: 'G.__home2(); G.__cast("E", G.__foe.x, G.__foe.z, null)' },
    { id: 'R', label: '伊泽瑞尔 R 精准弹幕（Ezreal_R_bow_01 / R_Gauntlet_Glow / R_mis / R_tar）', sec: 3.2, keys: [0.3, 1.15, 1.55], at: 'G.__home2(); G.__cast("R")' },
  ],
  Ashe: [
    { id: 'BA', label: '艾希 普攻（Ashe_BA_mis / Ashe_BA_tar）', sec: 3, keys: [0.5, 0.85, 2.15], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '艾希 Q 射手的专注（Ashe_Q_Buf / Q_Buf_bow；模拟 = 攻速 buff，无齐射）', sec: 3.2, keys: [0.2, 0.8, 1.6], at: 'G.__home2(); G.__cast("Q"); G.__atk(true)', mid: [{ t: 2.8, js: 'G.__atk(false)' }] },
    { id: 'W', label: '艾希 W 万箭齐发（Ashe_W_mis / 命中 Ashe_W_Tar）', sec: 3, keys: [0.2, 0.45, 1.0], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '艾希 E 鹰击长空（Ashe_E_mis / E_tar_explode / E_tar_linger）', sec: 3.4, keys: [0.3, 1.0, 2.0], at: 'G.__home2(); G.__cast("E", G.__foe.x, G.__foe.z, null)' },
    { id: 'R', label: '艾希 R 魔法水晶箭（Ashe_R_mis / Ashe_R_Tar）', sec: 3.2, keys: [0.25, 0.7, 1.3], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '艾希 被动 霜箭（普攻命中 Ashe_freeze；※模拟无霜箭减速，只做视觉）', sec: 3.2, keys: [0.5, 0.9, 2.0], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.8, js: 'G.__atk(false)' }] },
  ],
  Malphite: [
    { id: 'BA', label: '墨菲特 普攻（Malphite_BA_Sweep_01/02 / 命中 Malphite_BA_tar）', sec: 3, keys: [0.5, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '墨菲特 Q 地震碎片（Malphite_Q_mis / Q_tar / 回程 Q_return_mis / 加速 Q_Speed_Buff）', sec: 3.2, keys: [0.2, 0.55, 1.2], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '墨菲特 W 无情打击（W_buf_body / Enrage / 命中 W_tar_1 / W_Cleave）', sec: 3.2, keys: [0.2, 0.7, 1.3], at: 'G.__home2(); G.__cast("W"); G.__atk(true)', mid: [{ t: 2.8, js: 'G.__atk(false)' }] },
    { id: 'E', label: '墨菲特 E 大地震颤（Malphite_E_cas / E_hit_aoe / 命中 E_tar_01）', sec: 2.8, keys: [0.2, 0.5, 1.1], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '墨菲特 R 蛮横冲撞（R_cas_trail / R_hit_aoe / R_tar）', sec: 3.2, keys: [0.2, 0.55, 1.2], at: 'G.__home2(); G.__cast("R", G.__foe.x, G.__foe.z, null)' },
    { id: 'P', label: '墨菲特 被动 花岗岩护盾（P_Shield_Refresh / P_ShieldRegen / P_shield_break）※模拟无护盾吸收，录屏强制触发视觉', sec: 3.4, keys: [0.35, 1.2, 2.15], at: 'G.__home2(); G.cfx?.demoMalphiteShield(G.player, 1.8)' },
  ],
  MasterYi: [
    { id: 'BA', label: '易大师 普攻（MasterYi_BA1/2_Trail / BA_Tar_01/02）', sec: 3, keys: [0.5, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '易大师 Q 阿尔法突袭（Q_Cas / Q_End / Q_Hit / Q_Tar；模拟为闪现+范围伤害）', sec: 3, keys: [0.15, 0.4, 1.0], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '易大师 W 冥想（W_Cas / W_Buf；死后取消）', sec: 3.4, keys: [0.2, 0.8, 2.0], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '易大师 E 无极剑道（E_buff / E_Sword；强化普攻刀光 Wuju_Trail）', sec: 3.2, keys: [0.2, 0.7, 1.4], at: 'G.__home2(); G.__cast("E"); G.__atk(true)', mid: [{ t: 2.8, js: 'G.__atk(false)' }] },
    { id: 'R', label: '易大师 R 高原血统（R_Cas / R_Buf_Lvl3）', sec: 3.2, keys: [0.2, 0.7, 1.8], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '易大师 被动 双重打击（每第 4 次普攻 P_Trail / P_Tar）※模拟无第二下伤害，只做视觉', sec: 4.6, keys: [0.6, 2.0, 3.6], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 4.2, js: 'G.__atk(false)' }] },
  ],
  Soraka: [
    { id: 'BA', label: '索拉卡 普攻（Soraka_BA_mis / Soraka_BA_tar）', sec: 3, keys: [0.5, 0.85, 2.15], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '索拉卡 Q 星之灌注（Q_Mis / q_indicator_green / Q_Tar / Q_speed；死后仍结算）', sec: 3.2, keys: [0.2, 0.55, 1.1], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '索拉卡 W 星光结界（W_Mis 弹体视觉 / W_Buf）', sec: 3, keys: [0.2, 0.5, 1.2], at: 'G.__home2(); G.__ally.hp = G.__ally.maxHp * 0.4; G.__cast("W", G.__ally.x, G.__ally.z, G.__ally)' },
    { id: 'E', label: '索拉卡 E 星体结界（E_rune / 1.5s 后 E_resolution / E_snare_tar；死后仍结算）', sec: 3.6, keys: [0.2, 0.8, 1.8], at: 'G.__home2(); G.__cast("E", G.__foe.x, G.__foe.z, null)' },
    { id: 'R', label: '索拉卡 R 祈愿（Soraka_R_tar 挂在每个被治疗的友军上）', sec: 3.2, keys: [0.2, 0.6, 1.5], at: 'G.__home2(); G.__ally.hp = G.__ally.maxHp * 0.4; G.__cast("R")' },
    { id: 'P', label: '索拉卡 被动 救星（passive_speed / passive_cross）※模拟无加速，录屏强制触发视觉', sec: 3.2, keys: [0.3, 1.0, 2.0], at: 'G.__home2(); G.cfx?.demoSorakaPassive(G.player, 2.2)' },
  ],
  Ahri: [
    { id: 'BA', label: '阿狸 普攻（Ahri_BA_cas_fingertips / BA_mis / BA_tar）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '阿狸 Q 欺诈宝珠（Q_Cas / Q_mis；弹体结束后视觉回程 Q_mis_02，无回程伤害）', sec: 3.4, keys: [0.25, 0.7, 1.5], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '阿狸 W 妖异狐火（W_cas / 两发 W_mis_02 / W_tar；模拟只有 2 团）', sec: 3, keys: [0.2, 0.55, 1.1], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '阿狸 E 媚惑（E_cas / E_mis / E_tar / E_buf）', sec: 3, keys: [0.25, 0.7, 1.4], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '阿狸 R 灵魄突袭（R_cas 冲刺 + then R_mis_02 / R_Tar；一次冲刺，无 3 层指示）', sec: 3.2, keys: [0.15, 0.5, 1.1], at: 'G.__home2(); G.__cast("R", G.__foe.x, G.__foe.z)' },
    { id: 'P', label: '阿狸 被动 噬魂（P / P_Heal_champion / P_tar_champion）※模拟无事件，录屏强制触发视觉', sec: 3.2, keys: [0.2, 0.7, 1.6], at: 'G.__home2(); G.cfx?.demoAhriPassive(G.player, G.__foe)' },
  ],
  Teemo: [
    { id: 'BA', label: '提莫 普攻（Teemo_BA_cas / BA_mis / BA_tar）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '提莫 Q 致盲吹箭（Q_cas / Q_mis / Q_tar / Q_debuf）', sec: 3, keys: [0.2, 0.55, 1.2], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '提莫 W 小莫快跑（W_buf / W_buf2）', sec: 3, keys: [0.2, 0.7, 1.6], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '提莫 E 有毒打击（强化普攻 E_mis / E_Tar / E_Poison）', sec: 3.6, keys: [0.3, 1.1, 2.2], at: 'G.__home2(); G.__cast("E"); G.__atk(true)', mid: [{ t: 3.2, js: 'G.__atk(false)' }] },
    { id: 'R', label: '提莫 R 种蘑菇（落地 CollisionBox_Ring / 引爆 R_tar / R_Debuff；缺 Arming，无投掷弹）', sec: 4.2, keys: [0.3, 1.3, 2.4], at: 'G.__home2(); G.__cast("R", G.__foe.x, G.__foe.z, null)' },
    { id: 'P', label: '提莫 被动 迷彩（P_cas / P_Buf）※模拟无迷彩事件，录屏强制触发视觉', sec: 3.2, keys: [0.3, 1.0, 2.0], at: 'G.__home2(); G.cfx?.demoTeemoCamo(G.player, 2.2)' },
  ],
  Caitlyn: [
    { id: 'BA', label: '凯特琳 普攻（caitlyn_BA_Cas / BA_mis / BA_tar）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '凯特琳 Q 和平使者（Q_cas / Q_mis+Q_mis2 / Q_tar）', sec: 3.2, keys: [0.25, 0.7, 1.4], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '凯特琳 W 约德尔诱捕器（trap_set / idle_ally / Trigger / tar_debuf）', sec: 3.4, keys: [0.3, 0.9, 1.7], at: 'G.__home2(); G.__cast("W", G.__foe.x, G.__foe.z, null)' },
    { id: 'E', label: '凯特琳 E 90 口径绳网（E_cas / E_mis / E_Tar + 后撤 ChildTrail）', sec: 3.2, keys: [0.2, 0.55, 1.2], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '凯特琳 R 让子弹飞（Scope_Hologram / 瞄准指示与梁 1s / R_mis / R_tar）', sec: 3.6, keys: [0.3, 1.05, 1.5], at: 'G.__home2(); G.__cast("R", G.__foe.x, G.__foe.z, G.__foe)' },
    { id: 'P', label: '凯特琳 被动 爆头（P_Ready / P_mis / P_headshot_tar）※模拟无爆头发数，录屏强制触发视觉', sec: 3.2, keys: [0.2, 0.7, 1.5], at: 'G.__home2(); G.cfx?.demoCaitlynHeadshot(G.player, G.__foe)' },
  ],
  Vayne: [
    { id: 'BA', label: '薇恩 普攻（Vayne_BA_mis / BA_tar）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '薇恩 Q 翻滚（Q_cas / Q_buf / 强化普攻 Q_tar）', sec: 3.4, keys: [0.15, 0.7, 1.5], at: 'G.__home2(); G.__cast("Q", G.__foe.x, G.__foe.z);', mid: [{ t: 0.45, js: 'G.__atk(true)' }, { t: 3.0, js: 'G.__atk(false)' }] },
    { id: 'W', label: '薇恩 W 圣银弩箭（10s 窗口内叠层 Ring1/2，第 3 下 W_tar；非原版常驻）', sec: 4.2, keys: [0.4, 1.6, 3.0], at: 'G.__home2(); G.__cast("W"); G.__atk(true)', mid: [{ t: 3.8, js: 'G.__atk(false)' }] },
    { id: 'E', label: '薇恩 E 谴责（E_mis / E_tar；撞墙才有 E_terrain_tar）', sec: 3, keys: [0.2, 0.55, 1.2], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '薇恩 R 终极时刻（R_buf_chst/cntr/grnd；无隐身）', sec: 3.4, keys: [0.2, 0.8, 1.8], at: 'G.__home2(); G.player.buffs = G.player.buffs.filter(b => b.kind !== "empower" && b.kind !== "nextAttack"); G.__cast("R"); G.__atk(true)', mid: [{ t: 3.0, js: 'G.__atk(false)' }] },
    { id: 'P', label: '薇恩 被动 暗夜猎手（P_speed_buf；对局听 Vayne.hunter）※本段录屏强制触发视觉', sec: 3.2, keys: [0.3, 1.0, 2.0], at: 'G.__home2(); G.cfx?.demoVayneHunt(G.player, 2.2)' },
  ],
  Thresh: [
    { id: 'BA', label: '锤石 普攻（BA_trail 交替 / BA_Tar_01）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '锤石 Q 死亡判决（Q_Cast / Q_whip_beam / Q_stab_tar）', sec: 3.2, keys: [0.25, 0.7, 1.4], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '锤石 W 魂引之灯（Lantern_cas 敌我色 / W_Shield；模拟无灯笼实体）', sec: 3.4, keys: [0.2, 0.8, 2.0], at: 'G.__home2(); G.__cast("W", G.__ally.x, G.__ally.z, G.__ally)' },
    { id: 'E', label: '锤石 E 厄运钟摆（E_HookMesh / E_glow / E_mis / E_mis_tar_01）', sec: 3, keys: [0.2, 0.5, 1.1], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '锤石 R 幽冥监牢（warning 后墙/倒刺/齿 4s；模拟无穿墙眩晕）', sec: 4.2, keys: [0.2, 0.6, 2.0], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '锤石 被动 地狱诅咒（Soul 掉落 / Soul_Eat；对局听 Thresh.soul/souls）※本段录屏强制触发', sec: 3.4, keys: [0.2, 0.8, 2.0], at: 'G.__home2(); G.cfx?.demoThreshSouls(G.player, G.__foe, 1.5)' },
  ],
  Morgana: [
    { id: 'BA', label: '莫甘娜 普攻（BA_Cas / BA_Mis / BA_Tar）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '莫甘娜 Q 暗之禁锢（Q_Cas / Q_Mis / Q_Tar / Q_Tar_Buf）', sec: 3.4, keys: [0.25, 0.8, 1.6], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '莫甘娜 W 折磨之影（W_Cas / W_Tar 敌我色，持续 5s；不叠 10 层）', sec: 4.4, keys: [0.3, 1.2, 2.8], at: 'G.__home2(); G.__cast("W", G.__foe.x, G.__foe.z, null)' },
    { id: 'E', label: '莫甘娜 E 黑暗之盾（E_Cas / E_Tar，随护盾 buff 结束）', sec: 3.6, keys: [0.2, 0.8, 2.2], at: 'G.__home2(); G.__cast("E", G.__ally.x, G.__ally.z, G.__ally)' },
    { id: 'R', label: '莫甘娜 R 灵魂镣铐（指示圈 + 锁链，3s 后引爆）', sec: 4.6, keys: [0.3, 1.2, 3.4], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '莫甘娜 被动 灵魂吸取（P_Heal；对局听 Morgana.drain）※本段录屏强制触发', sec: 3.2, keys: [0.2, 0.7, 1.6], at: 'G.__home2(); G.cfx?.demoMorganaDrain(G.player)' },
  ],
  Braum: [
    { id: 'BA', label: '布隆 普攻（BA_Trail 交替 / BA_hit_tar_01）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '布隆 Q 寒冬之咬（Q_Shield_cas / Q_mis / Q_hit_tar）', sec: 3.2, keys: [0.2, 0.6, 1.3], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '布隆 W 坚守阵地（W_cas / W_Dash_Land / W_Shield_buf）', sec: 3.4, keys: [0.15, 0.55, 1.5], at: 'G.__home2(); G.__cast("W", G.__ally.x, G.__ally.z, G.__ally)' },
    { id: 'E', label: '布隆 E 不可撼动（E_Shield_cas / E_speed_buff / E_shield_end；无格挡事件）', sec: 3.8, keys: [0.2, 1.0, 2.6], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '布隆 R 冰川裂隙（R_shield_cas / R_mis / Firstknockup_tar；无地面减速带）', sec: 3.4, keys: [0.25, 0.7, 1.5], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '布隆 被动 震荡猛击（P_stack_1–4 / P_Stun_tar；对局听 Braum.stacks/stun）※本段录屏强制触发', sec: 3.4, keys: [0.3, 1.0, 1.6], at: 'G.__home2(); G.cfx?.demoBraumPassive(G.player, G.__foe)' },
  ],
  Lucian: [
    { id: 'BA', label: '卢锡安 普攻（AA_mis / AA_tar）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '卢锡安 Q 透光圣枪（Q_laser 敌我色 / Q_tar；光束，不跟 8000 速弹）', sec: 3.2, keys: [0.2, 0.45, 1.0], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '卢锡安 W 热诚烈弹（W_mis / W_tar 或 W_Tar_Champ / W_blowup）', sec: 3.2, keys: [0.2, 0.6, 1.3], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '卢锡安 E 冷酷追击（E_cas_trail）', sec: 3, keys: [0.15, 0.45, 1.0], at: 'G.__home2(); G.__cast("E", G.__foe.x, G.__foe.z, null)' },
    { id: 'R', label: '卢锡安 R 圣枪洗礼（R_mis / R_tar 连发）', sec: 4.2, keys: [0.3, 1.2, 2.6], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '卢锡安 被动 圣光银弹（P_buf / P_missile_fx / 警戒 Gun_Glow；对局听 lightslinger/shot/vigilance）※本段录屏强制触发', sec: 3.4, keys: [0.2, 0.7, 1.6], at: 'G.__home2(); G.cfx?.demoLucianPassive(G.player, G.__foe)' },
  ],
  XinZhao: [
    { id: 'BA', label: '赵信 普攻（BA_01/02/03 交替 / BA_Tar）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '赵信 Q 三重爪击（Rework_Q_Cas / Knockup_Tar；模拟是下次普攻击飞，不是三连戳）', sec: 3.4, keys: [0.2, 0.8, 1.6], at: 'G.__home2(); G.__cast("Q"); G.__atk(true)', mid: [{ t: 3.0, js: 'G.__atk(false)' }] },
    { id: 'W', label: '赵信 W 风斩之怒（Rework_W_Beam / Thrust_tar；直线突刺，无扫击段）', sec: 3.2, keys: [0.2, 0.5, 1.1], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '赵信 E 无畏冲锋（Rework_E_Cas / AOE_Swirl_Tar / Primary_Target）', sec: 3.2, keys: [0.15, 0.5, 1.1], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '赵信 R 新月护卫（Cas 层 + IndicatorRing / Rework_R_Tar；无防远程护罩）', sec: 3.4, keys: [0.2, 0.6, 1.4], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '赵信 被动 果决（P_Heal；对局听 XinZhao.proc）※本段录屏强制触发', sec: 3.2, keys: [0.3, 1.0, 2.0], at: 'G.__home2(); G.cfx?.demoXinZhaoPassive(G.player)' },
  ],
  LeeSin: [
    { id: 'BA', label: '李青 普攻（LeeSin_BA_01）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '李青 Q 天音波（Q_mis_01 / Q_tar / 命中后自动冲刺 Dash_Trail）', sec: 3.6, keys: [0.2, 0.7, 1.5], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '李青 W 金钟罩（W_shield_self；模拟不冲向友军）', sec: 3.2, keys: [0.2, 0.7, 1.6], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '李青 E 天雷破（E_cas / E_AOE_Explosion / Debuff_onEnemy；一次，不是两段）', sec: 3.2, keys: [0.25, 0.6, 1.2], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '李青 R 猛龙摆尾（R_kick_cas / R_impact；踢飞不撞人）', sec: 3.2, keys: [0.2, 0.5, 1.2], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '李青 被动 疾风骤雨（P_buf_L / P_buf_R；对局听 LeeSin.flurry）※本段录屏强制触发', sec: 3.2, keys: [0.3, 1.0, 2.0], at: 'G.__home2(); G.cfx?.demoLeeSinFlurry(G.player)' },
  ],
  Zed: [
    { id: 'BA', label: '劫 普攻（BA_cas_1/2 / BA_tar）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '劫 Q 影奥义！诸刃（Q_Cas / Q_Mis / Q_tar；无影子双弹）', sec: 3.2, keys: [0.25, 0.6, 1.2], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '劫 W 影奥义！分身（W_Mis / W_tar；模拟是本体位移，不编分身）', sec: 3.2, keys: [0.15, 0.5, 1.1], at: 'G.__home2(); G.__cast("W", G.__foe.x, G.__foe.z)' },
    { id: 'E', label: '劫 E 影奥义！鬼斩（E_Cas / E_tar；不播影子斩击）', sec: 3.0, keys: [0.2, 0.5, 1.1], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '劫 R 禁奥义！瞬狱影杀阵（R_cas / R_Dash / R_tar_Impact；无死亡印记延时）', sec: 3.2, keys: [0.15, 0.45, 1.1], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '劫 被动 轻蔑（Passive_Proc_tar / Stage1；对局听 Zed.contempt）※本段录屏强制触发', sec: 3.2, keys: [0.3, 1.0, 2.0], at: 'G.__home2(); G.cfx?.demoZedPassive(G.player, G.__foe)' },
  ],
  Katarina: [
    { id: 'BA', label: '卡特琳娜 普攻（BasicAttack1/2_BV2 / BA_Tar）', sec: 3, keys: [0.45, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '卡特琳娜 Q 飞刀（Q_mis / Q_tar；溅射，无弹跳）', sec: 3.2, keys: [0.2, 0.55, 1.2], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '卡特琳娜 W 准备就绪（W_mis / W_SpeedBoost；匕首落在自己脚下）', sec: 3.2, keys: [0.2, 0.6, 1.4], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '卡特琳娜 E 瞬步（E_Trail_mis / E_Tar）', sec: 3.0, keys: [0.15, 0.45, 1.0], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '卡特琳娜 R 死亡莲华（R_cas / Indicator_Ring / R_mis / R_Tar，15 段 2.5 秒）', sec: 4.2, keys: [0.25, 1.2, 2.4], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '卡特琳娜 被动 贪婪（匕首 Ground_Indicator / 拾取 / reset；对局听 dagger/pickup/reset）※本段录屏强制触发', sec: 3.6, keys: [0.3, 1.2, 2.0], at: 'G.__home2(); G.cfx?.demoKatarinaPassive(G.player, G.__foe)' },
  ],
  Sejuani: [
    { id: 'BA', label: '瑟庄妮 普攻（刀光 Sejuani_BA_01/02 交替 / 命中 Sejuani_BA_tar）', sec: 3, keys: [0.5, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '瑟庄妮 Q 北极伏击（Q_cas / Q_boar_trail / Q_hit / Q_tar；冲锋击飞）', sec: 3.2, keys: [0.2, 0.7, 1.4], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '瑟庄妮 W 寒冬怒吼（W1_WeaponSwipe / W_trail / Temp_W_tar；两段合一，无第二段抽打）', sec: 3.2, keys: [0.2, 0.55, 1.2], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '瑟庄妮 E 永冻领域（E_mis / E_tar_BV2 / E_Ring；直接眩晕，不叠冰霜层）', sec: 3.2, keys: [0.2, 0.5, 1.1], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '瑟庄妮 R 冰川囚室（R_cas / R_mis / explode_large / BolaExplode / aura；直线命中+爆炸减速）', sec: 3.4, keys: [0.2, 0.55, 1.2], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '瑟庄妮 被动 冰霜护甲（P_Activated / P_Buff_Break / Shatter；对局听 frost/shatter）※本段录屏强制触发', sec: 3.6, keys: [0.3, 1.6, 2.0], at: 'G.__home2(); G.cfx?.demoSejuaniPassive(G.player, G.__foe)' },
  ],
  Amumu: [
    { id: 'BA', label: '阿木木 普攻（出手 Amumu_BA_Dust / 命中 Amumu_BA_tar）', sec: 3, keys: [0.5, 0.85, 2.1], at: 'G.__home2(); G.__atk(true)', mid: [{ t: 2.6, js: 'G.__atk(false)' }] },
    { id: 'Q', label: '阿木木 Q 绷带牵引（Q_mis / Q_Tar / 拉近 Q_beam）', sec: 3.4, keys: [0.2, 0.55, 1.3], at: 'G.__home2(); G.__cast("Q")' },
    { id: 'W', label: '阿木木 W 绝望光环（Despair_Buf / NB_AOE / Despairpool / W_tar；10 段伤害，不是开关）', sec: 5.0, keys: [0.3, 1.2, 2.8], at: 'G.__home2(); G.__cast("W")' },
    { id: 'E', label: '阿木木 E 发脾气（Tantrum_cas / Tantrum_Tar）', sec: 3.0, keys: [0.2, 0.5, 1.1], at: 'G.__home2(); G.__cast("E")' },
    { id: 'R', label: '阿木木 R 木乃伊之咒（R_cas_01 / Body_Cas / CurseBandages / buf_tar；范围眩晕）', sec: 3.4, keys: [0.2, 0.55, 1.2], at: 'G.__home2(); G.__cast("R")' },
    { id: 'P', label: '阿木木 被动 诅咒之触（P_Shred_Hit / P_Shred_Maintain；对局听 curse）※本段录屏强制触发', sec: 3.6, keys: [0.3, 1.0, 2.0], at: 'G.__home2(); G.cfx?.demoAmumuPassive(G.player, G.__foe)' },
  ],
};
