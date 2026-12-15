import * as THREE from 'three';
import type { StructureVfx, SystemInstance, Attachment } from './vfx/runtime';
import { VFXF } from './vfx/runtime';
import type { World, Unit, Projectile, GameEvent, Buff } from '../game/sim/world';
import type { VfxSprite } from '../game/sim/data';

/**
 * M5 英雄技能特效（原版定义）：先做拉克丝 / 亚索 / 金克丝，再按批推广到其余英雄（第一批：盖伦 / 德莱厄斯 / 安妮 / 伊泽瑞尔；本批：艾希 / 墨菲特 / 易大师 / 索拉卡）的被动、QWER、普攻弹道/命中、身上 buff，
 * 全部用原版 VfxSystemDefinitionData（tools/convert/vfx_champ.py → /riot/vfx/champions/）在 src/render/vfx 运行时里播。
 * 只读模拟（GameEvent、W.projectiles、单位 buff 列表），包一层 W.attackHit / W.damage 只为知道「普攻命中 / 技能伤害」，不改返回值和状态；
 * 粒子随机数用独立 LCG，不消耗模拟的 Math.random —— 大乱斗同种子逐字节不变。
 * 每个键的来源（原版数据 / 推断）见下面 MAP 的注释和 /workspace/share/aram3d/M5/skill_vfx/README.md。
 * ?fx=old 时不创建本模块，旧的 config/spells.json 精灵特效照旧。
 */
