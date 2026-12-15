#!/usr/bin/env python3
"""从 assets_riot/raw/cdragon/<英雄>.bin.json 提取被动 DataValues / mSpellCalculations，
生成 config/passives_wad.json（勿手改）。非 wad 读数放 config/passives.json。

按英雄等级 1–18 预计算只依赖等级的公式；依赖当前属性的部分保留 stat 公式，运行时再算。
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CDIR = ROOT / "assets_riot" / "raw" / "cdragon"
OUT = ROOT / "config" / "passives_wad.json"

CHAMPS = [
    "Ahri", "Amumu", "Annie", "Ashe", "Braum", "Caitlyn", "Darius", "Ezreal",
    "Garen", "Jinx", "Katarina", "LeeSin", "Lucian", "Lux", "Malphite",
    "MasterYi", "Morgana", "Sejuani", "Soraka", "Teemo", "Thresh", "Vayne",
    "XinZhao", "Yasuo", "Zed",
]

# 从本批数据用法核对过的 mStat：1=护甲、6=魔抗、9=暴击伤害、12=最大生命。其余按常见枚举，标未核实。
STAT_NAME = {
    0: "ap",
    1: "armor",
    2: "ad",
    3: "attackSpeed",
    6: "mr",
    7: "moveSpeed",
    8: "critChance",
    9: "critDamage",
    12: "maxHp",
    13: "maxMp",
}
# mStatFormula：2 = 额外（不含基础），其余当总量
FORMULA_NAME = {0: "total", 1: "base", 2: "bonus"}

# 已知哈希名（仅文档；键仍保留哈希）
CALC_ALIAS = {
    "Yasuo": {"{74ce5438}": "flowDistance"},
}


def load_bin(champ: str) -> dict:
    p = CDIR / f"{champ.lower()}.bin.json"
    if not p.exists():
        raise SystemExit(f"missing {p}")
    return json.loads(p.read_text())


def dv_map(spell: dict) -> dict[str, list[float]]:
    out: dict[str, list[float]] = {}
    raw = (spell.get("mSpell") or {}).get("DataValues") or spell.get("DataValues") or []
    if isinstance(raw, dict):
        raw = list(raw.values())
    for e in raw:
        if not isinstance(e, dict):
            continue
        name = e.get("name") or e.get("mName")
        vals = e.get("values") or e.get("mValues")
        if name and isinstance(vals, list):
            out[name] = [float(x) for x in vals]
    return out


def dv_mode_override(spell: dict) -> dict[str, dict[str, list[float]]]:
    """DataValuesModeOverride，例如锤石 ARAM 的 SoulsToGainOnPickUp=2。"""
    out: dict[str, dict[str, list[float]]] = {}
    raw = ((spell.get("mSpell") or {}).get("DataValuesModeOverride")) or {}
    if not isinstance(raw, dict):
        return out
    for mode, block in raw.items():
        if mode.startswith("{") or not isinstance(block, dict):
            continue
        vec = block.get("SpellDataValues") or []
        m = {e.get("name"): [float(x) for x in (e.get("values") or [])] for e in vec if isinstance(e, dict) and e.get("name") and isinstance(e.get("values"), list)}
        if m:
            out[mode] = m
    return out


def first_val(dvs: dict[str, list[float]], name: str, default: float = 0.0) -> float:
    a = dvs.get(name)
    return float(a[0]) if a else default


def growth_t(level: int) -> float:
    """英雄属性成长曲线 (L-1)*(0.7025+0.0175*(L-1)) / 17，18 级时为 1。"""
    f = (level - 1) * (0.7025 + 0.0175 * (level - 1))
    return f / 17.0


def breakpoints_value(part: dict, level: int) -> float:
    value = float(part.get("mLevel1Value") or 0.0)
    bonus = float(part.get("mInitialBonusPerLevel") or 0.0)
    bps = {int(bp["mLevel"]): bp for bp in part.get("mBreakpoints") or [] if "mLevel" in bp}
    for lv in range(2, level + 1):
        bp = bps.get(lv)
        if bp:
            if "mBonusPerLevelAtAndAfter" in bp:
                bonus = float(bp["mBonusPerLevelAtAndAfter"])
            if "mAdditionalBonusAtThisLevel" in bp:
                value += float(bp["mAdditionalBonusAtThisLevel"])
        value += bonus
    return value


def interpolation_value(part: dict, level: int) -> float:
    start = float(part.get("mStartValue") or 0.0)
    end = float(part.get("mEndValue") or 0.0)
    if part.get("mScaleByStatProgressionMultiplier"):
        t = growth_t(level)
    else:
        t = (level - 1) / 17.0
    return start + (end - start) * t


def eval_part(part: dict, level: int, dvs: dict[str, list[float]]) -> dict | float | None:
    typ = part.get("__type")
    if typ == "NumberCalculationPart":
        return float(part.get("mNumber") or 0.0)
    if typ == "NamedDataValueCalculationPart":
        return first_val(dvs, part.get("mDataValue") or "", 0.0)
    if typ == "ByCharLevelBreakpointsCalculationPart":
        return breakpoints_value(part, level)
    if typ == "ByCharLevelInterpolationCalculationPart":
        return interpolation_value(part, level)
    if typ == "StatByCoefficientCalculationPart":
        sid = int(part.get("mStat") or 0)
        return {
            "kind": "stat",
            "stat": sid,
            "statName": STAT_NAME.get(sid, f"stat_{sid}"),
            "formula": FORMULA_NAME.get(int(part.get("mStatFormula") or 0), "total"),
            "coef": float(part.get("mCoefficient") or 0.0),
        }
    if typ == "StatByNamedDataValueCalculationPart":
        sid = int(part.get("mStat") or 0)
        return {
            "kind": "stat",
            "stat": sid,
            "statName": STAT_NAME.get(sid, f"stat_{sid}"),
            "formula": FORMULA_NAME.get(int(part.get("mStatFormula") or 0), "total"),
            "coefFrom": part.get("mDataValue"),
            "coef": first_val(dvs, part.get("mDataValue") or "", 0.0),
        }
    if typ == "StatBySubPartCalculationPart":
        sub = eval_part(part.get("mSubpart") or {}, level, dvs)
        sid = int(part.get("mStat") or 0)
        return {
            "kind": "statSub",
            "stat": sid,
            "statName": STAT_NAME.get(sid, f"stat_{sid}"),
            "sub": sub,
        }
    # 未知：原样保留
    return {"kind": "raw", "type": typ, "part": part}


def is_number(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def eval_calc(calc: dict, dvs: dict[str, list[float]]) -> dict:
    parts = calc.get("mFormulaParts") or []
    mul = calc.get("mMultiplier")
    # 先按等级试算；全部是数才能做成 perLevel 表
    per: list[float] | None = []
    runtime_parts = []
    for lv in range(1, 19):
        acc = 0.0
        ok = True
        rp = []
        for p in parts:
            v = eval_part(p, lv, dvs)
            rp.append(v)
            if is_number(v):
                acc += float(v)
            else:
                ok = False
        if mul:
            mv = eval_part(mul, lv, dvs)
            if is_number(mv):
                acc *= float(mv)
            else:
                ok = False
                rp = {"parts": rp, "mul": mv}
        if not ok:
            per = None
            runtime_parts = rp if lv == 1 else runtime_parts
            break
        per.append(acc)
    out: dict = {"displayAsPercent": bool(calc.get("mDisplayAsPercent"))}
    if calc.get("mPrecision") is not None:
        out["precision"] = calc["mPrecision"]
    if per is not None:
        out["kind"] = "perLevel"
        out["values"] = [round(x, 10) for x in per]
        return out
    out["kind"] = "formula"
    out["parts"] = runtime_parts if runtime_parts else [eval_part(p, 1, dvs) for p in parts]
    if mul:
        out["mul"] = eval_part(mul, 1, dvs)
    return out


def find_record(bin_data: dict) -> tuple[str, dict] | None:
    for k, v in bin_data.items():
        if isinstance(v, dict) and "CharacterRecords" in k and k.endswith("/Root"):
            return k, v
    for k, v in bin_data.items():
        if isinstance(v, dict) and "CharacterRecords" in k:
            return k, v
    return None


def spell_cast_range(spell_obj: dict) -> float | None:
    sp = spell_obj.get("mSpell") or {}
    cr = sp.get("castRange")
    if isinstance(cr, list) and cr:
        return float(cr[0])
    cv = sp.get("castRangeValues")
    if isinstance(cv, dict) and isinstance(cv.get("values"), list) and cv["values"]:
        return float(cv["values"][0])
    return None


def extract_champ(champ: str, bin_data: dict) -> dict:
    rec_pair = find_record(bin_data)
    rec = rec_pair[1] if rec_pair else {}
    spell_path = rec.get("mCharacterPassiveSpell")
    spell_obj = bin_data.get(spell_path) if isinstance(spell_path, str) else None
    if not isinstance(spell_obj, dict):
        # 退回：名字里带 Passive 且有 mSpell 的 SpellObject
        for k, v in bin_data.items():
            if isinstance(v, dict) and v.get("__type") == "SpellObject" and "Passive" in k and v.get("mSpell"):
                spell_path, spell_obj = k, v
                break
    dvs = dv_map(spell_obj) if isinstance(spell_obj, dict) else {}
    dvo = dv_mode_override(spell_obj) if isinstance(spell_obj, dict) else {}
    calcs_raw = ((spell_obj or {}).get("mSpell") or {}).get("mSpellCalculations") or {}
    calcs = {name: eval_calc(c, dvs) for name, c in calcs_raw.items() if isinstance(c, dict)}
    aliases = CALC_ALIAS.get(champ, {})
    for hashed, alias in aliases.items():
        if hashed in calcs and alias not in calcs:
            calcs[alias] = {**calcs[hashed], "aliasOf": hashed}

    buffs = []
    for b in rec.get("mCharacterPassiveBuffs") or []:
        if not isinstance(b, dict):
            continue
        buffs.append({
            "parent": b.get("mParentPassiveBuff"),
            "components": b.get("mComponentBuffs") or [],
        })

    cr = spell_cast_range(spell_obj) if isinstance(spell_obj, dict) else None
    pr = rec.get("passiveRange")
    crit = rec.get("critDamageMultiplier")
    entry = {
        "id": champ,
        "record": rec_pair[0] if rec_pair else None,
        "spell": spell_path,
        "passiveNameKey": rec.get("passiveName"),
        "dataValues": dvs,
        "dataValuesModeOverride": dvo or None,
        "calc": calcs,
        "buffs": buffs,
        "castRange": cr,
        "passiveRange": float(pr) if pr is not None else None,
        "critDamageMultiplier": float(crit) if crit is not None else None,
    }
    # 额外：被动护盾物件上的 spellTotalTime（亚索护盾时长推断）
    extras = {}
    for k, v in bin_data.items():
        if not isinstance(v, dict) or "Passive" not in k:
            continue
        sp = v.get("mSpell") or {}
        if "spellTotalTime" in sp:
            extras[k] = {"spellTotalTime": sp.get("spellTotalTime"), "spellCastTime": sp.get("spellCastTime")}
    if extras:
        entry["relatedSpellTimes"] = extras
    return entry


def main() -> None:
    if not CDIR.is_dir():
        raise SystemExit(f"cdragon dir missing: {CDIR}")
    champs = {}
    for c in CHAMPS:
        champs[c] = extract_champ(c, load_bin(c))
        print(f"  {c}: dv={list(champs[c]['dataValues'])} calc={list(champs[c]['calc'])}")
    doc = {
        "_note": "由 tools/convert/passives.py 从 assets_riot/raw/cdragon/<英雄>.bin.json 生成，勿手改。只含 wad 读数。非 wad 读数见 config/passives.json。",
        "_statMap": STAT_NAME,
        "_statFormula": FORMULA_NAME,
        "_interpolation": "ByCharLevelInterpolation：无 mScaleByStatProgressionMultiplier 时按 (等级-1)/17 线性；有该标记时按英雄属性成长曲线 (L-1)*(0.7025+0.0175*(L-1))/17。后者为推断。",
        "_breakpoints": "ByCharLevelBreakpoints：1 级用 mLevel1Value，之后每升一级先应用该级 mAdditionalBonusAtThisLevel 和 mBonusPerLevelAtAndAfter，再加当前每级增量。",
        "champions": champs,
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {OUT}")
    # 抽查盖伦 / 墨菲特 / 亚索预计算
    g = champs["Garen"]["calc"]["RegenCalc"]["values"]
    print("Garen RegenCalc L1/7/14/18:", [g[i-1] for i in (1, 7, 14, 18)])
    m = champs["Malphite"]["calc"]["PassiveCooldown"]["values"]
    print("Malphite PassiveCooldown L1/7/13/18:", [m[i-1] for i in (1, 7, 13, 18)])
    y = champs["Yasuo"]["calc"]["ShieldValue"]["values"]
    print("Yasuo ShieldValue L1/18:", y[0], y[17])
    f = champs["Yasuo"]["calc"]["flowDistance"]["values"]
    print("Yasuo flowDistance L1/7/13/18:", [f[i-1] for i in (1, 7, 13, 18)])
    s = champs["Sejuani"]["calc"]["FrostArmorOOC"]["values"]
    print("Sejuani FrostArmorOOC L1/18:", s[0], s[17])


if __name__ == "__main__":
    sys.exit(main())
