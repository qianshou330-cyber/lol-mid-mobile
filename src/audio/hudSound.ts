import { audio, type PlayOpts } from './audio';
import type { World, Unit, GameEvent } from '../game/sim/world';

/**
 * 局内界面音效（gap #3）：只是一张新的「界面动作 → 原版 Wwise 事件」映射表，走现有加载器（audio.eventNow），不改加载器和音量总线。
 * 事件全部来自已解码的 hud 银行（/riot/audio/hud/index.json）和 misc_map12 银行；命名对应见 /workspace/share/aram3d/gaps/hud_sfx/README.md。
 * 商店买 / 卖 / 撤销 / 开关：M5.5 第 4 批接在下面的 storeXxx / SHOP_EVENT_SFX（gameApp 订阅 ItemShopUI.onEvent）。
 * 只读模拟状态、不写：技能加点和防御塔锁定按每个逻辑步对比前后状态触发，所以大乱斗同种子模拟不受影响。
 */
const HUD = 'hud', MISC = 'misc_map12';
export const HUD_SFX = {
  /** 技能失败：冷却中 / 法力不足 / 沉默 */
  spellFailCooldown: 'Play_sfx_hud_base_SpellFail_Cooldown',
  spellFailNoMana: 'Play_sfx_hud_base_SpellFail_NoMana',
  spellFailSilence: 'Play_sfx_hud_base_SpellFail_Silence',
  /** 计分板打开（银行里没有关闭事件） */
  scoreOpen: 'Play_sfx_hud_base_Score_Open',
  /** 技能加点（某个技能等级 +1） */
  spellLevelUp: 'Play_sfx_hud_base_spell_levelup',
  /** 镜头锁定 / 解锁（Y 键或按钮） */
  cameraLock: 'Play_sfx_hud_base_camera_lock',
  cameraUnlock: 'Play_sfx_hud_base_camera_unlock',
  /** 敌方防御塔开始以玩家为目标 */
  turretWarning: 'Play_sfx_hud_Turret_targetingwarning',
  /** M5.3b 玩家施放召唤师技能 */
  summonerUse: 'Play_sfx_hud_SummonerSpell_Use',
  /** M5.5 第 2 批：按回城（B / 点按钮）。银行里有 Play_sfx_hud_Recall_Select（音量字段 -96 dB，等于静音）和 Play_sfx_hud_base_Recall_Select（-12 dB）；取后者（推断：base = 基础界面皮肤，前者在数据里就是静音占位） */
  recallSelect: 'Play_sfx_hud_base_Recall_Select',
  /** M5.5 第 4 批：商店界面事件（程序2 的 ItemShopUI.onEvent）→ hud 银行里的原版 Store_* 事件，名字一一对应；音量字段都不是静音（-15 ~ -11 dB）。
   *  Buy 和 Upgrade 是同一个音频文件、音量不同（-13 / -6 dB）：这里所有购买都用 Buy（事件不带「是不是合成」，用 Upgrade 是推断，没接）。 */
  storeOpen: 'Play_sfx_hud_Store_Open',
  storeClose: 'Play_sfx_hud_Store_Close',
  storeBuy: 'Play_sfx_hud_Store_Buy',
  storeSell: 'Play_sfx_hud_Store_Sell',
  storeUndo: 'Play_sfx_hud_Store_Undo',
  /** gameplay1 A2（只峡谷）。名字对应界面动作是按事件名推断（银行里只有名字，没有界面绑定）；音量为银行原值，全部非静音 */
  pingDanger: 'Play_sfx_hud_base_Pings_Danger', pingRetreat: 'Play_sfx_hud_base_Pings_GetBack', // 信号：危险 / 撤退（GetBack = 撤退，推断）
  buyBasic: 'Play_sfx_hud_base_store_item_buy_basic', buyComponent: 'Play_sfx_hud_base_store_item_buy_components', buyLegendary: 'Play_sfx_hud_base_store_item_buy_legendary', // 买东西分档
  storeSelect: 'Play_sfx_hud_base_Store_Select', storeTab: 'Play_sfx_hud_base_Store_Click', // 峡谷手机商店：点选装备 / 切分类
  attackFailDisarm: 'Play_sfx_hud_base_AttackFail_Disarm', spellFailGrounded: 'Play_sfx_hud_base_SpellFail_Grounded', // 模拟里没有缴械 / 禁锢状态 → 没有触发点（未接）
  levelUpClick: 'Play_sfx_hud_base_LevelUp_click', levelUpRelease: 'Play_sfx_hud_base_LevelUp_release', // 加点「+」按下 / 松开
  buttonClick: 'Play_sfx_hud_base_Generic_button_click', // 手机通用按键（齿轮 / 设置页 / 计分板关闭）
  mapOpen: 'Play_sfx_hud_base_Map_Open', mapClose: 'Play_sfx_hud_base_Map_Close', // 没有大地图界面 → 没有触发点（未接）
} as const;
/** 商店 UI 事件 → 音效。insufficient（钱不够）：已解码的 hud / gameplay 银行里没有对应的原版事件，静音（不编替代音），README 已列。 */
export const SHOP_EVENT_SFX: Record<string, keyof typeof HUD_SFX | null> = { open: 'storeOpen', close: 'storeClose', buy: 'storeBuy', sell: 'storeSell', undo: 'storeUndo', insufficient: null };
/** 血包拾取：misc_map12 银行（3D，按拾取位置衰减） */
export const RELIC_PICKUP = 'Play_sfx_OdinHealthPack_cast';
export const HUD_GROUPS = [HUD, MISC];
export type HudSfx = keyof typeof HUD_SFX;