function lcg(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
type BoneFn = (u: Unit, name: string) => THREE.Vector3 | null;
type SoundFn = (champ: string, name: string, pos: [number, number]) => void;
/** 系统挂在单位哪：骨骼名（不分大小写）；ground = 脚下地面；h = 地面以上高度（没有骨骼时退回） */
interface Spot { bone?: string; h?: number }
const GROUND: Spot = { h: 0 }; const CHEST: Spot = { bone: 'C_Buffbone_Glb_Chest_Loc', h: 100 }; const CENTER: Spot = { bone: 'C_Buffbone_Glb_Center_Loc', h: 80 };

/** 原版特效键（skin0 ResourceResolver 的键）。来源：mMissileEffectKey / mHitEffectKey = 法术数据；clip = 动作图 ParticleEventData；其余 = 推断（脚本触发，数据里没有触发点） */
export const MAP = {
  Lux: {
    critHit: 'Lux_BA_tar_crit', // T-21 第三批（仅 VFXF）：LuxCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中
    attack: { missile: 'Lux_BA_mis', hit: 'Lux_BA_tar' },                 // 法术 LuxBasicAttack
    Q: { cast: [{ key: 'Lux_Q_cas', bone: 'BuffBone_Cstm_Weapon_6', t: 0 }], missile: 'Lux_Q_mis' }, // clip Spell1 / LuxLightBindingMis
    W: { missile: 'Lux_W_mis', ret: 'Lux_W_mis_return', shield: 'Lux_W_tar_shield' },                 // LuxPrismaticWaveMissile / ReturnDead（模拟没有弹体，视觉补一发，推断）
    E: { missile: 'Lux_E_mis', aoe: 'Lux_E_tar_aoe', nova: 'Lux_E_tar_nova', hit: 'Lux_E_tar_hit' }, // aoe 按敌我 _green/_red
    R: { cast: 'Lux_R_cas', beam: 'Lux_R_mis_beam', mid: 'Lux_R_mis_beam_middle', hit: 'Lux_R_tar' },
    buff: { root: { key: 'Lux_Q_tar', at: GROUND } } as Record<string, { key: string; at: Spot }>,
    passive: { mark: 'Lux_P_debuff', pop: 'Lux_P_tar', dur: 6 },          // 模拟没有被动伤害：只做标记/引爆的视觉（推断）
    idle: true,                                                          // skin0 idleParticlesEffects：Lux_I_weapon @ BUFFBONE_CSTM_WEAPON_2/4
  },
  Yasuo: {
    critHit: 'Yasuo_BA_Crit_hit_01', // T-21 第三批（仅 VFXF）：YasuoCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中；原版四段普攻各有暴击命中（01–04，YasuoCritAttack..4），我们的普攻命中只有 hit_tar_01，所以只接 01
    attack: { trail: 'Yasuo_BA_trail_1', trailT: 3 / 30, hit: 'Yasuo_BA_hit_tar_01' }, // clip Attack1（我们的 attack = Attack1）/ YasuoBasicAttack
    Q: { cast: ['Yasuo_Q_WindStrike', 'Yasuo_Q_WindStrike_02'], hit: 'Yasuo_Q_hit_tar' }, // Q1/Q2 交替（模拟没有叠层，推断）
    W: { wall: 'Yasuo_W_windwall', wallEnemy: 'Yasuo_W_windwall_enemy_0', activate: 'Yasuo_W_windwall_activate', impact: 'Yasuo_W_Windwall_big_impact' }, // 1..5 = 技能等级
    E: { dash: 'Yasuo_E_Dash', hit: 'Yasuo_E_dash_hit' },
    R: { glow: 'Yasuo_R_SwordGlow', slash: 'Yasuo_R_slash_cas', land: 'Yasuo_R_land_tar', impact: 'Yasuo_R_impact_tar' },
    buff: { knockup: { key: 'Yasuo_R_tar_marker_01', at: GROUND } } as Record<string, { key: string; at: Spot }>,
    // 模拟没有浪客之道（Flow / 护盾状态）：只做视觉，不吸收伤害、不改返回值
    // activate / burst = skin0 ResourceResolver；duration 5s = wad YasuoPassiveMSShieldOn mEffectAmount[2] 且 activate 主发射器 lifetime 5s
    // 护盾量 125→600（按等级插值）= wad YasuoPassive ShieldValue，只用来判断「这一刀会不会把护盾打爆」的视觉，不减实际伤害
    // 攒能：移动时间 1 级 5.5s、7 级 5.0s、13 级 4.5s。把 bin 计算式 {74ce5438} 的 55/50/45 当作 0.1 秒单位（推断，标在 README）
    // 站着不动按同样速率掉能量（推断）。来自英雄或野怪的伤害在攒满时触发护盾。
    passive: { activate: 'Yasuo_Passive_Activate', burst: 'Yasuo_Passive_Burst', duration: 5, charge: [5.5, 5.0, 4.5] as const, shield0: 125, shield18: 600 },
    idle: false,
  },
  Jinx: {
    attack: { cas: 'Jinx_Q_Minigun_Cas_', bone: 'Cstm_Buffbone_Minigun', missile: 'Jinx_Q_Minigun_Mis', hit: 'Jinx_Q_Minigun_Tar' }, // JinxBasicAttack
    W: { cast: 'Jinx_W_Cas', bone: 'Cstm_Buffbone_Pistol', missile: 'Jinx_W_Mis', hit: 'Jinx_W_Tar' },
    E: { set: 'Jinx_E_Mine_Set', ready: 'Jinx_E_Mine_Ready', boom: 'Jinx_E_Mine_Explosion' },
    R: { cast: 'Jinx_R_Cas', bone: 'Cstm_Buffbone_Rocket_Launcher', missile: 'Jinx_R_Mis', booster: 'Jinx_R_Booster', hit: 'Jinx_R_Tar' },
    buff: { slow: { key: 'Jinx_W_Slow', at: GROUND }, root: { key: 'Jinx_E_Mine_Debuff', at: GROUND } } as Record<string, { key: string; at: Spot }>,
    passive: { buff: 'Jinx_Passive_Buff', onKill: 'Jinx_Passive_Buff_OnKill', dur: 6 }, // 模拟没有被动加速：只做视觉（推断）
    idle: false,
  },
  // ---------- 第 3 步第一批（先做简单的）：盖伦 / 德莱厄斯 / 安妮 / 伊泽瑞尔 ----------
  Garen: {
    attack: { cas: ['Garen_AA_Atk_01', 'Garen_AA_Atk_02'], hit: 'Garen_AA_Tar' }, // clip Attack
    Q: { cas: 'Garen_Q_Cas', empowerHit: 'Garen_Q_Tar' }, // 下场普攻强化；命中另有沉默 buff Garen_Q_Silence
    W: { cas: 'Garen_W_Cas' },
    E: { cas: 'Garen_E_Cas', spin: 'Garen_E_Spin', dmgHit: 'Garen_E_Tar', dmgWindow: 4.5 }, // 旋转期间每次伤害播 Tar（推断：用模拟的 area 重复次数刷新持续时间）
    R: { cas: 'Garen_R_Cas', hit: ['Garen_R_Tar_Impact', 'Garen_R_Sword_Tar'] },
    buff: { nextAttack: { key: 'Garen_Q_Buf', at: GROUND }, shield: { key: 'Garen_W_Buff', at: GROUND }, dr: { key: 'Garen_W_Avatar', at: GROUND }, silence: { key: 'Garen_Q_Silence', at: GROUND } } as Record<string, { key: string; at: Spot }>,
    idle: false,
  },
  Darius: {
    critHit: 'Darius_BA_Crit', // T-21 第三批（仅 VFXF）：DariusCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中
    attack: { cas: ['Darius_BA', 'Darius_BA2'], hit: 'Darius_BA' }, // 没有单独的普攻命中键，命中再播一次出手（推断）
    Q: { cas: 'Darius_Q_Ring_Windup', area: ['Darius_Q_Ring_Windup', 'Darius_Q_Ring'], burst: ['Darius_Q_tar', 'Darius_Q_tar_inner'] }, // darius_Q_aoe_cast 在 skin0 里是空占位 {00000000}
    W: { cas: 'Darius_W_weapon_01', empowerHit: 'Darius_W_tar' },
    E: { cone: ['darius_E_weapon_trigger', 'Darius_E_tar'], dmgHit: 'Darius_E_tar_02', dmgWindow: 0.8 },
    R: { cas: 'Darius_R_cast_axe', hit: ['Darius_R_tar', 'Darius_R_tar_02'] },
    buff: { nextAttack: { key: 'Darius_W_weapon_02', at: { bone: 'BUFFBONE_CSTM_WEAPON_1', h: 120 } } } as Record<string, { key: string; at: Spot }>,
    idle: false,
  },
  Annie: {
    critHit: 'Annie_BA_crit_tar', // T-21 第三批（仅 VFXF）：AnnieCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中
    attack: { missile: 'Annie_BA_mis', hit: 'Annie_BA_tar' },
    Q: { cas: 'Annie_Q_cas', missile: 'Annie_Q_mis', hit: 'Annie_Q_tar' },
    W: { cone: ['Annie_W_cas_Left', 'Annie_W_cas_Right'], dmgHit: 'Annie_W_Hit', dmgWindow: 0.8 },
    E: { cas: 'Annie_E_buf' },
    R: { area: 'Annie_R_cas' }, // 模拟只有落地爆发，没有提伯斯单位
    buff: { shield: { key: 'Annie_E_buf', at: GROUND } } as Record<string, { key: string; at: Spot }>,
    idle: false, // ResourceResolver 有 Annie_Idle_fire，但 skin0 idleParticlesEffects 为空
    // T-21 第二批（仅 VFXF）：动画事件 bin 实证。Attack1/Attack2 第 0 帧在 Cstm_Buffbone_Idle_Fire 播 Annie_Idle_cas（发射器 lifetime 0.3）；
    // RAW_Idle1 第 0 帧在同一骨骼播 Annie_Idle_fire（发射器无 lifetime = 常驻）。我们的 idle clip = Idle1→RAW_Idle1，所以待机期间挂着，离开待机淡出（离开即停 = 推断）
    faithful: { atkCas: 'Annie_Idle_cas', idleFire: 'Annie_Idle_fire', bone: 'Cstm_Buffbone_Idle_Fire' },
  },
  Ezreal: {
    critHit: 'Ezreal_BA_crit_tar', // T-21 第三批（仅 VFXF）：EzrealCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中；弹体 Ezreal_BA_crit_mis 不换（模拟在命中时才掷暴击，出手时不知道）
    attack: { cas: 'Ezreal_BA_cas', missile: 'Ezreal_BA_mis', hit: 'Ezreal_BA_tar' },
    Q: { cas: 'Ezreal_Q_bow01', missile: 'Ezreal_Q_mis', hit: 'Ezreal_Q_tar' },
    W: { cas: 'Ezreal_W_Cas', missile: 'Ezreal_W_mis', hit: 'Ezreal_W_hit' },
    E: { start: 'Ezreal_E_cas', end: 'Ezreal_E_Flash', missile: 'Ezreal_E_mis', hit: 'Ezreal_E_tar', dmgHit: 'Ezreal_E_tar', dmgWindow: 1.5, avatar: 'Ezreal_E_Avatar' }, // then 弹没有 spells.json 的 hit 精灵，命中用伤害挂钩（推断）；E_Avatar 原版键，E_end 里 Avatar 发射器 disabled，本系统在 start/end 各挂一次
    R: { cas: ['Ezreal_R_bow_01', 'Ezreal_R_Gauntlet_Glow'], missile: 'Ezreal_R_mis', hit: 'Ezreal_R_tar', dmgHit: 'Ezreal_R_tar', dmgWindow: 3.0 }, // R 的 spells.json 也没有 hit 精灵；弹体约在出手 1s 后出现
    buff: {} as Record<string, { key: string; at: Spot }>,
    idle: false,
  },
  // ---------- 第 3 步第二批：艾希 / 墨菲特 / 易大师 / 索拉卡 ----------
  Ashe: {
    attack: { missile: 'Ashe_BA_mis', hit: 'Ashe_BA_tar' }, // AsheBasicAttack 有 mMissileEffectKey；命中 Ashe_BA_tar 按键名（法术没有 mHitEffectKey，推断）
    qCasF: { key: 'Ashe_Q_Buf_attack', bone: 'C_Buffbone_GLB_Layout_Loc' }, // T-21 第三批（仅 VFXF）：Spell1 动画事件 {a9d03380}（无 start frame = 片头），骨骼 C_Buffbone_GLB_Layout_Loc；我们的 Q clip = Spell1
    Q: {}, // 身上 Ashe_Q_Buf / Q_Buf_bow 由 buff.as 挂；模拟 = 攻速 buff，没有集气/齐射（Ashe_Q_mis / Q_tar / Q_ready / Q_Hurricane_mis 不播）
    W: { missile: 'Ashe_W_mis', dmgHit: 'Ashe_W_Tar', dmgWindow: 1.5 }, // Volley 没有 hit 精灵事件，命中走伤害挂钩；Ashe_W_Tar 按键名（推断）
    E: { missile: 'Ashe_E_mis', hit: ['Ashe_E_tar_explode', 'Ashe_E_tar_linger'], hitGround: true }, // 鹰击落地，按键名（推断）
    R: { missile: 'Ashe_R_mis', hit: 'Ashe_R_Tar' }, // EnchantedCrystalArrow 有 mMissileEffectKey；命中 Ashe_R_Tar 按键名（推断）
    buff: { as: { key: ['Ashe_Q_Buf', 'Ashe_Q_Buf_bow'], at: GROUND } } as any, // R 命中已播 Ashe_R_Tar，不再按 stun buff 挂一次（会误用目标阵营的红方皮肤）
    // 模拟没有霜箭减速：只在普攻命中做 Ashe_freeze 视觉，持续 2s（系统粒子寿命约 1.1–2s，推断）
    passive: { freeze: 'Ashe_freeze', dur: 2 },
    idle: false,
  },
  Malphite: {
    critHit: 'Malphite_BA_tar_crit_01', // T-21 第三批（仅 VFXF）：MalphiteCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中
    attack: { cas: ['Malphite_BA_Sweep_01', 'Malphite_BA_Sweep_02'], hit: 'Malphite_BA_tar' }, // clip Attack1/Attack2
    Q: { missile: 'Malphite_Q_mis', hit: 'Malphite_Q_tar', ret: 'Malphite_Q_return_mis', speedBuff: 'Malphite_Q_Speed_Buff' }, // 回程弹和自身加速：模拟只有目标减速，视觉补回程+加速（推断）
    W: { empowerHit: ['Malphite_W_tar_1', 'Malphite_W_Cleave', 'Malphite_W_Cleave_Arc'] },
    E: { cas: 'Malphite_E_cas', area: 'Malphite_E_hit_aoe', dmgHit: 'Malphite_E_tar_01', dmgWindow: 1.0 }, // Landslide.mHitEffectKey；延迟 0.2s 后仍结算（走模拟）
    R: { trail: 'Malphite_R_cas_trail', area: 'Malphite_R_hit_aoe', dmgHit: 'Malphite_R_tar', dmgWindow: 2.5 },
    buff: {
      empower: [
        { key: ['Malphite_W_buf_body', 'Malphite_W_buf_Enrage_01', 'Malphite_W_buf_Enrage_glow_01', 'Malphite_W_buf_Enrage_glow_02'], at: GROUND },
        { key: 'Malphite_W_buf_hands_L', at: { bone: 'L_Buffbone_Glb_Hand_Loc', h: 100 } },
        { key: 'Malphite_W_buf_hands_R', at: { bone: 'R_Buffbone_Glb_Hand_Loc', h: 100 } },
      ],
      asSlow: { key: 'Malphite_E_tar_buf_hands', at: { bone: 'R_Buffbone_Glb_Hand_Loc', h: 100 } },
    } as any,
    // 模拟没有花岗岩护盾（不吸收伤害）：只做视觉。冷却 8/7/6 秒（1/7/13 级）来自 wad MalphiteShield.PassiveCooldown
    passive: { refresh: 'Malphite_P_Shield_Refresh', regen: 'Malphite_P_ShieldRegen', brk: 'Malphite_P_shield_break', cd: [8, 7, 6] as const },
    idle: false, // idleParticlesEffects 的键是未解哈希，不挂
  },
  MasterYi: {
    attack: { cas: ['MasterYi_BA1_Trail', 'MasterYi_BA2_Trail'], casWuju: ['MasterYi_BA1_Wuju_Trail', 'MasterYi_BA2_Wuju_Trail'], casSC: ['MasterYi_BA1_SC_Wuju_Trail', 'MasterYi_BA2_Wuju_SC_Trail'], hit: ['MasterYi_BA_Tar_01', 'MasterYi_BA_Tar_02'] }, // 有无无极剑道 / 高原血统时换刀光（推断：E+R = SuperCharged 刀光）
    Q: { start: 'MasterYi_Q_Cas', end: 'MasterYi_Q_End', area: 'MasterYi_Q_Hit', burst: 'MasterYi_Q_Hit', dmgHit: 'MasterYi_Q_Tar', dmgWindow: 1.2 }, // 模拟是闪现+范围伤害（then 走 burst，不是 area），没有在目标间飞的 Q_Mis
    W: { cas: 'MasterYi_W_Cas' }, // 模拟 lock=2s，死亡清 buff / 取消后续治疗（不 persistAfterDeath）；W_Buf 由 yiMeditate 挂一次，死后收
    E: {},
    R: { cas: 'MasterYi_R_Cas', buf: ['MasterYi_R_Buf', 'MasterYi_R_Buf_Lvl2', 'MasterYi_R_Buf_Lvl3'], onKill: 'MasterYi_R_OnBuffKill' },
    buff: { empower: { key: ['MasterYi_E_buff', 'MasterYi_E_Sword1_buf', 'MasterYi_E_Sword4_buf'], at: GROUND } } as any,
    // 模拟没有双重打击：每第 4 次普攻只播 P 刀光和命中（常见 4 次触发，非 wad 读数，推断），不改伤害
    passive: { trail: ['MasterYi_P_Trail_1', 'MasterYi_P_Trail_2'], hit: 'MasterYi_P_Tar', every: 4 },
    idle: false,
  },
  Soraka: {
    critHit: 'Soraka_BA_crit_tar', // T-21 第三批（仅 VFXF）：SorakaCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中；弹体不换（同上）
    attack: { missile: 'Soraka_BA_mis', hit: 'Soraka_BA_tar' }, // 法术有 mMissileEffectKey；命中 Soraka_BA_tar 按键名（推断）
    Q: { missile: 'Soraka_Q_Mis', indicator: 'Soraka_q_indicator', burst: 'Soraka_Q_Tar', speed: 'Soraka_Q_speed', life: 'Soraka_Q_Lifesteal_eff', ret: 'Soraka_Q_Lifesteal_Mis', fly: 0.5 }, // 模拟是 delay 0.5s 的地面区域（persistAfterDeath）；视觉补弹体，飞行时间 = 模拟 delay（推断）。指示器按敌我 _green/_red。命中只走 burst，避免和 dmgHit 叠两次 Q_Tar
    W: { missile: 'Soraka_W_Mis', selfPlay: 'Soraka_W_Buf', misSpeed: 1700 }, // 模拟瞬间治疗，视觉补 SorakaWParticleMissile（速度 1700 = wad，推断有弹体）
    E: { rune: 'Soraka_E_rune', runeEnemy: 'Soraka_E_rune_RED', burst: 'Soraka_E_resolution' }, // 落地光环 + 1.5s 后禁锢爆发（also.delay，persistAfterDeath）。禁锢特效走 buff.root，不在落地伤害时播 snare
    R: { selfPlay: 'Soraka_R_tar' },
    buff: { root: { key: 'Soraka_E_snare_tar', at: GROUND } } as any, // Q 加速光在落地爆发时播（对齐原版命中，不跟模拟在出手瞬间套 ms）
    // 模拟没有救星被动：向低血量友军移动时只做视觉。阈值 40%（常见描述，非 wad 读数，推断）
    passive: { speed: 'Soraka_passive_speed', cross: 'Soraka_passive_cross', hp: 0.4 },
    idle: false,
  },
  Ahri: {
    attack: { cas: 'Ahri_BA_cas_fingertips', missile: 'Ahri_BA_mis', hit: 'Ahri_BA_tar' },
    Q: { cas: ['Ahri_Q_Cas', 'Ahri_Q_Orb_Cast'], missile: 'Ahri_Q_mis', dmgHit: 'Ahri_Q_tar', dmgWindow: 1.2, ret: 'Ahri_Q_mis_02', retSpeed: 1550 }, // 模拟是单向穿透弹，没有回程和回程伤害。视觉在弹体结束后补 Ahri_Q_mis_02 飞回施法者（速度用模拟去程 1550；wad AhriQReturnMissile.missileSpeed=60 不像飞回速度，推断）。不补假回程伤害。Ahri_Q_tar_02 不对齐，不播
    W: { cas: ['Ahri_W_cas', 'Ahri_W_weap_cas'], missile: 'Ahri_W_mis_02', dmgHit: 'Ahri_W_tar', dmgWindow: 1.5 }, // 模拟只打 2 团狐火（repeat.count=2），用伤害弹 Ahri_W_mis_02，不编第 3 团。没有 hit 精灵，命中走伤害挂钩
    E: { cas: 'Ahri_E_cas', missile: 'Ahri_E_mis', hit: 'Ahri_E_tar' },
    R: { cas: 'Ahri_R_cas', trail: 'Ahri_R_cas', missile: 'Ahri_R_mis_02', dmgHit: 'Ahri_R_Tar', dmgWindow: 1.5 }, // 模拟是一次冲刺 + then 弹，没有 3 层充能指示（R_Indicator_* / R_Ready_* 不播）
    buff: { stun: { key: 'Ahri_E_buf', at: CHEST } } as any, // 阿狸唯一的 stun 是魅惑
    // T-21 第三批（仅 VFXF）：AhriWSpeedBuff.mBuff.PersistentVfxs = Ahri_Q_Speed @ C_Buffbone_Glb_Center_Loc；模拟 W 的自身 ms buff（只认 1s 内放过 W 且无 data 的 ms）存在期间挂着
    buffF: { ms: { key: 'Ahri_Q_Speed', at: { bone: 'C_Buffbone_Glb_Center_Loc', h: 90 }, slot: 'W' } } as Record<string, { key: string; at: Spot; slot?: string }>,
    // 被动噬魂：听 passives.ts 的 Ahri.heal / Ahri.stacks。录屏仍可用 demoAhriPassive 强制触发视觉
    passive: { orb: 'Ahri_P', mis: 'Ahri_P_mis', tar: 'Ahri_P_tar_champion', heal: 'Ahri_P_Heal_champion' },
    idle: false,
  },
  Teemo: {
    attack: { cas: 'Teemo_BA_cas', missile: 'Teemo_BA_mis', hit: 'Teemo_BA_tar' },
    Q: { cas: 'Teemo_Q_cas', missile: 'Teemo_Q_mis', hit: 'Teemo_Q_tar' },
    W: {}, // 移速光环走 buff.ms，避免和 self 叠两次
    E: { missile: 'Teemo_E_mis', empowerHit: 'Teemo_E_Tar', poison: 'Teemo_E_Poison', poisonDur: 4 }, // 强化普攻换 E_mis；中毒光环持续 4s（常见描述，非 wad 读数，推断）
    R: { cas: 'Teemo_R_Cas', trapSet: 'Teemo_R_GroundImpact_Dust', trapIdle: { ally: ['Teemo_R_CollisionBox_Ring', 'Teemo_R_Firefly_GroundLight'], enemy: 'Teemo_R_CollisionBox_RingEnemy' }, trapBoom: 'Teemo_R_tar' }, // 模拟是在目标点放陷阱，没有弹体。缺 TeemoMushroom_Base_R_Arming / _Enemy，不替代。Teemo_R_Mis 未接（没有施法落点事件，不编飞行落点）
    buff: { blind: { key: 'Teemo_Q_debuf', at: { bone: 'head', h: 180 } }, ms: { key: ['Teemo_W_buf', 'Teemo_W_buf2'], at: GROUND }, slow: { key: 'Teemo_R_Debuff', at: GROUND } } as any,
    // 被动迷彩：听 passives.ts 的 Teemo.stealth / Teemo.ambush（#5 只置 u.stealthed，不改 vision.ts）。录屏仍可用 demoTeemoCamo
    passive: { buf: 'Teemo_P_Buf', cas: 'Teemo_P_cas' },
    idle: false,
  },
  Caitlyn: {
    critHit: 'Caitlyn_BA_Crit_tar', // T-21 第三批（仅 VFXF）：CaitlynCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中；弹体 Caitlyn_Crit_Mis 不换（同上）
    attack: { cas: 'caitlyn_BA_Cas', missile: 'Caitlyn_BA_mis', hit: 'caitlyn_BA_tar', bone: 'Buffbone_Cstm_Rifle_Barrel_Loc' },
    Q: { cas: 'caitlyn_Q_cas', missile: ['Caitlyn_Q_mis', 'Caitlyn_Q_mis2'], dmgHit: 'Caitlyn_Q_tar', dmgWindow: 1.2, bone: 'Buffbone_Cstm_Rifle_Barrel_Loc' }, // 没有 hit 精灵，命中走伤害挂钩。Q_mis / Q_mis2 是同一发的两层（wad CaitlynQ / CaitlynQ2）
    W: { trapSet: 'Caitlyn_W_trap_set', trapIdle: { ally: 'Caitlyn_W_trap_idle_ally', enemy: 'Caitlyn_W_Trap_idle_enemy' }, trapBoom: 'Caitlyn_W_Trap_Trigger' },
    E: { cas: 'Caitlyn_E_cas', missile: 'Caitlyn_E_mis', hit: 'caitlyn_E_Tar', trail: 'Caitlyn_E_ChildTrail' }, // also 后撤冲刺没有 vfx.trail 事件，update 里 tickDashTrails 会在 dash 期间挂 ChildTrail
    R: { cas: 'Caitlyn_R_Scope_Hologram', missile: ['Caitlyn_R_mis', 'Caitlyn_R_mis_child'], hit: 'Caitlyn_R_tar', lock: 1.0 },
    buff: { root: { key: 'Caitlyn_W_tar_debuf', at: GROUND } } as any,
    // 被动爆头：听 passives.ts 的 Caitlyn.stacks / Caitlyn.ready（本批不接射程翻倍）。录屏仍可用 demoCaitlynHeadshot
    passive: { cas: 'caitlyn_P_Cas', mis: 'Caitlyn_P_mis', tar: 'Caitlyn_P_headshot_tar', ready: 'Caitlyn_P_Ready_idle', weapon: 'Caitlyn_P_Ready_Weapon_indicator' },
    idle: false,
  },
  Vayne: {
    critHit: 'Vayne_BA_crit_tar', // T-21 第三批（仅 VFXF）：VayneCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中；弹体 Vayne_BA_Crit_Mis 不换（同上）
    attack: { missile: 'Vayne_BA_mis', hit: 'Vayne_BA_tar' },
    Q: { cas: 'Vayne_Q_cas', trail: 'Vayne_Q_cas' }, // Q_tar 只在 nextAttack（翻滚强化的那一下）播，不走通用 empowerHit（否则 W/R 窗口内每下都冒 Q_tar）
    W: { ring1: 'Vayne_W_Ring1', ring2: 'Vayne_W_Ring2', tar: 'Vayne_W_tar', stackReset: 3.5 }, // 模拟是 10s 强化普攻窗口，不是原版常驻银箭。只在 empower 窗口内叠层；第 3 下播 W_tar。重置 3.5s 为推断
    E: { missile: 'Vayne_E_mis', hit: 'Vayne_E_tar' },
    R: { bufs: ['Vayne_R_buf_chst', 'Vayne_R_buf_cntr', 'Vayne_R_buf_grnd'], missile: 'Vayne_R_mis', hit: 'Vayne_R_tar' }, // 大招隐身（R_cas_invisible*）模拟没有，不播。bufs 不走 generic self，避免和 vayneRSelf 叠两次
    buff: { nextAttack: { key: 'Vayne_Q_buf', at: GROUND }, stun: { key: 'Vayne_E_terrain_tar', at: GROUND } } as any, // 撞墙晕用 E_terrain_tar
    // 被动暗夜猎手：听 passives.ts 的 Vayne.hunter（on true/false）。录屏仍可用 demoVayneHunt 强制触发视觉
    passive: { speed: 'Vayne_P_speed_buf' },
    idle: false,
  },
  Thresh: {
    attack: { cas: ['Thresh_BA_trail', 'Thresh_BA_2_trail', 'Thresh_BA_3_trail'], hit: 'Thresh_BA_Tar_01' },
    Q: { cas: ['Thresh_Q_Cast', 'Thresh_Q_Blade_Cast'], missile: 'Thresh_Q_whip_beam', hit: 'Thresh_Q_stab_tar' },
    // 模拟 W 只给范围内友军套盾，没有灯笼实体；只播出手（敌我 lantern_cas）和护盾，不编灯笼落地/点击飞入
    W: { /* cas/self 走下面自定义，避免绿灯无选边、护盾不随 buff 结束 */ },
    E: { cas: ['Thresh_E_HookMesh', 'Thresh_E_glow'], cone: 'Thresh_E_mis', dmgHit: 'Thresh_E_mis_tar_01', dmgWindow: 0.6 },
    // 模拟是范围伤害+减速，没有穿墙眩晕。视觉：area 播 warning（敌我色），burst 后墙/倒刺/齿持续 4s = wad WallDuration
    R: { warn: 'Thresh_R_warning', wall: 'Thresh_R_wall', barbs: 'Thresh_R_wall_barbs', teeth: 'Thresh_R_wall_teeth', dur: 4 },
    buff: {} as any,
    // 被动灵魂：听 Thresh.soul（掉落）/ Thresh.souls（拾取）。掉落持续 8s 为 passives.ts extra.soulDuration（非 wad 读数）
    passive: { soul: 'Thresh_Soul', soulEnemy: 'Thresh_Soul_enemy', eat: 'Thresh_Soul_Eat', eatBuf: 'Thresh_Soul_Eat_buf', eatTrail: 'Thresh_Soul_Eat_Trail', soulDur: 8 },
    idle: true, // skin0 idleParticlesEffects：头/发焰 + 钩与地
  },
  Morgana: {
    attack: { cas: 'Morgana_BA_Cas', missile: 'Morgana_BA_Mis', hit: 'Morgana_BA_Tar' },
    Q: { cas: ['Morgana_Q_Cas', 'Morgana_Q_Cas_Trail'], missile: 'Morgana_Q_Mis', hit: 'Morgana_Q_Tar' },
    W: { cas: ['Morgana_W_Cas', 'Morgana_W_DirtCloud'] }, // 地面圈自定义：模拟每 0.5s 打 10 次（wad TickRate/WDuration=5s），只在第一次 area 挂圈，不叠 10 层
    E: { cas: 'Morgana_E_Cas' }, // 黑盾挂在 self 目标上，随 shield buff 结束
    R: { cas: 'Morgana_R_cas', ring: 'Morgana_R_Indicator_Ring', explode: 'Morgana_R_Tar_Explode' }, // area/burst 走自定义，避免和 generic 叠两次。第一次 burst 挂锁链，3s 后 also.burst 引爆（ChainDuration=3 wad）
    buff: { root: { key: 'Morgana_Q_Tar_Buf', at: GROUND } } as any,
    // 被动灵魂吸取：听 Morgana.drain
    passive: { heal: 'Morgana_P_Heal' },
    idle: false,
  },
  Braum: {
    critHit: 'Braum_BA_hit_crit_tar', // T-21 第三批（仅 VFXF）：BraumCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中
    attack: { cas: ['Braum_BA_Trail_01', 'Braum_BA_Trail_02', 'Braum_BA_Trail_03'], hit: 'Braum_BA_hit_tar_01' },
    Q: { cas: 'Braum_Q_Shield_cas', missile: 'Braum_Q_mis', hit: 'Braum_Q_hit_tar' },
    W: { cas: 'Braum_W_cas', land: 'Braum_W_Dash_Land', buf: 'Braum_W_Shield_buf' }, // 没有单独的冲刺拖尾键，不编。buf 不走 generic self，避免和落地挂钩叠两次
    E: { cas: 'Braum_E_Shield_cas' }, // 格挡火花没有事件，不播 Block_*。结束播 E_shield_end
    // 模拟是贯穿弹击飞，没有地面减速带，不播 R_Slow_Freeze 场地
    R: { cas: ['Braum_R_shield_cas', 'Braum_R_PBAOE_Cas'], missile: 'Braum_R_mis', hit: 'Braum_R_Firstknockup_tar' },
    buff: {} as any,
    // 被动震荡猛击：听 Braum.stacks / Braum.stun
    passive: { stacks: ['Braum_P_stack_1', 'Braum_P_stack_2', 'Braum_P_stack_3', 'Braum_P_stack_4'], warn: 'Braum_P_stack_3_warning', stun: 'Braum_P_Stun_tar', cdHit: 'Braum_P_coolddown_hit_tar' },
    idle: true, // 盾面宝石与双眼
  },
  Lucian: {
    attack: { missile: 'Lucian_AA_mis', hit: 'Lucian_AA_tar' },
    // Q 在 wad 里没有弹体键，是光束（LucianQ 无 mMissileEffectKey）。不把 Q_laser 挂到模拟的 8000 速弹上
    Q: { dmgHit: 'Lucian_Q_tar', dmgWindow: 0.5 },
    W: { missile: 'Lucian_W_mis', tar: 'Lucian_W_tar', tarChamp: 'Lucian_W_Tar_Champ', blow: 'Lucian_W_blowup' },
    E: { trail: 'Lucian_E_cas_trail' },
    R: { missile: 'Lucian_R_mis', tar: 'Lucian_R_tar', tarChamp: 'Lucian_R_Tar_Champ' },
    // 被动：听 Lucian.lightslinger / Lucian.shot / Lucian.vigilance。第二发模拟是立即伤害，视觉补弹体，速度 2800=wad LucianPassiveShot.missileSpeed，不补假伤害
    passive: { buf: 'Lucian_P_buf', bufRight: 'Lucian_P_buf_Right', shot: 'Lucian_P_missile_fx', shotHit: 'Lucian_AA_tar', vig: 'Lucian_P_Ally_Gun_Glow', shotSpeed: 2800 },
    idle: false, // idleParticlesEffects 的键是空，不挂
  },
  XinZhao: {
    critHit: 'XinZhao_BA_Crit_Tar', // T-21 第三批（仅 VFXF）：XinZhaoCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中
    // 普攻刀光 BA_01/02/03 交替，命中 BA_Tar（spell 的 mHitEffectKey）
    attack: { cas: ['XinZhao_BA_01', 'XinZhao_BA_02', 'XinZhao_BA_03'], hit: 'XinZhao_BA_Tar' },
    // 模拟是下次普攻击飞，不是原版三连戳。出手 Q_Cas，强化那一下播 Knockup_Tar / Q_Tar，不编 3 段扫击
    Q: { cas: 'XinZhao_Rework_Q_Cas', empowerHit: ['XinZhao_Base_Q_Knockup_Tar', 'XinZhao_Q_Tar'] },
    // 模拟是直线突刺减速，无扫击段。弹体用重做后的 Beam，命中 Thrust_tar / ThrustImpact
    W: { cas: ['XinZhao_Rework_W_WeaponGlow_Cas', 'XinZhao_Rework_W_BodySwirl_Cas'], missile: 'XinZhao_Rework_W_Beam', hit: ['XinZhao_W_Thrust_tar', 'XinZhao_W_ThrustImpact'] },
    // 冲锋+范围减速+自身攻速。拖尾 E_Cas，落地范围 Rework_E_AOE_Swirl_Tar，主目标 Primary_Target
    E: { trail: 'XinZhao_Rework_E_Cas', area: 'XinZhao_Rework_E_AOE_Swirl_Tar', burst: 'XinZhao_Rework_E_Primary_Target' },
    // 范围伤害+击退。模拟没有防远程护罩，不播 Immunity / Parry / BlockAttack
    R: { cas: ['XinZhao_Rework_R_Cas_01', 'XinZhao_Rework_R_Cas_02', 'XinZhao_Rework_R_Cas_03', 'XinZhao_Rework_R_Cas_04', 'XinZhao_Rework_R_CrecentShape_Cas', 'XinZhao_Rework_R_InnerRing_Cas'], area: 'XinZhao_R_IndicatorRing', burst: 'XinZhao_Rework_R_Tar' },
    // 被动果决：听 XinZhao.stacks / XinZhao.proc。只有 P_Heal，没有层数键
    passive: { heal: 'XinZhao_P_Heal' },
    // T-21 第三批（仅 VFXF）：Spell4 动画事件 VFX_Cas → XinZhao_R_Cas（骨骼 C_Buffbone_GLB_Layout_Loc，片头）；我们的 R clip = Spell4。与上面 Rework_R_Cas_* 同时播（都在 skin0 bin，同时播是推断）
    rCasF: { key: 'XinZhao_R_Cas', bone: 'C_Buffbone_GLB_Layout_Loc' },
  },
  LeeSin: {
    attack: { hit: 'LeeSin_BA_01' },
    // 音波命中后自动冲过去。弹 LeeSin_Q_mis_01，命中 Q_tar，冲刺拖尾 Q_Dash_Trail / Floor；无独立二段 Q
    Q: { missile: 'LeeSin_Q_mis_01', hit: 'LeeSin_Q_tar', trail: 'LeeSin_Q_Dash_Trail', dashFloor: 'LeeSin_Q_Dash_Floor', q2tar: 'Leesin_Q2_Tar' },
    // 模拟只给自己套盾，不冲向友军。不播 W_Dash_ToAlly_*，也不播铁意 W2
    W: { shield: 'LeeSin_W_shield_self' },
    // 模拟是一次范围伤害+减速，不是两段。出手 E_cas + 爆炸，命中 Debuff_onEnemy
    E: { cas: ['LeeSin_E_cas', 'LeeSin_E_AOE_Explosion'], dmgHit: 'LeeSin_E_Debuff_onEnemy', dmgWindow: 1.2 },
    // 踢飞击退（不撞人）
    R: { cas: 'LeeSin_R_kick_cas', hit: ['LeeSin_R_impact', 'LeeSin_R_unit_impact'] },
    // 被动疾风骤雨：听 LeeSin.flurry（on / stacks 2→0），左右拳 P_buf_L / P_buf_R
    passive: { bufL: 'LeeSin_P_buf_L', bufR: 'LeeSin_P_buf_R' },
    // T-21 第二批（仅 VFXF）：LeeSinETwoDebuff.mBuff 的 PersistentVfxs = [E_Debuff_onEnemy, E_Debuff_Cas]（无骨骼）；onEnemy 已由 dmgHit 播，这里补 Cas，挂在模拟 E 减速 buff 期间
    // slot: 只认施法者刚放过 E（1s 内）且 buff 不带 data 的减速（排除装备 / 召唤师技能 / 惩戒的减速，它们同样以李青为 src）
    buffF: { slow: { key: 'LeeSin_E_Debuff_Cas', at: GROUND, slot: 'E' } } as Record<string, { key: string; at: Spot; slot?: string }>,
    // T-21 第二批（仅 VFXF）：LeeSinCritAttack.mHitEffectKey = LeeSin_BA_crit_01；模拟 damage(isAttack, {crit:true}) 时替换普攻命中
    critHit: 'LeeSin_BA_crit_01',
  },
  Zed: {
    attack: { cas: ['Zed_BA_cas_1', 'Zed_BA_cas_2'], hit: 'Zed_BA_tar' },
    Q: { cas: 'Zed_Q_Cas', missile: 'Zed_Q_Mis', hit: 'Zed_Q_tar' },
    // 模拟把影子简化成本体位移 650。只播落点 W_tar 和冲刺时的 W_Mis，不编分身 / 互换 / 影子指示
    W: { trail: 'Zed_W_Mis', end: 'Zed_W_tar' },
    // 自身范围减速。不播 E_Cas_Shadow（没有影子）
    E: { cas: 'Zed_E_Cas', dmgHit: 'Zed_E_tar', dmgWindow: 1.0 },
    // 闪到英雄身后立刻结算 100% AD，无死亡印记延时。不播 DelayedDamage / buf_tell / pop_Kill
    R: { cas: 'Zed_R_cas', trail: 'Zed_R_Dash', hit: 'Zed_R_tar_Impact', start: 'Zed_R_cas' },
    // 被动轻蔑：听 Zed.contempt，目标低于 50% 生命时的额外伤害视觉
    passive: { proc: 'Zed_Passive_Proc_tar', stage: 'Zed_Passive_Stage1' },
    idle: true, // Zed_idle 挂在地面骨骼
  },
  Katarina: {
    attack: { cas: ['Katarina_BasicAttack1_BV2', 'Katarina_BasicAttack2_BV2'], hit: 'Katarina_BA_Tar' },
    // 模拟是单体弹+溅射，没有弹跳。弹 Q_mis，命中 Q_tar。落地匕首走被动事件
    Q: { missile: 'Katarina_Q_mis', hit: 'Katarina_Q_tar' },
    // 模拟是加速，落点在自己脚下（passives onSpellLand）。匕首同样走被动事件
    W: { mis: 'Katarina_W_mis', speed: 'Katarina_W_SpeedBoost' },
    E: { trail: 'Katarina_E_Trail_mis', burst: 'Katarina_E_Tar' },
    // 原地 15 段飞刀，引导 2.5 秒
    R: { cas: 'Katarina_R_cas', ring: 'Katarina_R_Indicator_Ring', mis: 'Katarina_R_mis', hit: 'Katarina_R_Tar', dur: 2.5 },
    // 被动：听 Katarina.dagger / pickup / reset。事件里没有坐标，落点用最近一次 Q 命中或 W 脚下（推断）
    passive: { dagger: 'Katarina_Dagger_Ground_Indicator', pickCas: 'Katarina_Dagger_PickUp_Cas', pickTar: 'Katarina_Dagger_PickUp_Tar', reset: 'katarina_spell_refresh_indicator' },
  },
  Sejuani: {
    attack: { cas: ['Sejuani_BA_01', 'Sejuani_BA_02'], hit: 'Sejuani_BA_tar' },
    // 模拟是冲锋击飞。出手 Q_cas，冲刺拖尾 Q_boar_trail，命中 Q_hit / Q_tar
    Q: { cas: 'Sejuani_Q_cas', trail: 'Sejuani_Q_boar_trail', burst: ['Sejuani_Q_hit', 'Sejuani_Q_tar'], dmgHit: ['Sejuani_Q_hit', 'Sejuani_Q_tar'], dmgWindow: 2.0 },
    // 模拟是一次扇形伤害+减速（两段合一）。只播第一段挥砍和命中，不编延迟的第二段 W2 抽打
    W: { cas: ['Sejuani_W1_WeaponSwipe', 'Sejuani_W_trail'], dmgHit: 'Sejuani_Temp_W_tar', dmgWindow: 0.8 },
    // 模拟直接眩晕，不叠冰霜层。不播 stack_1–3 / Max_Caster / marker / Temp_E_timer
    E: { missile: 'Sejuani_E_mis', hit: ['Sejuani_E_tar_BV2', 'Sejuani_E_Ring'] },
    // 直线命中眩晕+爆炸减速。命中播爆炸/套索/光环；未命中的 miss 键没有事件，不播
    R: { cas: 'Sejuani_R_cas', missile: 'Sejuani_R_mis', hit: ['Sejuani_R_explode_large', 'Sejuani_R_BolaExplode_large', 'Sejuani_R_aura_large'], hitGround: true },
    // 被动冰甲：听 Sejuani.frost / Sejuani.shatter。Activated_lvl2/3 没有等级对照，不按等级换键
    passive: { frost: 'Sejuani_P_Activated', brk: 'Sejuani_P_Buff_Break', shatter: 'Sejuani_Shatter' },
  },
  Amumu: {
    critHit: 'Amumu_BA_tar_crit', // T-21 第三批（仅 VFXF）：AmumuCritAttack.mSpell.mHitEffectKey；模拟 damage(isAttack,{crit:true}) 时替换普攻命中
    attack: { cas: 'Amumu_BA_Dust', hit: 'Amumu_BA_tar' },
    // 模拟是绷带眩晕+拉过去。弹 Q_mis，命中 Q_Tar，拉近时挂 Q_beam。不编第二段假绷带
    Q: { missile: 'Amumu_Q_mis', hit: 'Amumu_Q_Tar', trail: 'Amumu_Q_beam' },
    // 模拟是 10 秒 10 段伤害，不是开关。出手挂 Despair_Buf / AOE，每跳 Despairpool / W_tar
    W: { area: 'Amumu_W_Despairpool_tar', burst: 'Amumu_W_Despairpool_tar', dmgHit: 'Amumu_W_tar', dmgWindow: 10.5 },
    E: { cas: 'Amumu_E_Tantrum_cas', burst: 'Amumu_E_Tantrum_cas', dmgHit: 'Amumu_E_Tantrum_Tar', dmgWindow: 0.8 },
    R: { cas: ['Amumu_R_cas_01', 'Amumu_R_Body_Cas', 'Amumu_R_CurseBandages_cas'], area: 'Amumu_R_CurseBandages_Tar', burst: 'Amumu_R_CurseBandages_Tar', dmgHit: 'Amumu_R_buf_tar_01', dmgWindow: 1.5 },
    // 被动诅咒：听 Amumu.curse。维持特效按时长 3 秒（wad DebuffDuration 缺省 3）
    passive: { hit: 'Amumu_P_Shred_Hit', maintain: 'Amumu_P_Shred_Maintain', dur: 3 },
  },
};
export const CHAMPS = Object.keys(MAP) as (keyof typeof MAP)[];

interface Missile { p: Projectile; sys: SystemInstance[]; last: THREE.Vector3; q: THREE.Quaternion; slot: string }
export class ChampFx {
  rand = lcg(0xc4a3f1);
  defs: any = null; ready: Promise<void>;
  private missiles = new Map<number, Missile>();
  private auras = new Map<Buff, Attachment | null>();
  private idle = new Map<Unit, Attachment[]>();
  private marks = new Map<Unit, { until: number; a: Attachment | null }>();
  private mines: { x: number; z: number; last: number; ready: Attachment | null; team: number }[] = [];
  private walls = new Set<object>();
  private qAlt = new Map<Unit, number>();
  private atkAlt = new Map<Unit, number>();
  private lastCast = new Map<Unit, { slot: string; t: number }>();
  private spins = new Map<Unit, { until: number; a: Attachment | null }>();
  private frost = new Map<Unit, { until: number; a: Attachment | null }>();
  private yiHits = new Map<Unit, number>();
  private meditate = new Map<Unit, Attachment | null>();
  private granite = new Map<Unit, { lastHurt: number; up: boolean; a: Attachment | null }>();
  private graniteAt = 0;
  private soraQ: { x: number; z: number; aoe: SystemInstance | null; owner: Unit }[] = [];
  private soraE: { x: number; z: number; aoe: SystemInstance | null }[] = [];
  private soraP = new Map<Unit, Attachment | null>();
  private traps: { champ: string; x: number; z: number; last: number; idle: (Attachment | null)[]; team: number }[] = [];
  private vayneStacks = new Map<Unit, { t: Unit; n: number; last: number }>();
  private vayneRUntil = new Map<Unit, number>();
  private vayneP = new Map<Unit, Attachment | null>();
  private teemoCamo = new Map<Unit, Attachment | null>();
  private teemoAmbush = new Map<Unit, Attachment | null>();
  private threshSouls: { x: number; z: number; until: number; a: (Attachment | null)[] }[] = [];
  private morganaW: { x: number; z: number; until: number; a: Attachment | null }[] = [];
  private morganaR = new Map<Unit, { until: number; beams: (Attachment | null)[] }>();
  private braumMarks = new Map<Unit, Attachment | null>();
  private lucianLight = new Map<Unit, (Attachment | null)[]>();
  private lucianVig = new Map<Unit, Attachment | null>();
  private leeFlurry = new Map<Unit, (Attachment | null)[]>();
  private kataLand: { x: number; z: number }[] = [];
  private kataDaggers: { x: number; z: number; a: Attachment | null }[] = [];
  private sejuFrost = new Map<Unit, Attachment | null>();
  private amumuCurse = new Map<Unit, Attachment | null>();


  private sprites = new Map<VfxSprite, { champ: string; slot: string; k: string }>();
  /** 已经由本模块接管的旧精灵（gameApp 跳过） */
  oldSprites = new Set<VfxSprite>();
  private byTex = new Map<string, { champ: string; slot: string; k: string }[]>();
  private dashFx = new Map<Unit, Attachment | null>();
  /** 这个精灵事件是否由本模块接管（dash 拖尾事件是 {...sprite} 拷贝，所以再按贴图名认一次；同一 tex 可能对应多个 k，prefer 用于冲刺拖尾） */
  info(s: VfxSprite | undefined, prefer?: string) {
    if (!s) return undefined;
    const exact = this.sprites.get(s); if (exact) return exact;
    const arr = this.byTex.get((s as any).tex); if (!arr?.length) return undefined;
    if (prefer) return arr.find(x => x.k === prefer) ?? arr[0];
    return arr[0];
  }
  isOld(s: VfxSprite | undefined) { return !!this.defs && !!this.info(s); }
  log: { t: number; champ: string; kind: string; key: string; system?: string; sound?: string; ok: boolean }[] = [];
  time = 0; alpha = 1; W: World | null = null;
  /** 只播这些英雄（其余英雄仍走旧精灵） */
  /** 单位蒙皮网格（VfxPrimitiveAttachedMesh Avatar） */
  skinOf?: (u: Unit) => THREE.SkinnedMesh | null;
  /** T-21：表现层动作状态（gameApp 注入，只读；仅 VFXF 用） */
  animOf?: (u: Unit) => 'idle' | 'run' | 'action' | undefined;
  private lastCrit = new Map<Unit, number>();
  private annieIdle = new Map<Unit, Attachment>();
  constructor(public svfx: StructureVfx, public bone: BoneFn, public ground: (x: number, z: number) => number, public sound: SoundFn, public viewerTeam: () => number, public dedupe: (champ: string) => Set<string>) {
    this.ready = svfx.loadPack('champions').then(c => { this.defs = c.defs; });
  }
  managed(u: Unit | null | undefined): u is Unit { return !!u && u.kind === 'champion' && !!u.def && !!this.defs?.champions?.[u.def.id] && u.def.id in MAP; }
  /** 本局英雄定义：记下它们的旧精灵对象（gameApp 遇到这些精灵就不画旧特效） */
  register(defs: { id: string; spells: any }[]) {
    for (const d of defs) {
      if (!(d.id in MAP)) continue;
      for (const [slot, cfg] of Object.entries<any>(d.spells ?? {})) {
        // byTex 记下同一 tex 的全部 k：墨菲特 Q/W/E/R 共用 hard_glow，拷贝事件靠 prefer:'trail' 认拖尾
        const walk = (o: any, k: string) => { if (!o || typeof o !== 'object') return; if (typeof o.tex === 'string') { this.oldSprites.add(o); const rec = { champ: d.id, slot, k }; this.sprites.set(o, rec); const arr = this.byTex.get(o.tex) ?? []; arr.push(rec); this.byTex.set(o.tex, arr); } for (const [kk, v] of Object.entries(o)) if (kk !== 'on') walk(v, kk); };
        walk(cfg?.vfx, 'vfx'); walk(cfg?.then?.vfx, 'then'); walk(cfg?.also?.vfx, 'also'); walk(cfg?.projectile, 'projectile');
      }
    }
  }
  // ---------- 基础 ----------
  /** gap/vfx_ingame：被 WR 风格特效（src/render/wrfx）接管的特效键，这里不再播原版系统（声音照旧走 GameSound） */
  readonly skip = new Set<string>();
  private path(champ: string, key: string, team?: number) {
    if (this.skip.has(key)) return undefined; // gap/vfx_ingame
    const ch = this.defs?.champions?.[champ]; if (!ch) return undefined;
    if (team === 200 && ch.keysRed?.[key]) return ch.keysRed[key] as string; // 红方皮肤 bin 的 ResourceResolver（与 skin0 键同名、系统路径可能不同）
    return ch.keys?.[key] as string | undefined;
  }
  private spot(u: Unit, s: Spot, out: THREE.Vector3) {
    const b = s.bone ? this.bone(u, s.bone) : null; if (b) return out.copy(b);
    return out.set(u.x, this.ground(u.x, u.z) + (s.h ?? 0), u.z);
  }
  private sfx(champ: string, sys: any, x: number, z: number, kind: string, key: string) {
    for (const n of [sys?.soundOnCreate, sys?.soundPersistent]) {
      if (!n || this.dedupe(champ).has(n)) continue; // 同名事件已由 GameSound（config/audio_map.json）在同一帧播过
      this.sound(champ, n, [x, z]); this.log.push({ t: this.time, champ, kind, key, sound: n, ok: true });
    }
  }
  /** 在固定点 / 跟随函数上播一次 */
  play(champ: string, key: string, kind: string, follow: () => { pos: THREE.Vector3; quat?: THREE.Quaternion } | null, extra: any = {}) {
    const p = this.path(champ, key, extra.team); if (!p) { this.svfx.cache.missing.add(`${champ}:${key}`); this.log.push({ t: this.time, champ, kind, key, ok: false }); return null; }
    const inst = this.svfx.playSystem(p, false, { follow, rand: this.rand, ground: this.ground, ...extra });
    this.log.push({ t: this.time, champ, kind, key, system: p.split('/').pop(), ok: !!inst }); if (this.log.length > 600) this.log.splice(0, 200);
    if (inst) { const a = follow(); this.sfx(champ, inst.def, a?.pos.x ?? 0, a?.pos.z ?? 0, kind, key); }
    return inst;
  }
  at(x: number, z: number, h = 0, yaw?: number) { const pos = new THREE.Vector3(x, this.ground(x, z) + h, z); const q = yaw === undefined ? undefined : new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw); return () => ({ pos, quat: q }); }
  /** 跟随单位挂载（src/render/vfx 的 attach 接口） */
  attachUnit(champ: string, key: string, kind: string, u: Unit, s: Spot, opts: any = {}) {
    const p = this.path(champ, key, opts.team ?? u.team); if (!p) { this.svfx.cache.missing.add(`${champ}:${key}`); this.log.push({ t: this.time, champ, kind, key, ok: false }); return null; }
    const a = this.svfx.attach(p, { pos: o => { if (!u.alive) return false; this.spot(u, s, o); return true; }, yaw: () => u.face, skinned: () => this.skinOf?.(u) ?? null }, { rand: this.rand, ground: this.ground, ...opts });
    this.log.push({ t: this.time, champ, kind, key, system: p.split('/').pop(), ok: !!a });
    if (a) this.sfx(champ, a.inst.def, u.x, u.z, kind, key);
    return a;
  }
  private side(champ: string, key: string, team: number, skinTeam?: number) {
    const suf = team === this.viewerTeam() ? ['_green', '_Green'] : ['_red', '_Red'];
    for (const s of suf) { if (this.path(champ, key + s, skinTeam)) return key + s; }
    return key;
  }

  // ---------- 模拟挂钩（只读） ----------
  hook(W: World) {
    this.W = W; this.clear(); const self = this;
    const ah = W.attackHit.bind(W);
    W.attackHit = function (u: Unit, t: Unit) { const was = t.alive; const nextAtk = !!u.buffs.find(b => b.kind === 'nextAttack'); const empowered = nextAtk || !!u.buffs.find(b => b.kind === 'empower'); const r = ah(u, t); if (was && self.managed(u)) self.onAttackHit(u, t, empowered, nextAtk); return r; } as any;
    const dmg = W.damage.bind(W);
    W.damage = function (src: Unit | null, t: Unit, raw: number, type: any, isAttack?: boolean, ...rest: any[]) {
      const was = t.alive;
      const r = (dmg as any)(src, t, raw, type, isAttack, ...rest);
      if (VFXF && isAttack && rest[0]?.crit && src) self.lastCrit.set(src, W.time); // T-21：普攻暴击（只读）
      if (was && raw > 0 && !isAttack && self.managed(src)) self.onSpellDamage(src, t);
      if (was && r > 0 && self.managed(t) && t.def!.id === 'Yasuo') self.onYasuoHurt(t, src, r);
      if (was && r > 0 && self.managed(t) && t.def!.id === 'Malphite') self.onMalphiteHurt(t);
      return r;
    } as any;
  }
  private onAttackHit(u: Unit, t: Unit, empowered = false, nextAtk = false) {
    const c = u.def!.id; const ch = this.spot(t, CHEST, new THREE.Vector3()); const f = () => ({ pos: t.alive ? this.spot(t, CHEST, ch) : ch });
    const critNow = VFXF && this.lastCrit.get(u) === this.W?.time && !!(MAP as any)[c]?.critHit; // T-21 第三批：模拟本次普攻掷出暴击 → 命中换成 <英雄>CritAttack.mHitEffectKey
    if (critNow && (c === 'Lux' || c === 'Yasuo')) { this.lastCrit.delete(u); this.play(c, (MAP as any)[c].critHit, 'attackCritHit', f, { team: u.team }); }
    if (c === 'Lux') { if (!critNow) this.play(c, MAP.Lux.attack.hit, 'attackHit', f, { team: u.team }); const m = this.marks.get(t); if (m && m.until > this.time) { m.a?.end(); this.marks.delete(t); this.play(c, MAP.Lux.passive.pop, 'passivePop', f, { team: u.team }); } }
    if (c === 'Yasuo' && !critNow) this.play(c, MAP.Yasuo.attack.hit, 'attackHit', f, { team: u.team });
    if (c === 'Jinx') this.play(c, MAP.Jinx.attack.hit, 'attackHit', f, { team: u.team });
    if (c !== 'Lux' && c !== 'Yasuo' && c !== 'Jinx') {
      const atk = (MAP as any)[c]?.attack;
      if (c === 'MasterYi' && atk?.hit) {
        const hits: string[] = Array.isArray(atk.hit) ? atk.hit : [atk.hit];
        this.play(c, hits[Math.max(0, (this.atkAlt.get(u) ?? 1) - 1) % hits.length], 'attackHit', f, { team: u.team });
      } else if (VFXF && (MAP as any)[c]?.critHit && this.lastCrit.get(u) === this.W?.time) { this.lastCrit.delete(u); this.play(c, (MAP as any)[c].critHit, 'attackCritHit', f, { team: u.team }); }
      else if (atk?.hit) this.playKeys(c, atk.hit, 'attackHit', f, { team: u.team });
      if (empowered) for (const slot of ['Q', 'W', 'E', 'R']) { const m = (MAP as any)[c]?.[slot]; if (m?.empowerHit) this.playKeys(c, m.empowerHit, slot + 'empowerHit', f, { team: u.team }); }
    }
    if (c === 'Ashe') this.asheFreeze(t, u);
    if (c === 'MasterYi') this.yiDouble(u, t);
    if (c === 'Vayne') {
      if (nextAtk) this.play('Vayne', 'Vayne_Q_tar', 'Qtar', f, { team: u.team });
      this.vayneSilver(u, t);
    }
    if (c === 'Teemo' && empowered) {
      const d = MAP.Teemo.E.poisonDur;
      this.attachUnit('Teemo', MAP.Teemo.E.poison, 'Epoison', t, GROUND, { duration: d, end: 'fade', fadeOut: 0.3, team: u.team }); // 4s 常见中毒时长，推断
    }
  }
  private onSpellDamage(u: Unit, t: Unit) {
    const c = u.def!.id;
    if (c === 'Lux' && (t.kind === 'champion' || t.kind === 'minion' || t.kind === 'monster')) {
      const m = this.marks.get(t); const until = this.time + MAP.Lux.passive.dur;
      if (m && m.a && !m.a.done) { m.until = until; }
      else { const rec = { until, a: null as Attachment | null }; this.marks.set(t, rec); rec.a = this.attachUnit('Lux', MAP.Lux.passive.mark, 'passiveMark', t, GROUND, { active: () => (this.marks.get(t) === rec && rec.until > this.time), end: 'fade', fadeOut: 0.3 }); }
    }
    const last = this.lastCast.get(u); const ch = this.spot(t, CHEST, new THREE.Vector3()); const f = () => ({ pos: t.alive ? this.spot(t, CHEST, ch) : ch });
    if (last) {
      const m = (MAP as any)[c]?.[last.slot]; const win = m?.dmgWindow ?? 1.2;
      if (m?.dmgHit && this.time - last.t < win) this.playKeys(c, m.dmgHit, last.slot + 'dmgHit', f, { team: u.team });
    }
  }

  // ---------- 亚索被动护盾（只读视觉） ----------
  private flow = new Map<Unit, { moveT: number; lastX: number; lastZ: number; ready: boolean; shield: { until: number; left: number; a: Attachment | null } | null }>();
  private flowAt = 0;
  private yasuoCharge(u: Unit) { const c = MAP.Yasuo.passive.charge; return u.level >= 13 ? c[2] : u.level >= 7 ? c[1] : c[0]; }
  private yasuoShieldAmt(u: Unit) { const p = MAP.Yasuo.passive; const k = Math.max(0, Math.min(1, (u.level - 1) / 17)); return p.shield0 + (p.shield18 - p.shield0) * k; }
  private onYasuoHurt(u: Unit, src: Unit | null, dealt: number) {
    if (!src || (src.kind !== 'champion' && src.kind !== 'monster')) return;
    const st = this.flow.get(u);
    if (st?.shield) { st.shield.left -= dealt; if (st.shield.left <= 0) this.breakYasuoShield(u, true); return; }
    if (st?.ready) this.startYasuoShield(u, dealt);
  }
  private startYasuoShield(u: Unit, firstHit = 0) {
    let st = this.flow.get(u);
    if (!st) { st = { moveT: 0, lastX: u.x, lastZ: u.z, ready: false, shield: null }; this.flow.set(u, st); }
    if (st.shield) { st.shield.a?.end(); st.shield = null; }
    st.ready = false; st.moveT = 0;
    const left = this.yasuoShieldAmt(u) - firstHit;
    if (left <= 0) { this.play('Yasuo', MAP.Yasuo.passive.burst, 'Pburst', this.at(u.x, u.z, 0, u.face), { team: u.team }); return; } // 这一下已经超过护盾量，只播破裂
    const rec = { until: this.time + MAP.Yasuo.passive.duration, left, a: null as Attachment | null };
    st.shield = rec;
    rec.a = this.attachUnit('Yasuo', MAP.Yasuo.passive.activate, 'Pshield', u, GROUND, { active: () => { const s = this.flow.get(u); return !!s?.shield && s.shield === rec && u.alive && this.time < rec.until; }, end: 'fade', fadeOut: 0.35, team: u.team });
  }
  private breakYasuoShield(u: Unit, burst: boolean) {
    const st = this.flow.get(u); if (!st?.shield) return;
    st.shield.a?.end(); st.shield = null; st.ready = false; st.moveT = 0;
    if (burst && u.alive) this.play('Yasuo', MAP.Yasuo.passive.burst, 'Pburst', this.at(u.x, u.z, 0, u.face), { team: u.team });
  }
  /** 录屏用：强制触发护盾视觉（不改模拟）。burstAfter 秒后播破裂；0 则只出现护盾、等满 5 秒自己收。 */
  demoYasuoShield(u: Unit, burstAfter = 1.8) {
    this.startYasuoShield(u, 0);
    if (burstAfter > 0) this.later(burstAfter, () => this.breakYasuoShield(u, true));
  }
  /** T-21：安妮待机火（RAW_Idle1 动画事件）。只在表现层 idle 状态挂；进入 run / action 淡出 */
  private allDone(a: Attachment[]) { for (let i = 0; i < a.length; i++) if (!a[i].done) return false; return true; }
  private anyUnitHas(W: World, b: Unit['buffs'][number]) { const us = W.units; for (let i = 0; i < us.length; i++) if (us[i].buffs.includes(b)) return true; return false; }
  /** r3_aram_alloc：离 u 最近的满足条件的英雄（单遍；严格 < 保留先出现者，等价于原来 filter().sort(距离)[0] 的稳定排序取首） */
  private nearestChamp(W: World, u: Unit, ally: boolean, hpMax: number): Unit | undefined {
    let best: Unit | undefined, bd = 0; const us = W.units;
    for (let i = 0; i < us.length; i++) {
      const o = us[i]; if (!o.alive || o.kind !== 'champion') continue;
      if (ally) { if (o.team !== u.team || o === u || !(o.hp / o.maxHp <= hpMax)) continue; } else if (o.team === u.team) continue;
      const d = Math.hypot(o.x - u.x, o.z - u.z); if (!best || d < bd) { best = o; bd = d; }
    }
    return best;
  }
  private stepAnnieIdle(W: World) {
    if (!this.animOf) return;
    for (const u of W.units) {
      if (!this.managed(u) || u.def!.id !== 'Annie') continue;
      const cur = this.annieIdle.get(u); const idle = u.alive && this.animOf(u) === 'idle';
      if (cur && !cur.done) continue;
      if (!idle) { if (cur) this.annieIdle.delete(u); continue; }
      const fx = MAP.Annie.faithful;
      const a = this.attachUnit('Annie', fx.idleFire, 'faithfulIdleFire', u, { bone: fx.bone, h: 110 }, { active: () => u.alive && this.animOf?.(u) === 'idle', end: 'fade', fadeOut: 0.25, team: u.team });
      if (a) this.annieIdle.set(u, a);
    }
  }
  private stepYasuoFlow(W: World, dt: number) {
    for (const u of W.units) {
      if (!this.managed(u) || u.def!.id !== 'Yasuo') continue;
      let st = this.flow.get(u);
      if (!st) { st = { moveT: 0, lastX: u.x, lastZ: u.z, ready: false, shield: null }; this.flow.set(u, st); }
      if (!u.alive) { if (st.shield) this.breakYasuoShield(u, false); st.ready = false; st.moveT = 0; st.lastX = u.x; st.lastZ = u.z; continue; }
      if (st.shield) { if (this.time >= st.shield.until) { st.shield.a?.end(); st.shield = null; } st.lastX = u.x; st.lastZ = u.z; continue; } // 到期只收护盾，破裂特效只在被打爆时播
      const dist = Math.hypot(u.x - st.lastX, u.z - st.lastZ); st.lastX = u.x; st.lastZ = u.z;
      const need = this.yasuoCharge(u);
      if (dist > 1) st.moveT = Math.min(need, st.moveT + dt);
      else st.moveT = Math.max(0, st.moveT - dt); // 站着掉能量（推断）
      st.ready = st.moveT >= need - 1e-6;
    }
  }

  onEvent(e: GameEvent) {
    if (!this.defs) return;
    if (e.t === 'anim' && this.managed(e.u)) this.onCast(e.u, e.clip);
    else if (e.t === 'vfx') { const o = this.info(e.s, e.follow?.dash ? 'trail' : undefined); if (o) this.onSpellFx(o, e); }
    else if (e.t === 'cone') {
      const o = this.info(e.s); if (!o) return;
      const owner = this.W!.units.find(u => u.kind === 'champion' && u.def?.id === o.champ && u.alive && Math.hypot(u.x - e.x, u.z - e.z) < 200) ?? null;
      const m = (MAP as any)[o.champ]?.[o.slot]; const keys = !m?.cone ? [] : Array.isArray(m.cone) ? m.cone : [m.cone];
      for (const k of keys) this.play(o.champ, k, o.slot + 'cone', this.at(e.x, e.z, 0, e.face), { team: owner?.team });
      if (owner) this.lastCast.set(owner, { slot: o.slot, t: this.time });
    }
    else if (e.t === 'kill' && e.victim.kind === 'champion') {
      for (const u of [e.killer, ...e.assists]) if (this.managed(u) && u.def!.id === 'Jinx' && u.alive) {
        this.attachUnit('Jinx', MAP.Jinx.passive.onKill, 'passiveKill', u, GROUND, {});
        this.attachUnit('Jinx', MAP.Jinx.passive.buff, 'passive', u, GROUND, { duration: MAP.Jinx.passive.dur, end: 'fade', fadeOut: 0.4 });
      }
      const k = e.killer;
      if (this.managed(k) && k.def!.id === 'MasterYi' && k.alive && k.buffs.some(b => b.kind === 'as' || b.kind === 'ms'))
        this.attachUnit('MasterYi', MAP.MasterYi.R.onKill, 'Rkill', k, GROUND, {});
    }
    else if (e.t === 'passive') this.onPassive(e); // 程序2 已发只读 { t:'passive', u, key, on?, target?, amount? }。阿狸/提莫/凯特琳尚未实现，钩子先留着
  }
  private onCast(u: Unit, clip: string) {
    const c = u.def!.id;
    if (c === 'Lux') {
      if (clip === 'Q') for (const x of MAP.Lux.Q.cast) this.attachUnit(c, x.key, 'Qcast', u, { bone: x.bone, h: 150 }, {});
      if (clip === 'R') { this.attachUnit(c, MAP.Lux.R.cast, 'Rcast', u, GROUND, {}); this.luxRFrom(u); } // 光束系统从施法开始播（timeBeforeFirstEmission=1s 对齐出手）
    }
    if (c === 'Yasuo') {
      if (clip === 'attack') { const tt = MAP.Yasuo.attack.trailT; const at = this.at(u.x, u.z, 0, u.face); setTimeout0(this, tt, () => this.play(c, MAP.Yasuo.attack.trail, 'attackTrail', at, { team: u.team })); }
      if (clip === 'Q') { const n = (this.qAlt.get(u) ?? 0); this.qAlt.set(u, n + 1); this.attachUnit(c, MAP.Yasuo.Q.cast[n % 2], 'Qcast', u, GROUND, {}); }
      if (clip === 'R') { this.attachUnit(c, MAP.Yasuo.R.glow, 'Rglow', u, GROUND, { duration: 1.5, end: 'fade' }); }
    }
    if (c === 'Jinx') {
      if (clip === 'attack') { const t = u.windup?.target ?? u.target; const d = t ? Math.hypot(t.x - u.x, t.z - u.z) : 500; const k = d < 300 ? 'PointBlank' : d < 450 ? 'Short' : d < 560 ? 'Medium' : 'Long';
        this.attachUnit(c, MAP.Jinx.attack.cas + k, 'attackCas', u, { bone: MAP.Jinx.attack.bone, h: 110 }, {}); }
      if (clip === 'W') this.attachUnit(c, MAP.Jinx.W.cast, 'Wcast', u, { bone: MAP.Jinx.W.bone, h: 110 }, {});
      if (clip === 'R') this.attachUnit(c, MAP.Jinx.R.cast, 'Rcast', u, { bone: MAP.Jinx.R.bone, h: 130 }, {});
    }
    if (c === 'MasterYi' && clip === 'attack') {
      const eOn = !!u.buffs.find(b => b.kind === 'empower');
      const rOn = !!u.buffs.find(b => b.kind === 'as' || b.kind === 'ms');
      const atk = MAP.MasterYi.attack;
      const keys = eOn && rOn ? atk.casSC : eOn ? atk.casWuju : atk.cas;
      const key = keys[(this.atkAlt.get(u) ?? 0) % keys.length];
      this.atkAlt.set(u, (this.atkAlt.get(u) ?? 0) + 1);
      this.attachUnit(c, key, 'attackcas', u, GROUND, {});
    }
    if (c !== 'Lux' && c !== 'Yasuo' && c !== 'Jinx') {
      if (clip === 'Q' || clip === 'W' || clip === 'E' || clip === 'R') this.lastCast.set(u, { slot: clip, t: this.time });
      const slot = clip === 'attack' ? 'attack' : clip;
      const m = (MAP as any)[c]?.[slot];
      if (c === 'MasterYi' && slot === 'attack') { /* 刀光已在上面按 E/R 选过 */ }
      else if (m?.cas) {
        const keys: string[] = Array.isArray(m.cas) ? m.cas : [m.cas];
        // 普攻多套出手交替；技能的 cas 数组是同时播的几层（例：伊泽瑞尔 R 弓 + 护手光）
        if (slot === 'attack' && keys.length > 1) {
          const key = keys[(this.atkAlt.get(u) ?? 0) % keys.length];
          this.atkAlt.set(u, (this.atkAlt.get(u) ?? 0) + 1);
          this.attachUnit(c, key, slot + 'cas', u, m.bone ? { bone: m.bone, h: 130 } : GROUND, {});
        } else {
          for (const key of keys) this.attachUnit(c, key, slot + 'cas', u, m.bone ? { bone: m.bone, h: 130 } : GROUND, {});
        }
      }
      if (c === 'Caitlyn' && clip === 'R') this.caitRLock(u);
      if (c === 'Thresh' && clip === 'W') this.attachUnit(c, this.side(c, 'Thresh_Lantern_cas', u.team), 'Wcas', u, GROUND, { team: u.team });
      if (c === 'Lucian' && clip === 'Q') this.attachUnit(c, this.side(c, 'Lucian_Q_laser', u.team), 'Qcas', u, GROUND, { team: u.team, duration: 0.6, end: 'fade', fadeOut: 0.15 });
      if (c === 'Katarina' && clip === 'W') this.kataW(u);
      if (c === 'Katarina' && clip === 'R') this.kataR(u);
      if (c === 'Amumu' && clip === 'W') this.amumuWAura(u);
      if (VFXF && c === 'Ashe' && clip === 'Q') { const fx = MAP.Ashe.qCasF; this.attachUnit(c, fx.key, 'faithfulQcas', u, { bone: fx.bone, h: 0 }, { team: u.team }); }
      if (VFXF && c === 'XinZhao' && clip === 'R') { const fx = MAP.XinZhao.rCasF; this.attachUnit(c, fx.key, 'faithfulRcas', u, { bone: fx.bone, h: 0 }, { team: u.team }); }
      if (VFXF && c === 'Annie' && clip === 'attack') { const fx = MAP.Annie.faithful; this.attachUnit(c, fx.atkCas, 'faithfulAtkCas', u, { bone: fx.bone, h: 110 }, { team: u.team }); }
    }
  }
  /** 模拟发的技能精灵事件（config/spells.json 的 vfx 键）→ 原版系统 */
  private onSpellFx(o: { champ: string; slot: string; k: string }, e: Extract<GameEvent, { t: 'vfx' }>) {
    const { champ: c, slot } = o; const W = this.W!; const nearOwner = (aliveOnly: boolean) => W.units.find(u => u.kind === 'champion' && u.def?.id === c && (!aliveOnly || u.alive) && Math.hypot(u.x - e.x, u.z - e.z) < 2000) ?? null;
    const owner = e.follow ?? nearOwner(true) ?? nearOwner(false); const team = owner?.team;
    const near = (x: number, z: number) => W.units.find(u => u.alive && Math.hypot(u.x - x, u.z - z) < 1) ?? null;
    const chestAt = (x: number, z: number) => { const t = near(x, z); const v = new THREE.Vector3(x, this.ground(x, z) + 100, z); return () => ({ pos: t && t.alive ? this.spot(t, CHEST, v) : v, skin: t && t.alive ? this.skinOf?.(t) ?? null : null }); };
    if (c === 'Lux') {
      if (slot === 'R' && o.k === 'hit') this.play(c, MAP.Lux.R.hit, 'Rhit', chestAt(e.x, e.z), { team });
      if (slot === 'W' && o.k === 'self' && owner && e.follow) {
        const self = e.follow.kind === 'champion' && e.follow.def?.id === 'Lux'; // 'self' 精灵事件对每个套上护盾的单位各发一次
        this.play(c, self ? 'Lux_W_sound_self' : 'Lux_W_sound_ally', 'Wsound', this.at(e.follow.x, e.follow.z), { team });
        // 护盾 buff 在模拟里没有 src：按这条精灵事件（每个套上护盾的单位一条）挂到该单位，护盾破/到期即淡出
        const t = e.follow; const b = [...t.buffs].reverse().find(b => b.kind === 'shield');
        if (b) this.attachUnit(c, MAP.Lux.W.shield, 'Wshield', t, GROUND, { active: () => t.alive && t.buffs.includes(b), end: 'fade', fadeOut: 0.3 });
        if (self) this.luxW(e.follow);
      }
      if (slot === 'E' && o.k === 'area' && owner) this.luxE(owner, e.x, e.z);
      if (slot === 'E' && o.k === 'burst') this.luxENova(e.x, e.z);
    }
    if (c === 'Yasuo') {
      if (slot === 'Q' && o.k === 'hit') this.play(c, MAP.Yasuo.Q.hit, 'Qhit', chestAt(e.x, e.z), { team });
      if (slot === 'E' && o.k === 'trail' && e.follow) { const u = e.follow; this.attachUnit(c, MAP.Yasuo.E.dash, 'Edash', u, GROUND, { active: () => !!u.dash, end: 'stop' }); }
      if (slot === 'E' && o.k === 'burst') this.play(c, MAP.Yasuo.E.hit, 'Ehit', this.at(e.x, e.z, 100), { team });
      if (slot === 'R' && o.k === 'start' && owner) this.play(c, MAP.Yasuo.R.slash, 'Rslash', this.at(e.x, e.z, 0, owner.face), { team });
      if (slot === 'R' && o.k === 'area') { this.play(c, MAP.Yasuo.R.land, 'Rland', this.at(e.x, e.z), { team }); }
      if (slot === 'W' && o.k === 'wall') this.yasuoW(e.x, e.z);
    }
    if (c === 'Jinx') {
      if ((slot === 'W' || slot === 'R') && o.k === 'hit') this.play(c, slot === 'W' ? MAP.Jinx.W.hit : MAP.Jinx.R.hit, slot + 'hit', chestAt(e.x, e.z), { team });
      if (slot === 'E' && o.k === 'trap') this.jinxMine(e.x, e.z, owner);
      if (slot === 'E' && o.k === 'burst') { const m = this.mines.find(m => Math.hypot(m.x - e.x, m.z - e.z) < 1); if (m) { m.ready?.end(); this.mines.splice(this.mines.indexOf(m), 1); } this.play(c, MAP.Jinx.E.boom, 'Eboom', this.at(e.x, e.z), { team }); }
    }
    if (c !== 'Lux' && c !== 'Yasuo' && c !== 'Jinx') {
      const m = (MAP as any)[c]?.[slot];
      if (m) {
        if (o.k === 'hit' && m.hit) this.playKeys(c, m.hit, slot + 'hit', m.hitGround ? this.at(e.x, e.z) : chestAt(e.x, e.z), { team });
        if (o.k === 'area' && m.area) this.playKeys(c, m.area, slot + 'area', this.at(e.x, e.z, 0, owner?.face), { team });
        if ((o.k === 'area' || o.k === 'burst') && owner) this.lastCast.set(owner, { slot, t: this.time });
        if (o.k === 'area' && m.spin && owner) {
          let rec = this.spins.get(owner);
          if (!rec) { rec = { until: 0, a: null }; this.spins.set(owner, rec); }
          rec.until = this.time + 0.7;
          if (!rec.a || rec.a.done) rec.a = this.attachUnit(c, m.spin, slot + 'spin', owner, GROUND, { active: () => (this.spins.get(owner)?.until ?? 0) > this.time && owner.alive, end: 'fade', fadeOut: 0.25, team });
        }
        if (o.k === 'burst' && m.burst) this.playKeys(c, m.burst, slot + 'burst', this.at(e.x, e.z, 0, owner?.face), { team });
        if (o.k === 'start' && m.start) this.playKeys(c, m.start, slot + 'start', this.at(e.x, e.z, 0, owner?.face), { team });
        if (o.k === 'end' && m.end) this.playKeys(c, m.end, slot + 'end', this.at(e.x, e.z, 0, owner?.face), { team });
        if ((o.k === 'start' || o.k === 'end') && m.avatar && owner) this.attachUnit(c, m.avatar, slot + 'avatar', owner, CHEST, { team, duration: 1.0 });
        if (o.k === 'self' && m.self && e.follow) {
          const keys: string[] = Array.isArray(m.self) ? m.self : [m.self];
          for (const k of keys) this.attachUnit(c, k, slot + 'self', e.follow, GROUND, { team });
        }
        if (o.k === 'self' && m.selfPlay && e.follow) this.playKeys(c, m.selfPlay, slot + 'selfPlay', this.at(e.follow.x, e.follow.z, 0), { team });
        if (o.k === 'trail' && m.trail && e.follow) this.tickDashTrail(e.follow);
        if (o.k === 'trap' && (m.trapSet || m.trapIdle)) this.placeTrap(c, e.x, e.z, owner, m);
        if (o.k === 'burst' && m.trapBoom) this.boomTrap(c, e.x, e.z, owner, m);
      }
      if (c === 'Vayne' && slot === 'R' && o.k === 'self' && e.follow) this.vayneRSelf(e.follow);
      if (c === 'Malphite' && slot === 'Q' && o.k === 'hit' && owner) this.malphiteQReturn(owner, e.x, e.z);
      if (c === 'MasterYi' && slot === 'W' && o.k === 'self' && e.follow) this.yiMeditate(e.follow);
      if (c === 'MasterYi' && slot === 'R' && o.k === 'self' && e.follow) this.yiHighlander(e.follow);
      if (c === 'Soraka' && slot === 'Q' && o.k === 'area' && owner) this.sorakaQ(owner, e.x, e.z);
      if (c === 'Soraka' && slot === 'Q' && o.k === 'burst') this.sorakaQBurst(e.x, e.z, owner);
      if (c === 'Soraka' && slot === 'W' && o.k === 'self' && e.follow && owner) this.sorakaW(owner, e.follow);
      if (c === 'Soraka' && slot === 'E' && o.k === 'area') this.sorakaE(e.x, e.z, owner);
      if (c === 'Soraka' && slot === 'E' && o.k === 'burst') this.sorakaEBurst(e.x, e.z, owner);
      if (c === 'Thresh' && slot === 'W' && o.k === 'self' && e.follow) this.threshWShield(e.follow, owner);
      if (c === 'Thresh' && slot === 'R' && owner) this.threshR(owner, e.x, e.z, o.k);
      if (c === 'Morgana' && slot === 'W' && owner && (o.k === 'area' || o.k === 'burst')) this.morganaWZone(owner, e.x, e.z, o.k);
      if (c === 'Morgana' && slot === 'E' && o.k === 'self' && e.follow) this.morganaEShield(e.follow, owner);
      if (c === 'Morgana' && slot === 'R' && owner && (o.k === 'area' || o.k === 'burst')) this.morganaRPulse(owner, o.k);
      if (c === 'Braum' && slot === 'W' && o.k === 'self' && e.follow) this.braumWLand(e.follow, owner);
      if (c === 'Braum' && slot === 'E' && o.k === 'self' && e.follow) this.braumEShield(e.follow);
      if (c === 'Lucian' && (slot === 'W' || slot === 'R') && o.k === 'hit') this.lucianHitKey(slot, e.x, e.z, owner);
      if (c === 'XinZhao' && slot === 'R' && o.k === 'area' && owner) this.xinZhaoRRing(owner, e.x, e.z);
      if (c === 'LeeSin' && slot === 'Q' && o.k === 'hit') this.leeSinQHit(e.x, e.z, owner);
      if (c === 'LeeSin' && slot === 'W' && o.k === 'self' && e.follow) this.leeSinWShield(e.follow);
      if (c === 'Katarina' && slot === 'Q' && o.k === 'hit') this.kataMarkLand(e.x, e.z);
      if (c === 'Katarina' && slot === 'R' && (o.k === 'burst' || o.k === 'hit')) this.kataRTick(e.x, e.z, owner);
    }
  }
  /** 一个或一组键都播一次 */
  private playKeys(champ: string, keys: string | string[], kind: string, follow: () => { pos: THREE.Vector3; quat?: THREE.Quaternion } | null, extra: any = {}) {
    for (const k of (Array.isArray(keys) ? keys : [keys])) this.play(champ, k, kind, follow, extra);
  }
  // ---------- 拉克丝 ----------
  /** W：模拟里护盾瞬间套上、没有弹体；视觉补原版的去程/回程棱镜（速度 2200 = LuxPrismaticWaveMissile.missileSpeed，射程 1175 = 推断） */
  private luxW(u: Unit) {
    const sp = this.defs.champions.Lux.spells?.LuxPrismaticWaveMissile?.missileSpeed ?? 2200; const R = 1175;
    const x0 = u.x, z0 = u.z, f = u.face, dx = Math.sin(f), dz = Math.cos(f); const t0 = this.time, T = R / sp; const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f);
    const pos = new THREE.Vector3();
    this.play('Lux', MAP.Lux.W.missile, 'Wmis', () => { const k = (this.time - t0) / T; if (k >= 1) return null; const x = x0 + dx * R * k, z = z0 + dz * R * k; return { pos: pos.set(x, this.ground(x, z) + 100, z), quat: q }; }, { untilStopped: true, team: u.team });
    const ex = x0 + dx * R, ez = z0 + dz * R; const pos2 = new THREE.Vector3(); const qb = new THREE.Quaternion();
    setTimeout0(this, T, () => this.play('Lux', MAP.Lux.W.ret, 'Wret', () => {
      const k = (this.time - t0 - T) / T; if (k >= 1 || !u.alive) return null; const x = ex + (u.x - ex) * k, z = ez + (u.z - ez) * k;
      qb.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(u.x - ex, u.z - ez)); return { pos: pos2.set(x, this.ground(x, z) + 100, z), quat: qb };
    }, { untilStopped: true, team: u.team }));
  }
  private luxEPending: { x: number; z: number; aoe: SystemInstance | null }[] = [];
  /** E：模拟 = 施法 castTime 后在目标点放区域、0.6s 后引爆；视觉 = 弹体从拉克丝飞到目标点（飞行时间 = 模拟的 delay，推断），落地放敌我色光圈，引爆时 nova + 光圈淡出 */
  private luxE(u: Unit, x: number, z: number) {
    const x0 = u.x, z0 = u.z, t0 = this.time, T = 0.6 * 0.9; const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(x - x0, z - z0)); const pos = new THREE.Vector3();
    const rec = { x, z, aoe: null as SystemInstance | null }; this.luxEPending.push(rec);
    this.play('Lux', MAP.Lux.E.missile, 'Emis', () => { const k = (this.time - t0) / T; if (k >= 1) return null; const px = x0 + (x - x0) * k, pz = z0 + (z - z0) * k; return { pos: pos.set(px, this.ground(px, pz) + 100 + Math.sin(Math.PI * k) * 150, pz), quat: q }; }, { untilStopped: true, team: u.team });
    setTimeout0(this, T, () => { if (this.luxEPending.includes(rec)) rec.aoe = this.play('Lux', this.side('Lux', MAP.Lux.E.aoe, u.team, u.team), 'Eaoe', this.at(x, z), { untilStopped: true, team: u.team }); });
  }
  private luxENova(x: number, z: number) {
    const i = this.luxEPending.findIndex(r => Math.hypot(r.x - x, r.z - z) < 1); if (i >= 0) { const r = this.luxEPending[i]; this.luxEPending.splice(i, 1); r.aoe?.fadeOut(0.35); }
    this.play('Lux', MAP.Lux.E.nova, 'Enova', this.at(x, z)); // team 在 luxENova 里没有施法者，用 skin0
  }
  // ---------- 亚索 ----------
  private yasuoW(x: number, z: number) {
    const W = this.W!; const wall = W.walls.find((w: any) => !this.walls.has(w) && (Math.hypot((w.x1 + w.x2) / 2 - x, (w.z1 + w.z2) / 2 - z) < 2 || Math.hypot(w.x1 - x, w.z1 - z) < 2)); if (!wall) return;
    this.walls.add(wall); const w: any = wall; const cx = (w.x1 + w.x2) / 2, cz = (w.z1 + w.z2) / 2;
    const u = W.units.find(o => o.kind === 'champion' && o.def?.id === 'Yasuo' && o.team === w.team) ?? null; const rank = Math.max(1, Math.min(5, u?.spells[1]?.rank ?? 1));
    const yaw = Math.atan2(w.z1 - w.z2, -(w.x1 - w.x2)) ; // 墙法线 = 施法方向（模拟里墙垂直于施法方向放；bin 里墙沿局部 X 展开、+Z 前进）
    const key = w.team === this.viewerTeam() ? MAP.Yasuo.W.wall + rank : MAP.Yasuo.W.wallEnemy + rank;
    if (u) this.attachUnit('Yasuo', MAP.Yasuo.W.activate, 'Wactivate', u, GROUND, {});
    if (!VFXF) { this.play('Yasuo', key, 'Wwall', this.at(cx, cz, 0, u ? u.face : yaw), { untilStopped: true, active: () => W.walls.includes(wall) && W.time < w.until, end: 'fade', fadeOut: 0.4, team: u?.team }); return; }
    // vfx/faithful：
    //  - 朝向取模拟墙的两个端点（= 施法瞬间的方向），不再取亚索「现在」的朝向（施放后转身墙会跟着转）；
    //  - 位置按 bin 的 YasuoW_VisualMis / YasuoWMovingWallMisVis 移动参数（AcceleratingMovement 初速 850、加速度 −1200、最低 10）从施法点往前推，
    //    推到模拟墙的位置（施法点前 200，src/game/sim/spells.ts）就停（≈0.30 秒）。原版按这组参数会一路滑到 ≈300 后再以 10/秒蠕动，
    //    但模拟里墙是静止的 200，视觉不越过挡弹判定位置（要完全一致得改模拟，需牵手拍板）；
    //  - 收尾按 bin：系统发射器 lifetime 3.25 自然结束 + particleLinger，WallLife 4 秒到期时 stop()，不再用自制的 0.4 秒整体淡出；
    //  - 敌方弹道被这面墙挡下时，在挡下点播 Yasuo_W_Windwall_big_impact（bin 有这个系统，原代码没播；触发点按模拟的挡弹判定，推断）。
    const fx0 = Math.sin(yaw), fz0 = Math.cos(yaw), D = 200, V0 = 850, A = -1200, VMIN = 10;
    const tMin = (V0 - VMIN) / -A, dAt = (t: number) => t <= tMin ? V0 * t + 0.5 * A * t * t : V0 * tMin + 0.5 * A * tMin * tMin + VMIN * (t - tMin);
    const t0 = this.time, pos = new THREE.Vector3(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const follow = () => { const d = Math.min(D, dAt(this.time - t0)); const px = cx - fx0 * (D - d), pz = cz - fz0 * (D - d); return { pos: pos.set(px, this.ground(px, pz), pz), quat: q }; };
    this.play('Yasuo', key, 'Wwall', follow, { untilStopped: true, active: () => W.walls.includes(wall) && W.time < w.until, end: 'stop', team: u?.team });
    this.wallRecs.push({ w, yaw, team: u?.team, prev: new Map() });
  }
  /** vfx/faithful：风墙挡弹的视觉（只读）：上一帧还活着、穿过墙线后死掉的敌方非防御塔弹道 = 被墙挡下（与 world.ts 同一个线段相交判定） */
  private wallRecs: { w: any; yaw: number; team?: number; prev: Map<any, [number, number]> }[] = [];
  private stepYasuoWallBlock(W: World) {
    if (!this.wallRecs.length) return;
    const d = (x1: number, z1: number, x2: number, z2: number, x3: number, z3: number) => (x2 - x1) * (z3 - z1) - (z2 - z1) * (x3 - x1);
    for (const r of this.wallRecs) {
      const w = r.w;
      for (const [p, [ax, az]] of r.prev) {
        if (p.alive && W.projectiles.includes(p)) continue;
        const bx = p.x, bz = p.z, d1 = d(w.x1, w.z1, w.x2, w.z2, ax, az), d2 = d(w.x1, w.z1, w.x2, w.z2, bx, bz);
        if (!(d1 * d2 <= 0 && d(ax, az, bx, bz, w.x1, w.z1) * d(ax, az, bx, bz, w.x2, w.z2) <= 0)) continue;
        const k = Math.abs(d1) / Math.max(1e-6, Math.abs(d1) + Math.abs(d2)), hx = ax + (bx - ax) * k, hz = az + (bz - az) * k;
        const inst = this.play('Yasuo', MAP.Yasuo.W.impact, 'Wimpact', this.at(hx, hz, 100, r.yaw), { team: r.team }); // 高度 100 = 弹道高度惯例（推断）
        // 系统的 soundOnCreate（Play_sfx_Yasuo_YasuoWMovingWall_hit）也在 audio_map 的亚索 W 里，play() 会当成「GameSound 已播」跳过；
        // 但模拟没有「风墙挡下」事件，GameSound 从来不播它，所以这里直接播
        const n = inst?.def?.soundOnCreate; if (n && this.dedupe('Yasuo').has(n)) { this.sound('Yasuo', n, [hx, hz]); this.log.push({ t: this.time, champ: 'Yasuo', kind: 'Wimpact', key: MAP.Yasuo.W.impact, sound: n, ok: true }); }
      }
      r.prev.clear();
      if (!W.walls.includes(w)) continue;
      for (const p of W.projectiles) if (p.alive && p.owner?.kind !== 'turret' && p.team !== w.team) r.prev.set(p, [p.x, p.z]);
    }
    this.wallRecs = this.wallRecs.filter(r => W.walls.includes(r.w));
  }
  // ---------- 金克丝 ----------
  private jinxMine(x: number, z: number, owner: Unit | null) {
    const m = this.mines.find(m => Math.hypot(m.x - x, m.z - z) < 1); if (m) { m.last = this.time; return; }
    const team = owner?.team ?? 100; const rec = { x, z, last: this.time, ready: null as Attachment | null, team }; this.mines.push(rec);
    this.play('Jinx', MAP.Jinx.E.set, 'Eset', this.at(x, z), { team });
    const p = this.side('Jinx', MAP.Jinx.E.ready, team, team);
    const pos = new THREE.Vector3(x, this.ground(x, z), z);
    rec.ready = this.svfx.attach(this.path('Jinx', p, team)!, { pos: o => { o.copy(pos); return true; } }, { rand: this.rand, ground: this.ground, active: () => this.mines.includes(rec) && this.time - rec.last < 1.3, end: 'fade', fadeOut: 0.3 });
    this.log.push({ t: this.time, champ: 'Jinx', kind: 'Eready', key: p, ok: !!rec.ready });
  }
  // ---------- 每帧 ----------
  private timers: { t: number; f: () => void }[] = []; private dueBuf: { t: number; f: () => void }[] = [];
  later(dt: number, f: () => void) { this.timers.push({ t: this.time + dt, f }); }
  update(W: World, alpha: number) {
    if (!this.defs) return; this.alpha = alpha; this.time = W.time;
    this.tickDashTrails();
    // r3_aram_alloc：到期回调——原地压缩 timers（保留 t > time 的，顺序不变；t 为 NaN 的与原来一样被丢弃），到期项进复用缓冲后按原顺序执行；先压缩后执行，回调里 later() 照样追加进 timers
    if (this.timers.length) {
      const ts = this.timers, d = this.dueBuf; d.length = 0; let w = 0; const now = this.time;
      for (let i = 0; i < ts.length; i++) { const x = ts[i]; if (x.t <= now) d.push(x); else if (x.t > now) ts[w++] = x; }
      ts.length = w; for (let i = 0; i < d.length; i++) d[i].f(); d.length = 0;
    }
    const dt = this.flowAt ? Math.max(0, this.time - this.flowAt) : 0; this.flowAt = this.time; this.stepYasuoFlow(W, dt); this.stepMalphiteShield(W, dt); this.stepSorakaP(W, dt); this.stepYasuoWallBlock(W);
    if (this.mines.length) { const a = this.mines; let w = 0; for (let i = 0; i < a.length; i++) { const m = a[i]; if (this.time - m.last < 1.3) a[w++] = m; } a.length = w; } // r3_aram_alloc：原地过滤
    if (this.traps.length) { const a = this.traps; let w = 0; for (let i = 0; i < a.length; i++) { const m = a[i]; if (this.time - m.last < 2.2) a[w++] = m; } a.length = w; }
    // 弹道
    for (const p of W.projectiles) if (p.alive && !this.missiles.has(p.id) && this.managed(p.owner)) this.onProjectile(p);
    for (const [id, m] of this.missiles) if (!m.p.alive || !W.projectiles.includes(m.p)) { this.onMissileEnd(m); this.missiles.delete(id); m.sys.forEach(s => s.kill()); /* P2-3：弹体结束立刻清空，命中 / 落地特效在 onMissileEnd 里另起系统 */ }
    // 身上 buff
    for (const u of W.units) {
      if (!u.alive || !u.buffs.length) continue;
      for (const b of u.buffs) {
        if (this.auras.has(b)) continue;
        // 治疗/护盾/下次普攻等 self buff 在 addBuff 时常常没有 src；用身上那个已接管的英雄自己当来源（不改模拟）
        const src = (b.src && this.managed(b.src)) ? b.src : (this.managed(u) && ['shield', 'dr', 'nextAttack', 'ms', 'as', 'empower'].includes(b.kind) ? u : null);
        if (!src) { this.auras.set(b, null); continue; }
        const c = src.def!.id as keyof typeof MAP; let raw = (MAP[c] as any).buff?.[b.kind];
        if (!raw && VFXF) { const f = (MAP[c] as any).buffF?.[b.kind]; const lc = this.lastCast.get(src); if (f && (!f.slot || (!b.data && !!lc && lc.slot === f.slot && this.time - lc.t < 1.0))) raw = f; } // buffF = 仅 VFXF 的新增挂件
        if (!raw) { this.auras.set(b, null); continue; }
        const list = (Array.isArray(raw) && raw[0] && typeof raw[0] === 'object' && 'at' in raw[0] ? raw : [raw]) as { key: string | string[]; at: Spot }[];
        const tu = u; let first: Attachment | null = null;
        for (const m of list) for (const key of (Array.isArray(m.key) ? m.key : [m.key])) {
          const a = this.attachUnit(c, key, 'buff:' + b.kind, u, m.at, { active: () => tu.alive && tu.buffs.includes(b), end: 'fade', fadeOut: 0.25, team: src.team }); // 用施法者皮肤，不用目标阵营（否则索拉卡 E 禁锢会在敌方身上变成 keysRed）
          if (!first) first = a;
        }
        this.auras.set(b, first);
        if (c === 'Yasuo' && b.kind === 'knockup') this.play(c, MAP.Yasuo.R.impact, 'Rimpact', () => ({ pos: this.spot(tu, CHEST, new THREE.Vector3()) }), { team: src.team });
      }
    }
    for (const [b, a] of this.auras) if (!a || a.done) { if (!this.anyUnitHas(W, b)) this.auras.delete(b); } // r3_aram_alloc：some 闭包 → 方法循环
    if (VFXF) this.stepAnnieIdle(W);
    // 常驻（拉克丝法杖）
    for (const u of W.units) {
      if (!this.managed(u) || !(MAP as any)[u.def!.id].idle) continue; const cur = this.idle.get(u);
      if (u.alive && (!cur || this.allDone(cur))) {
        const idle = this.defs.champions[u.def!.id].idle as { key: string; bone: string }[];
        this.idle.set(u, idle.map(x => this.attachUnit(u.def!.id, x.key, 'idle', u, { bone: x.bone, h: 150 }, { active: () => u.alive, end: 'stop' })).filter((a): a is Attachment => !!a));
      }
    }
  }

  /** 弹体结束：像艾希 E 这种 location 弹，spells.json 没有 hit 精灵，落地要靠这里播 explode/linger */
  private onMissileEnd(m: Missile) {
    const u = m.p.owner; if (!this.managed(u) || !m.slot) return;
    const cfg = (MAP as any)[u.def!.id]?.[m.slot];
    if (cfg?.hit && cfg.hitGround) this.playKeys(u.def!.id, cfg.hit, m.slot + 'hit', this.at(m.p.x, m.p.z), { team: u.team });
    if (u.def!.id === 'Ahri' && m.slot === 'Q' && cfg?.ret) this.ahriQReturn(u, m.p.x, m.p.z, cfg.retSpeed ?? 1550);
  }
  private onProjectile(p: Projectile) {
    const u = p.owner; const c = u.def!.id; const sp = u.def!.spells as any;
    let slot = ''; if (p.vfx && p.vfx === sp.basicAttack?.projectile) slot = 'attack'; else for (const s of ['Q', 'W', 'E', 'R']) if (p.vfx && (p.vfx === sp[s]?.vfx?.projectile || p.vfx === sp[s]?.then?.vfx?.projectile)) slot = s;
    const m = (MAP as any)[c]?.[slot]; const keys: string[] = [];
    if (m?.missile) keys.push(...(Array.isArray(m.missile) ? m.missile : [m.missile]));
    if (c === 'Jinx' && slot === 'R') keys.push(MAP.Jinx.R.booster);
    if (c === 'Teemo' && slot === 'attack' && u.buffs.some(b => b.kind === 'empower') && MAP.Teemo.E.missile) { keys.length = 0; keys.push(MAP.Teemo.E.missile); }
    if (c === 'Vayne' && slot === 'attack' && (this.vayneRUntil.get(u) ?? 0) > this.time && MAP.Vayne.R.missile) { keys.length = 0; keys.push(MAP.Vayne.R.missile); }
    const rec: Missile = { p, sys: [], last: new THREE.Vector3(p.x, this.ground(p.x, p.z) + 100, p.z), q: new THREE.Quaternion(), slot };
    const Y = new THREE.Vector3(0, 1, 0); const pos = new THREE.Vector3();
    const follow = () => {
      if (!p.alive) return null; const a = this.alpha; const x = p.px + (p.x - p.px) * a, z = p.pz + (p.z - p.pz) * a;
      const dx = p.homing ? p.homing.x - x : p.dx, dz = p.homing ? p.homing.z - z : p.dz; if (dx || dz) rec.q.setFromAxisAngle(Y, Math.atan2(dx, dz));
      const h = p.homing && p.homing.alive ? (() => { const v = this.spot(p.homing!, CHEST, new THREE.Vector3()); return v.y; })() : this.ground(x, z) + 100;
      return { pos: pos.set(x, Math.max(this.ground(x, z) + 60, h), z), quat: rec.q };
    };
    if (c === 'Lux' && slot === 'R') { this.missiles.set(p.id, rec); return; } // 光束已在施法时启动，这里不再播一次（否则 timeBeforeFirstEmission 再等 1s，出手和光束错开）
    for (const k of keys) { const s = this.play(c, k, 'missile:' + slot, follow, { untilStopped: true, team: u.team }); if (s) rec.sys.push(s); }
    this.missiles.set(p.id, rec);
  }
  /** R 射程：LuxR / LuxRMis 的 mCastRange（数组取最后一级），没有就 3400 */
  private luxRRange() {
    const sp = this.defs?.champions?.Lux?.spells?.LuxR ?? this.defs?.champions?.Lux?.spells?.LuxRMis ?? {};
    const r = sp.mCastRange; if (Array.isArray(r) && r.length) { const n = Number(r[r.length - 1]); if (n > 0) return n; }
    if (typeof r === 'number' && r > 0) return r; return 3400;
  }
  /** R：模拟是一发高速穿透弹；原版是从拉克丝到射程末端的光束（Lux_R_mis_beam），系统 lifetime 1.8s，主光束 timeBeforeFirstEmission=1s，所以必须从施法开始播。 */
  private luxRFrom(u: Unit) {
    const x0 = u.x, z0 = u.z, f = u.face, dx = Math.sin(f), dz = Math.cos(f); const L = this.luxRRange();
    const ex = x0 + dx * L, ez = z0 + dz * L;
    const s = new THREE.Vector3(x0, this.ground(x0, z0) + 100, z0), e = new THREE.Vector3(ex, this.ground(ex, ez) + 100, ez);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f);
    this.play('Lux', MAP.Lux.R.beam, 'Rbeam', () => ({ pos: s, quat: q }), { target: () => e, team: u.team });
    const mid = new THREE.Vector3().lerpVectors(s, e, 0.5); this.play('Lux', MAP.Lux.R.mid, 'Rmid', () => ({ pos: mid, quat: q }), { team: u.team });
  }

  // ---------- 艾希 / 墨菲特 / 易大师 / 索拉卡 ----------
  private asheFreeze(t: Unit, src: Unit) {
    const until = this.time + MAP.Ashe.passive.dur;
    const cur = this.frost.get(t);
    if (cur && cur.a && !cur.a.done) { cur.until = until; return; }
    const rec = { until, a: null as Attachment | null }; this.frost.set(t, rec);
    rec.a = this.attachUnit('Ashe', MAP.Ashe.passive.freeze, 'Pfreeze', t, GROUND, { active: () => this.frost.get(t) === rec && rec.until > this.time && t.alive, end: 'fade', fadeOut: 0.2, team: src.team });
  }
  /** Q 命中后视觉补回程碎石和自身加速（模拟只有目标减速，推断） */
  private malphiteQReturn(u: Unit, x: number, z: number) {
    const sp = this.defs?.champions?.Malphite?.spells?.SeismicShard?.missileSpeed ?? 1200;
    const t0 = this.time; const pos = new THREE.Vector3(); const q = new THREE.Quaternion();
    this.play('Malphite', MAP.Malphite.Q.ret, 'Qret', () => {
      const d = Math.hypot(u.x - x, u.z - z); const T = Math.max(0.15, d / sp);
      const k = (this.time - t0) / T; if (k >= 1) return null;
      const px = x + (u.x - x) * k, pz = z + (u.z - z) * k;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(u.x - x, u.z - z));
      return { pos: pos.set(px, this.ground(px, pz) + 100, pz), quat: q };
    }, { untilStopped: true, team: u.team });
    this.attachUnit('Malphite', MAP.Malphite.Q.speedBuff, 'Qms', u, GROUND, { duration: 3, end: 'fade', fadeOut: 0.3, team: u.team }); // 持续 3s：常见减速时长，推断
  }
  private malphiteCd(u: Unit) { const c = MAP.Malphite.passive.cd; return u.level >= 13 ? c[2] : u.level >= 7 ? c[1] : c[0]; }
  private onMalphiteHurt(u: Unit) {
    let st = this.granite.get(u);
    if (!st) { st = { lastHurt: this.time, up: false, a: null }; this.granite.set(u, st); }
    st.lastHurt = this.time; if (st.up) this.breakMalphiteShield(u);
  }
  private startMalphiteShield(u: Unit) {
    let st = this.granite.get(u);
    if (!st) { st = { lastHurt: this.time, up: false, a: null }; this.granite.set(u, st); }
    if (st.up) { st.a?.end(); }
    st.up = true;
    this.play('Malphite', MAP.Malphite.passive.refresh, 'Prefresh', this.at(u.x, u.z, 0, u.face), { team: u.team });
    st.a = this.attachUnit('Malphite', MAP.Malphite.passive.regen, 'Pshield', u, GROUND, { active: () => { const s = this.granite.get(u); return !!s?.up && s.a === st!.a && u.alive; }, end: 'fade', fadeOut: 0.3, team: u.team });
  }
  private breakMalphiteShield(u: Unit) {
    const st = this.granite.get(u); if (!st?.up) return;
    st.up = false; st.a?.end(); st.a = null; st.lastHurt = this.time;
    if (u.alive) this.play('Malphite', MAP.Malphite.passive.brk, 'Pbreak', this.at(u.x, u.z, 0, u.face), { team: u.team });
  }
  /** 录屏用：强制触发花岗岩护盾视觉（不改模拟、不吸收伤害）。breakAfter 秒后播破裂。 */
  demoMalphiteShield(u: Unit, breakAfter = 1.8) {
    this.startMalphiteShield(u);
    if (breakAfter > 0) this.later(breakAfter, () => this.breakMalphiteShield(u));
  }
  private stepMalphiteShield(W: World, _dt: number) {
    for (const u of W.units) {
      if (!this.managed(u) || u.def!.id !== 'Malphite') continue;
      let st = this.granite.get(u);
      if (!st) { st = { lastHurt: -1e9, up: false, a: null }; this.granite.set(u, st); } // 开局/第一次见到就有护盾
      if (!u.alive) { if (st.up) { st.up = false; st.a?.end(); st.a = null; } st.lastHurt = -1e9; continue; } // 复活后立刻再套上
      if (st.up) continue;
      if (this.time - st.lastHurt >= this.malphiteCd(u)) this.startMalphiteShield(u);
    }
  }
  private yiDouble(u: Unit, t: Unit) {
    const n = (this.yiHits.get(u) ?? 0) + 1; this.yiHits.set(u, n);
    if (n % MAP.MasterYi.passive.every !== 0) return;
    const eOn = !!u.buffs.find(b => b.kind === 'empower');
    const rOn = !!u.buffs.find(b => b.kind === 'as' || b.kind === 'ms');
    const trails = eOn && rOn ? ['MasterYi_P_Wuju_SC_Trail_1', 'MasterYi_P_Wuju_SC_Trail_2'] : eOn ? ['MasterYi_P_Wuju_Trail_1', 'MasterYi_P_Wuju_Trail_2'] : MAP.MasterYi.passive.trail;
    this.playKeys('MasterYi', trails, 'Ptrail', this.at(u.x, u.z, 0, u.face), { team: u.team });
    const ch = this.spot(t, CHEST, new THREE.Vector3());
    this.play('MasterYi', MAP.MasterYi.passive.hit, 'Phit', () => ({ pos: t.alive ? this.spot(t, CHEST, ch) : ch }), { team: u.team });
  }
  /** 冲刺拖尾：同一 tex 可能被多个技能的旧精灵共用（墨菲特 Q/W/E/R 都用 hard_glow），事件复制后又对不上原对象，所以按 u.dash 挂一次 */
  private tickDashTrail(u: Unit) {
    if (!u.dash || !u.alive || !this.managed(u)) return;
    const cur = this.dashFx.get(u); if (cur && !cur.done) return;
    const c = u.def!.id;
    for (const slot of ['Q', 'W', 'E', 'R']) {
      const key = (MAP as any)[c]?.[slot]?.trail;
      if (typeof key !== 'string') continue;
      this.dashFx.set(u, this.attachUnit(c, key, slot + 'trail', u, GROUND, { active: () => !!u.dash && u.alive, end: 'stop', team: u.team }));
      return;
    }
  }
  private tickDashTrails() { if (!this.W) return; for (const u of this.W.units) this.tickDashTrail(u); }

  /** 冥想：只挂一次 W_Buf，单位死亡或 channel/减伤结束就收（模拟死后清 buff、后续治疗不再跳） */
  private yiMeditate(u: Unit) {
    const cur = this.meditate.get(u); if (cur && !cur.done) return;
    const a = this.attachUnit('MasterYi', 'MasterYi_W_Buf', 'Wbuf', u, GROUND, { active: () => u.alive && (u.castLock > 0 || u.buffs.some(b => b.kind === 'dr')), end: 'fade', fadeOut: 0.2, team: u.team }); // dr 的 src 不一定是自己；W 跳 8 次共 4s，lock 只有 2s
    this.meditate.set(u, a);
  }
  private yiHighlander(u: Unit) {
    const rank = Math.max(1, Math.min(3, u.spells[3]?.rank ?? 1));
    const key = MAP.MasterYi.R.buf[rank - 1];
    const as = [...u.buffs].reverse().find(b => b.kind === 'as');
    this.attachUnit('MasterYi', key, 'Rbuf', u, GROUND, { active: () => u.alive && !!as && u.buffs.includes(as), end: 'fade', fadeOut: 0.3, team: u.team });
  }
  /** Q：模拟是 delay 0.5s 的地面区域（persistAfterDeath）；视觉补弹体，飞行时间 = 模拟 delay（推断），指示器按敌我绿/红 */
  private sorakaQ(u: Unit, x: number, z: number) {
    if (this.soraQ.some(r => Math.hypot(r.x - x, r.z - z) < 1)) return;
    const T = MAP.Soraka.Q.fly; const x0 = u.x, z0 = u.z, t0 = this.time;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(x - x0, z - z0)); const pos = new THREE.Vector3();
    const rec = { x, z, aoe: null as SystemInstance | null, owner: u }; this.soraQ.push(rec);
    this.play('Soraka', MAP.Soraka.Q.missile, 'Qmis', () => { const k = (this.time - t0) / T; if (k >= 1) return null; const px = x0 + (x - x0) * k, pz = z0 + (z - z0) * k; return { pos: pos.set(px, this.ground(px, pz) + 100 + Math.sin(Math.PI * k) * 80, pz), quat: q }; }, { untilStopped: true, team: u.team });
    rec.aoe = this.play('Soraka', this.side('Soraka', MAP.Soraka.Q.indicator, u.team, u.team), 'Qaoe', this.at(x, z), { untilStopped: true, team: u.team });
  }
  private sorakaQBurst(x: number, z: number, owner: Unit | null) {
    const i = this.soraQ.findIndex(r => Math.hypot(r.x - x, r.z - z) < 1);
    if (i >= 0) { const r = this.soraQ[i]; this.soraQ.splice(i, 1); r.aoe?.fadeOut?.(0.25); }
    const u = owner;
    if (u && u.alive) {
      this.attachUnit('Soraka', MAP.Soraka.Q.speed, 'Qms', u, GROUND, { duration: 2.5, end: 'fade', fadeOut: 0.3, team: u.team });
      this.attachUnit('Soraka', MAP.Soraka.Q.life, 'Qlife', u, GROUND, { duration: 2.5, end: 'fade', fadeOut: 0.3, team: u.team });
      const t0 = this.time; const sp = this.defs?.champions?.Soraka?.spells?.SorakaQReturnMissile?.missileSpeed ?? 1400;
      const pos = new THREE.Vector3(); const q = new THREE.Quaternion();
      this.play('Soraka', MAP.Soraka.Q.ret, 'Qret', () => {
        const d = Math.hypot(u.x - x, u.z - z); const T = Math.max(0.12, d / sp);
        const k = (this.time - t0) / T; if (k >= 1) return null;
        const px = x + (u.x - x) * k, pz = z + (u.z - z) * k;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(u.x - x, u.z - z));
        return { pos: pos.set(px, this.ground(px, pz) + 100, pz), quat: q };
      }, { untilStopped: true, team: u.team });
    }
  }
  /** W：模拟瞬间治疗，视觉补弹体（速度 1700 = SorakaWParticleMissile.missileSpeed） */
  private sorakaW(src: Unit, tgt: Unit) {
    const sp = MAP.Soraka.W.misSpeed; const x0 = src.x, z0 = src.z, t0 = this.time;
    const pos = new THREE.Vector3(); const q = new THREE.Quaternion();
    this.play('Soraka', MAP.Soraka.W.missile, 'Wmis', () => {
      const x1 = tgt.x, z1 = tgt.z; const d = Math.hypot(x1 - x0, z1 - z0); const T = Math.max(0.1, d / sp);
      const k = (this.time - t0) / T; if (k >= 1) return null;
      const px = x0 + (x1 - x0) * k, pz = z0 + (z1 - z0) * k;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(x1 - x0, z1 - z0));
      return { pos: pos.set(px, this.ground(px, pz) + 100, pz), quat: q };
    }, { untilStopped: true, team: src.team });
  }
  private sorakaE(x: number, z: number, owner: Unit | null) {
    if (this.soraE.some(r => Math.hypot(r.x - x, r.z - z) < 1)) return;
    const rec = { x, z, aoe: null as SystemInstance | null }; this.soraE.push(rec);
    const ally = !owner || owner.team === this.viewerTeam();
    const key = ally ? MAP.Soraka.E.rune : MAP.Soraka.E.runeEnemy;
    rec.aoe = this.play('Soraka', key, 'Erune', this.at(x, z), { untilStopped: true, team: owner?.team });
  }
  private sorakaEBurst(x: number, z: number, _owner: Unit | null) {
    const i = this.soraE.findIndex(r => Math.hypot(r.x - x, r.z - z) < 1);
    if (i >= 0) { const r = this.soraE[i]; this.soraE.splice(i, 1); r.aoe?.fadeOut?.(0.25); }
    // E_resolution 由 generic burst 播放（register 已走 also.vfx）
  }
  private stepSorakaP(W: World, _dt: number) {
    for (const u of W.units) {
      if (!this.managed(u) || u.def!.id !== 'Soraka') continue;
      const cur = this.soraP.get(u);
      if (!u.alive) { cur?.end(); this.soraP.delete(u); continue; }
      const al = this.nearestChamp(W, u, true, MAP.Soraka.passive.hp);
      const moving = al && Math.hypot(u.x - (u as any).px, u.z - (u as any).pz) > 0.4 && ((u.x - (u as any).px) * (al.x - u.x) + (u.z - (u as any).pz) * (al.z - u.z)) > 0;
      if (moving && al) {
        if (!cur || cur.done) this.soraP.set(u, this.attachUnit('Soraka', MAP.Soraka.passive.speed, 'Pspeed', u, GROUND, { active: () => this.soraP.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.25, team: u.team }));
      } else if (cur) { cur.end(); this.soraP.delete(u); }
    }
  }
  /** 录屏用：强制播救星加速视觉（不改模拟）。 */
  demoSorakaPassive(u: Unit, dur = 2.2) {
    const cur = this.soraP.get(u); cur?.end();
    const a = this.attachUnit('Soraka', MAP.Soraka.passive.speed, 'Pspeed', u, GROUND, { duration: dur, end: 'fade', fadeOut: 0.3, team: u.team });
    this.play('Soraka', MAP.Soraka.passive.cross, 'Pcross', this.at(u.x, u.z), { team: u.team });
    if (a) this.soraP.set(u, a);
  }


  // ---------- 第 3 批：阿狸 / 提莫 / 凯特琳 / 薇恩 ----------
  /** Q 回程只做视觉，不补回程伤害。速度用模拟去程 1550（推断）。 */
  private ahriQReturn(u: Unit, x: number, z: number, sp: number) {
    const t0 = this.time; const pos = new THREE.Vector3(); const q = new THREE.Quaternion();
    this.play('Ahri', MAP.Ahri.Q.ret, 'Qret', () => {
      if (!u.alive) return null;
      const d = Math.hypot(u.x - x, u.z - z); const T = Math.max(0.15, d / sp);
      const k = (this.time - t0) / T; if (k >= 1) return null;
      const px = x + (u.x - x) * k, pz = z + (u.z - z) * k;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(u.x - x, u.z - z));
      return { pos: pos.set(px, this.ground(px, pz) + 100, pz), quat: q };
    }, { untilStopped: true, team: u.team });
  }
  /** 被动只读事件。已接：Vayne.hunter、Ahri.heal/stacks、Caitlyn.stacks/ready、Teemo.stealth/ambush、Thresh.soul/souls、Morgana.drain、Braum.stacks/stun、Lucian.lightslinger/shot/vigilance、XinZhao.stacks/proc、LeeSin.flurry、Zed.contempt、Katarina.dagger/pickup/reset、Sejuani.frost/shatter、Amumu.curse。demo* 只给录屏用。 */
  private onPassive(e: { t: 'passive'; u: Unit; key: string; stacks?: number; on?: boolean; target?: Unit; amount?: number }) {
    const u = e.u; if (!u || !this.managed(u)) return;
    const c = u.def!.id; const p = (MAP as any)[c]?.passive;
    if (e.key === 'Vayne.hunter') {
      const cur = this.vayneP.get(u);
      if (e.on) {
        if (!cur || cur.done) this.vayneP.set(u, this.attachUnit('Vayne', MAP.Vayne.passive.speed, 'Pspeed', u, GROUND, { active: () => this.vayneP.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.25, team: u.team }));
      } else { cur?.end(); this.vayneP.delete(u); }
      return;
    }
    if (!p) return;
    const t = e.target;
    if (e.key === 'Ahri.heal') { this.play('Ahri', p.heal, 'Pheal', this.at(u.x, u.z), { team: u.team }); return; }
    if (e.key === 'Ahri.stacks') { this.play('Ahri', p.orb, 'Porb', this.at(u.x, u.z), { team: u.team }); return; }
    if (e.key === 'Teemo.stealth') {
      const cur = this.teemoCamo.get(u);
      if (e.on) {
        if (!cur || cur.done) this.teemoCamo.set(u, this.attachUnit('Teemo', MAP.Teemo.passive.cas, 'Pcas', u, GROUND, { active: () => this.teemoCamo.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.3, team: u.team }));
      } else { cur?.end(); this.teemoCamo.delete(u); }
      return;
    }
    if (e.key === 'Teemo.ambush') {
      const cur = this.teemoAmbush.get(u);
      if (e.on) {
        if (!cur || cur.done) this.teemoAmbush.set(u, this.attachUnit('Teemo', MAP.Teemo.passive.buf, 'Pbuf', u, GROUND, { active: () => this.teemoAmbush.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.3, team: u.team }));
      } else { cur?.end(); this.teemoAmbush.delete(u); }
      return;
    }
    if (e.key === 'Caitlyn.stacks' && e.on) {
      this.attachUnit('Caitlyn', p.ready, 'Pready', u, GROUND, { duration: 0.8, end: 'fade', fadeOut: 0.2, team: u.team });
      this.attachUnit('Caitlyn', p.weapon, 'Pweapon', u, { bone: 'Buffbone_Cstm_Rifle_Barrel_Loc', h: 130 }, { duration: 0.8, end: 'fade', fadeOut: 0.2, team: u.team });
      return;
    }
    if (e.key === 'Caitlyn.ready' && t) {
      this.play('Caitlyn', p.cas, 'Pcas', this.at(u.x, u.z, 0, u.face), { team: u.team });
      this.play('Caitlyn', p.tar, 'Ptar', this.at(t.x, t.z, 100), { team: u.team });
    }
    if (e.key === 'Thresh.soul') this.threshSoulDrop(u, t ?? u);
    if (e.key === 'Thresh.souls') this.threshSoulEat(u);
    if (e.key === 'Morgana.drain') this.play('Morgana', MAP.Morgana.passive.heal, 'Pheal', this.at(u.x, u.z), { team: u.team });
    if (e.key === 'Braum.stacks' && t) this.braumStack(u, t, e.stacks ?? 1);
    if (e.key === 'Braum.stun' && t) {
      if (e.on) this.play('Braum', MAP.Braum.passive.stun, 'Pstun', this.at(t.x, t.z, 100), { team: u.team });
      else this.play('Braum', MAP.Braum.passive.cdHit, 'Pcd', this.at(t.x, t.z, 100), { team: u.team });
    }
    if (e.key === 'Lucian.lightslinger') this.setLucianLight(u, !!e.on);
    if (e.key === 'Lucian.vigilance') this.lucianVigil(u, !!e.on);
    if (e.key === 'Lucian.shot' && t) this.lucianShot(u, t);
    if (e.key === 'XinZhao.proc') this.play('XinZhao', MAP.XinZhao.passive.heal, 'Pheal', this.at(u.x, u.z), { team: u.team });
    if (e.key === 'LeeSin.flurry') this.leeSinFlurry(u, !!e.on, e.stacks ?? 0);
    if (e.key === 'Zed.contempt' && t) this.zedContempt(u, t);
    if (e.key === 'Katarina.dagger') this.kataDagger(u, !!e.on);
    if (e.key === 'Katarina.pickup') this.kataPickup(u);
    if (e.key === 'Katarina.reset') this.play('Katarina', MAP.Katarina.passive.reset, 'Preset', this.at(u.x, u.z), { team: u.team });
    if (e.key === 'Sejuani.frost') this.sejuFrostArmor(u, !!e.on);
    if (e.key === 'Sejuani.shatter' && t) this.play('Sejuani', MAP.Sejuani.passive.shatter, 'Pshatter', this.at(t.x, t.z, 100), { team: u.team });
    if (e.key === 'Amumu.curse') this.amumuCurseOn(u, t, !!e.on);
  }
  demoAhriPassive(u: Unit, t?: Unit) {
    this.play('Ahri', MAP.Ahri.passive.orb, 'Porb', this.at(u.x, u.z), { team: u.team });
    this.play('Ahri', MAP.Ahri.passive.heal, 'Pheal', this.at(u.x, u.z), { team: u.team });
    if (t) this.play('Ahri', MAP.Ahri.passive.tar, 'Ptar', this.at(t.x, t.z, 100), { team: u.team });
  }
  demoTeemoCamo(u: Unit, dur = 2.2) {
    this.attachUnit('Teemo', MAP.Teemo.passive.cas, 'Pcas', u, GROUND, { duration: dur, end: 'fade', fadeOut: 0.3, team: u.team });
    this.attachUnit('Teemo', MAP.Teemo.passive.buf, 'Pbuf', u, GROUND, { duration: dur, end: 'fade', fadeOut: 0.3, team: u.team });
  }
  demoCaitlynHeadshot(u: Unit, t: Unit) {
    this.attachUnit('Caitlyn', MAP.Caitlyn.passive.ready, 'Pready', u, GROUND, { duration: 0.8, end: 'fade', fadeOut: 0.2, team: u.team });
    this.attachUnit('Caitlyn', MAP.Caitlyn.passive.weapon, 'Pweapon', u, { bone: 'Buffbone_Cstm_Rifle_Barrel_Loc', h: 130 }, { duration: 0.8, end: 'fade', fadeOut: 0.2, team: u.team });
    this.play('Caitlyn', MAP.Caitlyn.passive.cas, 'Pcas', this.at(u.x, u.z, 0, u.face), { team: u.team });
    const t0 = this.time; const x0 = u.x, z0 = u.z; const pos = new THREE.Vector3(); const q = new THREE.Quaternion();
    const sp = 3000; // wad CaitlynPassiveMissile.missileSpeed
    this.play('Caitlyn', MAP.Caitlyn.passive.mis, 'Pmis', () => {
      if (!t.alive) return null;
      const d = Math.hypot(t.x - x0, t.z - z0); const T = Math.max(0.08, d / sp);
      const k = (this.time - t0) / T; if (k >= 1) return null;
      const px = x0 + (t.x - x0) * k, pz = z0 + (t.z - z0) * k;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(t.x - x0, t.z - z0));
      return { pos: pos.set(px, this.ground(px, pz) + 100, pz), quat: q };
    }, { untilStopped: true, team: u.team });
    const T = Math.max(0.08, Math.hypot((t.x - x0), (t.z - z0)) / sp);
    this.later(T, () => this.play('Caitlyn', MAP.Caitlyn.passive.tar, 'Ptar', this.at(t.x, t.z, 100), { team: u.team }));
  }
  demoVayneHunt(u: Unit, dur = 2.2) {
    const cur = this.vayneP.get(u); cur?.end();
    const a = this.attachUnit('Vayne', MAP.Vayne.passive.speed, 'Pspeed', u, GROUND, { duration: dur, end: 'fade', fadeOut: 0.3, team: u.team });
    if (a) this.vayneP.set(u, a);
  }
  private stepVayneP(W: World, _dt: number) {
    for (const u of W.units) {
      if (!this.managed(u) || u.def!.id !== 'Vayne') continue;
      const cur = this.vayneP.get(u);
      if (!u.alive) { cur?.end(); this.vayneP.delete(u); continue; }
      const en = this.nearestChamp(W, u, false, 0);
      const moving = en && Math.hypot(u.x - (u as any).px, u.z - (u as any).pz) > 0.4 && ((u.x - (u as any).px) * (en.x - u.x) + (u.z - (u as any).pz) * (en.z - u.z)) > 0;
      if (moving && en) {
        if (!cur || cur.done) this.vayneP.set(u, this.attachUnit('Vayne', MAP.Vayne.passive.speed, 'Pspeed', u, GROUND, { active: () => this.vayneP.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.25, team: u.team }));
      } else if (cur) { cur.end(); this.vayneP.delete(u); }
    }
  }
  private vayneRSelf(u: Unit) {
    const b = [...u.buffs].reverse().find(b => b.kind === 'empower');
    this.vayneRUntil.set(u, b?.until ?? this.time + 8);
    for (const k of MAP.Vayne.R.bufs)
      this.attachUnit('Vayne', k, 'Rself', u, GROUND, { active: () => u.alive && !!b && u.buffs.includes(b), end: 'fade', fadeOut: 0.3, team: u.team });
  }
  private vayneSilver(u: Unit, t: Unit) {
    const fv = new THREE.Vector3(); const f = () => ({ pos: t.alive ? this.spot(t, CHEST, fv) : fv.set(t.x, this.ground(t.x, t.z) + 100, t.z) }); // 审查复测 M-1：跟随回调复用一个向量（同 477 / 510 行的写法），不再每帧 new
    if ((this.vayneRUntil.get(u) ?? 0) > this.time) this.play('Vayne', MAP.Vayne.R.hit, 'Rtar', f, { team: u.team });
    if (!u.buffs.some(b => b.kind === 'empower')) { this.vayneStacks.delete(u); return; } // 只在模拟的强化窗口内叠层（不是原版常驻银箭）
    let st = this.vayneStacks.get(u);
    if (!st || st.t !== t || this.time - st.last > MAP.Vayne.W.stackReset) st = { t, n: 0, last: this.time };
    st.n += 1; st.last = this.time; this.vayneStacks.set(u, st);
    if (st.n === 1) this.play('Vayne', MAP.Vayne.W.ring1, 'Wring1', f, { team: u.team });
    else if (st.n === 2) this.play('Vayne', MAP.Vayne.W.ring2, 'Wring2', f, { team: u.team });
    else { this.play('Vayne', MAP.Vayne.W.tar, 'Wtar', f, { team: u.team }); st.n = 0; }
  }
  private placeTrap(c: string, x: number, z: number, owner: Unit | null, m: any) {
    let rec = this.traps.find(r => r.champ === c && Math.hypot(r.x - x, r.z - z) < 1);
    if (rec) { rec.last = this.time; return; }
    const team = owner?.team ?? 100;
    rec = { champ: c, x, z, last: this.time, idle: [], team }; this.traps.push(rec);
    if (m.trapSet) this.playKeys(c, m.trapSet, 'trapSet', this.at(x, z), { team });
    const idleSpec = m.trapIdle;
    const keys: string[] = [];
    if (typeof idleSpec === 'string') keys.push(idleSpec);
    else if (idleSpec && typeof idleSpec === 'object') {
      const ally = team === this.viewerTeam();
      const raw = ally ? idleSpec.ally : idleSpec.enemy;
      keys.push(...(Array.isArray(raw) ? raw : raw ? [raw] : []));
    }
    const pos = new THREE.Vector3(x, this.ground(x, z), z);
    for (const key of keys) {
      const p = this.path(c, key, team);
      if (!p) { this.svfx.cache.missing.add(`${c}:${key}`); this.log.push({ t: this.time, champ: c, kind: 'trapIdle', key, ok: false }); continue; }
      const a = this.svfx.attach(p, { pos: o => { o.copy(pos); return true; } }, { rand: this.rand, ground: this.ground, active: () => this.traps.includes(rec!) && this.time - rec!.last < 2.2, end: 'fade', fadeOut: 0.3 });
      rec.idle.push(a);
      this.log.push({ t: this.time, champ: c, kind: 'trapIdle', key, system: p.split('/').pop(), ok: !!a });
    }
  }
  private boomTrap(c: string, x: number, z: number, owner: Unit | null, m: any) {
    const i = this.traps.findIndex(r => r.champ === c && Math.hypot(r.x - x, r.z - z) < 1);
    if (i >= 0) { this.traps[i].idle.forEach(a => a?.end()); this.traps.splice(i, 1); }
    if (m.trapBoom) this.playKeys(c, m.trapBoom, 'trapBoom', this.at(x, z), { team: owner?.team });
  }
  /** 锁定目标：commit() 不写 u.target，anim 时 windup 也已清空。按朝向取最近敌方英雄（推断）。指示器持续到 R 弹体出现或 lock 1.0s。 */
  private caitRTarget(u: Unit): Unit | null {
    const direct = u.target ?? u.windup?.target ?? (u as any).pending?.unit;
    if (direct?.alive && direct.team !== u.team) return direct;
    const W = this.W; if (!W) return null;
    const fx = Math.sin(u.face), fz = Math.cos(u.face);
    return W.units.filter(o => o.alive && o.kind === 'champion' && o.team !== u.team && (o.x - u.x) * fx + (o.z - u.z) * fz > 0)
      .sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z))[0] ?? null;
  }
  /** 锁定 1.0s = spells.json Caitlyn R.lock。指示器和瞄准梁按观战视角选敌我键。 */
  private caitRLock(u: Unit) {
    const t = this.caitRTarget(u); if (!t) return;
    const enemyView = this.viewerTeam() !== u.team;
    const floor = enemyView ? 'Caitlyn_R_Tar_Indicator_Floor_Enemy' : 'Caitlyn_R_Tar_Indicator_Floor';
    const overhead = enemyView ? 'Caitlyn_R_Tar_Indicator_Overhead_Enemy' : 'Caitlyn_R_Tar_Indicator_Overhead';
    const beam = enemyView ? 'Caitlyn_R_targetting_beam_Enemy' : 'Caitlyn_R_targetting_beam';
    const until = this.time + (MAP.Caitlyn.R.lock ?? 1);
    const active = () => t.alive && this.time < until && ![...this.missiles.values()].some(m => m.p.owner === u && m.slot === 'R');
    this.attachUnit('Caitlyn', floor, 'Rfloor', t, GROUND, { active, end: 'fade', fadeOut: 0.2, team: u.team });
    this.attachUnit('Caitlyn', overhead, 'Rover', t, { bone: 'C_Buffbone_Glb_Head_Loc', h: 180 }, { active, end: 'fade', fadeOut: 0.2, team: u.team });
    const s = new THREE.Vector3(), e = new THREE.Vector3();
    this.play('Caitlyn', beam, 'Rbeam', () => { if (!active() || !u.alive) return null; this.spot(u, { bone: 'Buffbone_Cstm_Rifle_Barrel_Loc', h: 130 }, s); return { pos: s }; }, { untilStopped: true, target: () => this.spot(t, CHEST, e), team: u.team });
  }

  // ---------- 第 4 批：锤石 / 莫甘娜 / 布隆 / 卢锡安 ----------
  private threshWShield(t: Unit, owner: Unit | null) {
    const b = [...t.buffs].reverse().find(b => b.kind === 'shield');
    if (!b) return;
    this.attachUnit('Thresh', 'Thresh_W_Shield', 'Wself', t, GROUND, { active: () => t.alive && t.buffs.includes(b), end: 'fade', fadeOut: 0.3, team: owner?.team ?? t.team });
  }
  private threshR(u: Unit, x: number, z: number, k: string) {
    const m = MAP.Thresh.R;
    if (k === 'area') {
      this.play('Thresh', this.side('Thresh', m.warn, u.team), 'Rwarn', this.at(x, z, 0, u.face), { team: u.team });
      return;
    }
    if (k !== 'burst') return;
    const until = this.time + m.dur;
    const live = () => this.time < until;
    const pos = this.at(x, z, 0, u.face);
    const barbs = this.side('Thresh', m.barbs, u.team);
    for (const [key, kind] of [[m.wall, 'Rwall'], [barbs, 'Rbarbs'], [m.teeth, 'Rteeth']] as const) {
      this.play('Thresh', key, kind, pos, { untilStopped: true, active: live, end: 'fade', fadeOut: 0.4, team: u.team });
    }
  }
  private threshSoulDrop(u: Unit, victim: Unit) {
    const p = MAP.Thresh.passive;
    const x = victim.x, z = victim.z, until = this.time + p.soulDur;
    const ally = u.team === this.viewerTeam();
    const key = ally ? p.soul : p.soulEnemy;
    const rec = { x, z, until, a: [] as (Attachment | null)[] };
    this.threshSouls.push(rec);
    const path = this.path('Thresh', key, u.team);
    if (path) rec.a.push(this.svfx.attach(path, { pos: o => { o.set(x, this.ground(x, z), z); return this.threshSouls.includes(rec) && this.time < rec.until; } }, { rand: this.rand, ground: this.ground, end: 'fade', fadeOut: 0.3 }));
    this.log.push({ t: this.time, champ: 'Thresh', kind: 'Psoul', key, ok: !!path });
  }
  private threshSoulEat(u: Unit) {
    const p = MAP.Thresh.passive;
    let best: typeof this.threshSouls[0] | undefined; let bestD = 1e9;
    for (const s of this.threshSouls) { const d = Math.hypot(s.x - u.x, s.z - u.z); if (d < bestD) { bestD = d; best = s; } }
    if (best) { this.threshSouls = this.threshSouls.filter(s => s !== best); best.a.forEach(a => a?.end()); }
    this.play('Thresh', p.eat, 'Peat', this.at(u.x, u.z), { team: u.team });
    this.attachUnit('Thresh', p.eatBuf, 'PeatBuf', u, GROUND, { duration: 0.8, end: 'fade', fadeOut: 0.2, team: u.team });
    this.attachUnit('Thresh', p.eatTrail, 'PeatTrail', u, GROUND, { duration: 0.8, end: 'fade', fadeOut: 0.2, team: u.team });
  }
  demoThreshSouls(u: Unit, at?: Unit, dur = 1.6) {
    const t = at ?? u;
    this.threshSoulDrop(u, t);
    this.later(dur, () => this.threshSoulEat(u));
  }
  private morganaWZone(u: Unit, x: number, z: number, k: string) {
    if (k === 'burst') return; // 伤害跳数不叠圈
    const exist = this.morganaW.find(s => Math.hypot(s.x - x, s.z - z) < 40 && s.until > this.time);
    if (exist) return;
    const until = this.time + 5; // wad WDuration
    const key = this.side('Morgana', 'Morgana_W_Tar', u.team);
    const rec: { x: number; z: number; until: number; a: Attachment | null } = { x, z, until, a: null };
    const path = this.path('Morgana', key, u.team);
    if (path) rec.a = this.svfx.attach(path, { pos: o => { o.set(x, this.ground(x, z), z); return this.morganaW.includes(rec) && this.time < rec.until; } }, { rand: this.rand, ground: this.ground, end: 'fade', fadeOut: 0.4 });
    this.morganaW.push(rec);
    this.log.push({ t: this.time, champ: 'Morgana', kind: 'Warea', key, ok: !!rec.a });
    this.later(5.05, () => { this.morganaW = this.morganaW.filter(s => s !== rec); rec.a?.end(); });
  }
  private morganaEShield(t: Unit, owner: Unit | null) {
    const b = [...t.buffs].reverse().find(b => b.kind === 'shield');
    if (!b) return;
    this.attachUnit('Morgana', 'Morgana_E_Tar', 'Eself', t, GROUND, { active: () => t.alive && t.buffs.includes(b), end: 'fade', fadeOut: 0.3, team: owner?.team ?? t.team });
  }
  private morganaRPulse(u: Unit, k: string) {
    const st = this.morganaR.get(u);
    if (k === 'area') {
      this.play('Morgana', MAP.Morgana.R.ring, 'Rarea', this.at(u.x, u.z, 0, u.face), { team: u.team, duration: 3, end: 'fade', fadeOut: 0.3 });
      this.play('Morgana', 'Morgana_R_Ground_shadow_tar', 'Rshadow', this.at(u.x, u.z), { team: u.team, duration: 3, end: 'fade', fadeOut: 0.3 });
      return;
    }
    if (k !== 'burst') return;
    if (st && st.until > this.time - 0.2) {
      // 第二次爆发（also，ChainDuration 3s）
      for (const a of st.beams) a?.end();
      this.morganaR.delete(u);
      this.play('Morgana', MAP.Morgana.R.explode, 'Rburst', this.at(u.x, u.z, 0, u.face), { team: u.team });
      this.play('Morgana', 'Morgana_R_Beam_Break', 'Rbreak', this.at(u.x, u.z), { team: u.team });
      return;
    }
    const until = this.time + 3;
    const beams: (Attachment | null)[] = [];
    const foes = this.W ? this.W.enemiesNear(u.team, u.x, u.z, 625).filter(t => t.kind === 'champion' || t.kind === 'minion' || t.kind === 'monster') : [];
    for (const t of foes) {
      beams.push(this.attachUnit('Morgana', 'Morgana_R_Beam', 'Rbeam', t, CHEST, { active: () => t.alive && (this.morganaR.get(u)?.until ?? 0) > this.time, end: 'fade', fadeOut: 0.2, team: u.team }));
      beams.push(this.attachUnit('Morgana', 'Morgana_R_Buff', 'Rbuf', t, GROUND, { active: () => t.alive && (this.morganaR.get(u)?.until ?? 0) > this.time, end: 'fade', fadeOut: 0.2, team: u.team }));
    }
    this.play('Morgana', 'Morgana_R_Initial_Mis', 'Rmis', this.at(u.x, u.z, 80, u.face), { team: u.team });
    this.morganaR.set(u, { until, beams });
  }
  demoMorganaDrain(u: Unit) {
    this.play('Morgana', MAP.Morgana.passive.heal, 'Pheal', this.at(u.x, u.z), { team: u.team });
  }
  private braumWLand(t: Unit, owner: Unit | null) {
    const src = owner ?? t;
    this.play('Braum', MAP.Braum.W.land, 'Wland', this.at(t.x, t.z), { team: src.team });
    const b = [...t.buffs].reverse().find(b => b.kind === 'dr');
    this.attachUnit('Braum', MAP.Braum.W.buf, 'Wself', t, GROUND, { active: () => t.alive && (!!b && t.buffs.includes(b)), end: 'fade', fadeOut: 0.3, team: src.team });
  }
  private braumEShield(u: Unit) {
    const b = [...u.buffs].reverse().find(b => b.kind === 'dr');
    if (!b) return;
    this.attachUnit('Braum', 'Braum_E_speed_buff', 'Ems', u, GROUND, { active: () => u.alive && u.buffs.includes(b), end: 'fade', fadeOut: 0.3, team: u.team });
    const left = Math.max(0.05, (b.until ?? this.time) - this.time);
    this.later(left, () => { if (u.alive) this.play('Braum', 'Braum_E_shield_end', 'Eend', this.at(u.x, u.z, 0, u.face), { team: u.team }); });
  }
  private braumStack(src: Unit, t: Unit, n: number) {
    const cur = this.braumMarks.get(t); cur?.end();
    const keys = MAP.Braum.passive.stacks;
    const key = keys[Math.max(0, Math.min(keys.length, n) - 1)];
    const rec = this.attachUnit('Braum', key, 'Pstack', t, { bone: 'C_Buffbone_Glb_Head_Loc', h: 180 }, { duration: 4, end: 'fade', fadeOut: 0.25, team: src.team });
    this.braumMarks.set(t, rec);
    if (n === 3) this.attachUnit('Braum', MAP.Braum.passive.warn, 'Pwarn', t, { bone: 'C_Buffbone_Glb_Head_Loc', h: 180 }, { duration: 4, end: 'fade', fadeOut: 0.25, team: src.team });
  }
  demoBraumPassive(u: Unit, t: Unit) {
    this.later(0.15, () => this.braumStack(u, t, 1));
    this.later(0.55, () => this.braumStack(u, t, 2));
    this.later(0.95, () => this.braumStack(u, t, 3));
    this.later(1.35, () => this.braumStack(u, t, 4));
    this.later(1.45, () => this.play('Braum', MAP.Braum.passive.stun, 'Pstun', this.at(t.x, t.z, 100), { team: u.team }));
  }
  private lucianHitKey(slot: 'W' | 'R', x: number, z: number, owner: Unit | null) {
    const m = MAP.Lucian[slot];
    const near = this.W?.units.find(o => o.alive && Math.hypot(o.x - x, o.z - z) < 80);
    const key = near?.kind === 'champion' ? m.tarChamp : m.tar;
    this.play('Lucian', key, slot + 'hit', this.at(x, z, 100), { team: owner?.team });
    if (slot === 'W') this.play('Lucian', (m as typeof MAP.Lucian.W).blow, 'Wblow', this.at(x, z), { team: owner?.team });
  }
  private setLucianLight(u: Unit, on: boolean) {
    const cur = this.lucianLight.get(u);
    if (!on) { cur?.forEach(a => a?.end()); this.lucianLight.delete(u); return; }
    if (cur?.some(a => a && !a.done)) return;
    const a = [
      this.attachUnit('Lucian', MAP.Lucian.passive.buf, 'Pbuf', u, { bone: 'buffbone_cstm_Darkgun', h: 110 }, { active: () => this.lucianLight.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.2, team: u.team }),
      this.attachUnit('Lucian', MAP.Lucian.passive.bufRight, 'PbufR', u, { bone: 'buffbone_cstm_Lightgun', h: 110 }, { active: () => this.lucianLight.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.2, team: u.team }),
    ];
    this.lucianLight.set(u, a);
  }
  private lucianVigil(u: Unit, on: boolean) {
    const cur = this.lucianVig.get(u);
    if (!on) { cur?.end(); this.lucianVig.delete(u); return; }
    if (cur && !cur.done) return;
    const a = this.attachUnit('Lucian', MAP.Lucian.passive.vig, 'Pvig', u, GROUND, { active: () => this.lucianVig.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.2, team: u.team });
    this.lucianVig.set(u, a);
  }
  private lucianShot(u: Unit, t: Unit) {
    const p = MAP.Lucian.passive;
    const x0 = u.x, z0 = u.z, t0 = this.time, sp = p.shotSpeed;
    const pos = new THREE.Vector3(); const q = new THREE.Quaternion();
    this.play('Lucian', p.shot, 'Pshot', () => {
      const dx = t.x - x0, dz = t.z - z0, d = Math.hypot(dx, dz) || 1, T = Math.max(0.08, d / sp);
      const k = (this.time - t0) / T; if (k >= 1) return null;
      const x = x0 + dx * k, z = z0 + dz * k;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(t.x - x0, t.z - z0));
      return { pos: pos.set(x, this.ground(x, z) + 100, z), quat: q };
    }, { untilStopped: true, team: u.team });
    const d = Math.hypot(t.x - x0, t.z - z0), T = Math.max(0.08, d / sp);
    this.later(T, () => this.play('Lucian', p.shotHit, 'PshotHit', this.at(t.x, t.z, 100), { team: u.team }));
  }
  demoLucianPassive(u: Unit, t: Unit) {
    this.setLucianLight(u, true);
    this.lucianVigil(u, true);
    this.later(0.35, () => this.lucianShot(u, t));
    this.later(2.2, () => { this.setLucianLight(u, false); this.lucianVigil(u, false); });
  }

  xinZhaoRRing(u: Unit, x: number, z: number) {
    const key = u.team === this.viewerTeam() ? 'XinZhao_R_IndicatorRing' : 'XinZhao_R_IndicatorRing_enemy';
    this.play('XinZhao', key, 'Rarea', this.at(x, z, 0, u.face), { team: u.team });
  }

  leeSinQHit(x: number, z: number, owner: Unit | null) {
    const m = MAP.LeeSin.Q;
    this.play('LeeSin', m.dashFloor, 'Qfloor', this.at(x, z), { team: owner?.team });
    this.play('LeeSin', m.q2tar, 'Q2tar', this.at(x, z, 100), { team: owner?.team });
    if (owner) this.tickDashTrail(owner);
  }
  leeSinWShield(u: Unit) {
    const b = [...u.buffs].reverse().find(b => b.kind === 'shield');
    this.attachUnit('LeeSin', MAP.LeeSin.W.shield, 'Wself', u, GROUND, { active: () => u.alive && (!!b && u.buffs.includes(b)), end: 'fade', fadeOut: 0.3, team: u.team });
  }
  leeSinFlurry(u: Unit, on: boolean, stacks: number) {
    const cur = this.leeFlurry.get(u);
    if (cur) { cur.forEach(a => a?.end()); this.leeFlurry.delete(u); }
    if (!on || stacks <= 0) return;
    const keys = stacks >= 2 ? [MAP.LeeSin.passive.bufL, MAP.LeeSin.passive.bufR] : [MAP.LeeSin.passive.bufL];
    this.leeFlurry.set(u, keys.map(k => this.attachUnit('LeeSin', k, 'Pbuf', u, GROUND, { active: () => this.leeFlurry.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.2, team: u.team })));
  }
  demoLeeSinFlurry(u: Unit, dur = 2.2) {
    this.leeSinFlurry(u, true, 2);
    this.later(dur, () => this.leeSinFlurry(u, false, 0));
  }

  zedContempt(u: Unit, t: Unit) {
    this.play('Zed', MAP.Zed.passive.stage, 'Pstage', this.at(u.x, u.z), { team: u.team });
    this.play('Zed', MAP.Zed.passive.proc, 'Pproc', this.at(t.x, t.z, 100), { team: u.team });
  }
  demoZedPassive(u: Unit, t: Unit) { this.zedContempt(u, t); }

  kataMarkLand(x: number, z: number) { this.kataLand.push({ x, z }); if (this.kataLand.length > 8) this.kataLand.shift(); }
  kataW(u: Unit) {
    this.play('Katarina', MAP.Katarina.W.mis, 'Wmis', this.at(u.x, u.z), { team: u.team });
    const b = [...u.buffs].reverse().find(b => b.kind === 'ms');
    this.attachUnit('Katarina', MAP.Katarina.W.speed, 'Wspeed', u, GROUND, { active: () => u.alive && (!!b && u.buffs.includes(b)), end: 'fade', fadeOut: 0.25, team: u.team });
    this.kataMarkLand(u.x, u.z);
  }
  kataR(u: Unit) {
    const d = MAP.Katarina.R.dur;
    this.attachUnit('Katarina', MAP.Katarina.R.cas, 'Rcas', u, GROUND, { duration: d, end: 'fade', fadeOut: 0.2, team: u.team });
    this.attachUnit('Katarina', MAP.Katarina.R.ring, 'Rring', u, GROUND, { duration: d, end: 'fade', fadeOut: 0.2, team: u.team });
  }
  kataRTick(x: number, z: number, owner: Unit | null) {
    this.play('Katarina', MAP.Katarina.R.mis, 'Rmis', this.at(x, z, 100), { team: owner?.team });
    this.play('Katarina', MAP.Katarina.R.hit, 'Rhit', this.at(x, z, 100), { team: owner?.team });
  }
  kataDagger(u: Unit, on: boolean) {
    if (on) {
      const land = this.kataLand.shift() ?? { x: u.x, z: u.z };
      const rec = { x: land.x, z: land.z, a: null as Attachment | null };
      const pos = new THREE.Vector3(rec.x, this.ground(rec.x, rec.z), rec.z);
      const p = this.path('Katarina', MAP.Katarina.passive.dagger, u.team);
      this.kataDaggers.push(rec); // 先入列再 attach，否则 pos() 首次返回 false，挂载失败
      if (p) rec.a = this.svfx.attach(p, { pos: o => { o.copy(pos); return this.kataDaggers.includes(rec); } }, { rand: this.rand, ground: this.ground, end: 'fade', fadeOut: 0.3 });
      this.log.push({ t: this.time, champ: 'Katarina', kind: 'Pdag', key: MAP.Katarina.passive.dagger, system: p?.split('/').pop(), ok: !!rec.a });
    } else {
      const rec = this.kataDaggers.shift();
      rec?.a?.end();
    }
  }
  kataPickup(u: Unit) {
    const rec = this.kataDaggers.shift();
    rec?.a?.end();
    this.play('Katarina', MAP.Katarina.passive.pickCas, 'PpickCas', this.at(u.x, u.z), { team: u.team });
    const x = rec?.x ?? u.x, z = rec?.z ?? u.z;
    this.play('Katarina', MAP.Katarina.passive.pickTar, 'PpickTar', this.at(x, z), { team: u.team });
  }
  demoXinZhaoPassive(u: Unit) {
    this.play('XinZhao', MAP.XinZhao.passive.heal, 'Pheal', this.at(u.x, u.z), { team: u.team });
  }
  demoKatarinaPassive(u: Unit, t?: Unit) {
    const x = t ? (u.x + t.x) / 2 : u.x, z = t ? (u.z + t.z) / 2 : u.z;
    this.kataMarkLand(x, z);
    this.kataDagger(u, true);
    this.later(1.1, () => this.kataPickup(u));
    this.later(1.6, () => this.play('Katarina', MAP.Katarina.passive.reset, 'Preset', this.at(u.x, u.z), { team: u.team }));
  }


  sejuFrostArmor(u: Unit, on: boolean) {
    const cur = this.sejuFrost.get(u);
    if (on) {
      if (!cur || cur.done) this.sejuFrost.set(u, this.attachUnit('Sejuani', MAP.Sejuani.passive.frost, 'Pfrost', u, GROUND, { active: () => this.sejuFrost.get(u) !== undefined && u.alive, end: 'fade', fadeOut: 0.3, team: u.team }));
    } else {
      cur?.end(); this.sejuFrost.delete(u);
      this.play('Sejuani', MAP.Sejuani.passive.brk, 'Pbrk', this.at(u.x, u.z), { team: u.team });
    }
  }
  demoSejuaniPassive(u: Unit, t?: Unit) {
    this.sejuFrostArmor(u, true);
    this.later(1.6, () => {
      this.sejuFrostArmor(u, false);
      if (t) this.play('Sejuani', MAP.Sejuani.passive.shatter, 'Pshatter', this.at(t.x, t.z, 100), { team: u.team });
    });
  }
  amumuWAura(u: Unit) {
    const dur = 10;
    for (const k of ['Amumu_W_Despair_Buf', 'Amumu_W_NB_AOE_01'] as const)
      this.attachUnit('Amumu', k, 'Waura', u, GROUND, { duration: dur, end: 'fade', fadeOut: 0.3, team: u.team });
  }
  amumuCurseOn(u: Unit, t: Unit | undefined, on: boolean) {
    if (on && t) {
      this.play('Amumu', MAP.Amumu.passive.hit, 'Phit', this.at(t.x, t.z, 100), { team: u.team });
      const cur = this.amumuCurse.get(t);
      if (!cur || cur.done) this.amumuCurse.set(t, this.attachUnit('Amumu', MAP.Amumu.passive.maintain, 'Pkeep', t, GROUND, { duration: MAP.Amumu.passive.dur, end: 'fade', fadeOut: 0.25, team: u.team }));
    } else if (!on) {
      if (t) { this.amumuCurse.get(t)?.end(); this.amumuCurse.delete(t); }
      else { for (const a of this.amumuCurse.values()) a?.end(); this.amumuCurse.clear(); }
    }
  }
  demoAmumuPassive(u: Unit, t: Unit) { this.amumuCurseOn(u, t, true); }

  clear() { this.missiles.clear(); this.auras.clear(); this.idle.clear(); this.marks.clear(); this.mines = []; this.walls.clear(); this.wallRecs = []; this.timers = []; this.luxEPending = []; this.qAlt.clear(); this.atkAlt.clear(); this.lastCast.clear(); this.spins.clear(); this.flow.clear(); this.flowAt = 0; this.frost.clear(); this.dashFx.clear(); this.yiHits.clear(); this.meditate.clear(); this.granite.clear(); this.graniteAt = 0; this.soraQ = []; this.soraE = []; this.soraP.clear(); this.traps = []; this.vayneStacks.clear(); this.vayneRUntil.clear(); this.vayneP.clear(); this.teemoCamo.clear(); this.teemoAmbush.clear(); this.threshSouls = []; this.morganaW = []; this.morganaR.clear(); this.braumMarks.clear(); this.lucianLight.clear(); this.lucianVig.clear(); this.leeFlurry.clear(); this.kataLand = []; this.kataDaggers = []; this.sejuFrost.clear(); this.amumuCurse.clear(); this.lastCrit.clear(); this.annieIdle.clear(); this.log.length = 0; }
}
function setTimeout0(fx: ChampFx, dt: number, f: () => void) { fx.later(dt, f); }
