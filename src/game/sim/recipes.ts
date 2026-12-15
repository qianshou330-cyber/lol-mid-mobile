/**
 * 游戏逻辑层 · 合成配方（gap 局内商店 第 2 批）：从 Data Dragon item.json 的 from / into / gold.base 读出整张配方树，算差价购买。
 * 数据来源：DD `from`（部件，可重复表示数量）、`into`、`gold.base`（合成费）、`gold.total`。
 * 自检（tools/sim/itemshop_b2_check.ts）核对：total = 合成费 + Σ 部件 total，且合成费与 wad 的 price 字段一致。
 * 匹配规则：按「名称」认同一件装备（商店为避免同名重复只留一个编号，如 1036 长剑与玉模式变体 771036 同名）。
 * 差价 = 目标整件价 − Σ 已持有且被并入的部件整件价（自顶向下贪心：持有的节点先被并入，不再向下展开）。
 * 这个模块只算价、不改任何状态；真正扣钱 / 换装备在 world.buyRecipe。AI 不走这里（裁定 1：差价购买只给玩家）。
 */
export interface RNode { id: string; name: string; total: number; base: number; icon: string; from: string[]; into: string[]; maps: Record<string, boolean> }
export interface Plan {
  /** 要付的金币（含未持有部件 + 各级合成费） */
  cost: number;
  /** 被并入的、玩家已持有的装备编号（按 owned 里的编号，逐个对应） */
  consumed: string[];
  /** 树节点标记：每个节点（按树路径 "0.1.2"）是否被已持有装备并入 */
  owned: Set<string>;
}
export interface TreeNode { id: string; name: string; total: number; icon: string; path: string; children: TreeNode[] }

export class RecipeBook {
  readonly byName = new Map<string, string[]>();
  constructor(readonly nodes: Map<string, RNode>) {
    for (const [id, n] of nodes) { const l = this.byName.get(n.name) ?? []; l.push(id); this.byName.set(n.name, l); }
  }
  node(id: string) { return this.nodes.get(id); }
  /** 可合成为：去重（同名只留一个），按总价升序；keep 过滤（例如只要商店里有的件） */
  intoOf(id: string, keep: (n: RNode) => boolean = () => true): RNode[] {
    const n = this.nodes.get(id); if (!n) return []; const seen = new Set<string>(); const out: RNode[] = [];
    for (const c of n.into) { const m = this.nodes.get(c); if (!m || seen.has(m.name) || !keep(m)) continue; seen.add(m.name); out.push(m); }
    return out.sort((a, b) => a.total - b.total || a.id.localeCompare(b.id));
  }
  /** 合成树（保留重复部件，每个重复部件是独立节点） */
  tree(id: string, path = '0'): TreeNode | null {
    const n = this.nodes.get(id); if (!n) return null;
    return { id, name: n.name, total: n.total, icon: n.icon, path, children: n.from.map((f, i) => this.tree(f, `${path}.${i}`)).filter(Boolean) as TreeNode[] };
  }
  /** 差价：owned 是玩家持有的装备编号（可含重复）。根节点自身不并入（可以买第二件）。 */
  plan(id: string, owned: string[]): Plan | null {
    const root = this.nodes.get(id); if (!root) return null;
    const pool = owned.map(o => ({ id: o, name: this.nodes.get(o)?.name ?? o, used: false }));
    const consumed: string[] = []; const ownedPaths = new Set<string>();
    const walk = (n: RNode, path: string): number => {
      const o = pool.find(p => !p.used && p.name === n.name);
      if (o) { o.used = true; consumed.push(o.id); ownedPaths.add(path); return 0; }
      if (!n.from.length) return n.total;
      let c = n.base; n.from.forEach((f, i) => { const m = this.nodes.get(f); if (m) c += walk(m, `${path}.${i}`); }); return c;
    };
    let cost = root.base; root.from.forEach((f, i) => { const m = this.nodes.get(f); if (m) cost += walk(m, `0.${i}`); });
    if (!root.from.length) cost = root.total;
    return { cost, consumed, owned: ownedPaths };
  }
}

export async function loadRecipes(version: string): Promise<RecipeBook> {
  const base = `/riot/ddragon/${version}`;
  const d = (await (await fetch(`${base}/data/zh_CN/item.json`)).json()).data as Record<string, any>;
  const nodes = new Map<string, RNode>();
  for (const [id, it] of Object.entries(d)) nodes.set(id, { id, name: it.name, total: it.gold?.total ?? 0, base: it.gold?.base ?? 0, icon: `${base}/img/item/${it.image?.full}`, from: it.from ?? [], into: it.into ?? [], maps: it.maps ?? {} });
  return new RecipeBook(nodes);
}