class HudSound {
  private W: World | null = null; private player: Unit | null = null;
  private ranks: number[] = []; private turretOn = new Set<Unit>();
  /** gameplay1 A2：峡谷才用新的界面音（购买分档 / 信号 / 加点按松 / 按键音）；大乱斗保持原样 */
  rift = false;
  /** 只在峡谷播 */
  riftPlay(k: HudSfx) { if (this.rift) this.play(k); }
  /** 商店界面事件。峡谷：buy 按装备层级分档（层级按合成配方：没有下级配件 = 基础；有下级配件且还能合成更高件 = 部件；有下级配件且没有上级 = 传说；档名对应是推断；查不到配方仍用原来的 Store_Buy），select / tab 播选中 / 切分类音；其余和大乱斗一样走 SHOP_EVENT_SFX */
  shopEvent(type: string, tier?: 'buyBasic' | 'buyComponent' | 'buyLegendary') {
    if (this.rift) {
      if (type === 'buy' && tier) { this.play(tier); return; }
      if (type === 'select') { this.play('storeSelect'); return; }
      if (type === 'tab') { this.play('storeTab'); return; }
    }
    const k = SHOP_EVENT_SFX[type]; if (k) this.play(k);
  }
  /** 缴械 / 禁锢时按普攻 / 位移技能的失败音：模拟里没有这两个状态，目前没有调用点（未接，事件已登记） */
  attackFailDisarm() { this.riftPlay('attackFailDisarm'); }
  spellFailGrounded() { this.riftPlay('spellFailGrounded'); }
  /** 由 gameSound.active 决定（快进 / 静音时不播） */
  isActive: () => boolean = () => true;
  async preload() { await Promise.all(HUD_GROUPS.map(g => audio.loadGroup(g))); }
  attach(W: World, player: Unit) { this.W = W; this.player = player; this.ranks = player.spells.map(s => s.rank); this.turretOn.clear(); }
  detach() { this.W = null; this.player = null; }
  play(k: HudSfx, o: PlayOpts = {}) { if (!this.isActive()) return []; return audio.eventNow(HUD, HUD_SFX[k], { bus: 'ui', ...o }); }
  /** 施放失败时调用（gameApp 键盘 QWER）：按原因选提示音；技能未学习 / 需要目标在银行里没有对应事件，不播 */
  spellFail(u: Unit, slotIdx: number, cost: number) {
    const st = u.spells[slotIdx]; if (!st || st.rank === 0) return; const cd = st.cd;
    if (u.silenced) this.play('spellFailSilence');
    else if (cd > 0) this.play('spellFailCooldown');
    else if (u.mp < cost) this.play('spellFailNoMana');
  }
  /** 每个逻辑步（processEvents）调用一次：血包拾取 + 加点 / 塔锁定的状态变化 */
  onEvents(events: GameEvent[]) {
    const W = this.W, P = this.player; if (!W || !P) return;
    const on = this.isActive();
    for (const e of events) if (e.t === 'relic' && !e.on && on) { const r = W.relics[e.i]; if (r) audio.eventNow(MISC, RELIC_PICKUP, { pos: [r.x, r.z] }); }
    for (const e of events) if (on && (e.t === 'summoner' || e.t === 'summonerFail') && e.u === P) { if (e.t === 'summoner') this.play('summonerUse'); else if (e.reason === 'cooldown') this.play('spellFailCooldown'); } // M5.3b
    P.spells.forEach((s, i) => { if (s.rank > (this.ranks[i] ?? 0) && on) this.play('spellLevelUp'); this.ranks[i] = s.rank; });
    for (const u of W.units) {
      if (u.kind !== 'turret' || u.team === P.team) continue;
      const tgt = u.alive && P.alive && u.target === P;
      if (tgt && !this.turretOn.has(u)) { this.turretOn.add(u); if (on) this.play('turretWarning'); }
      else if (!tgt) this.turretOn.delete(u);
    }
  }
}
export const hudSound = new HudSound();
