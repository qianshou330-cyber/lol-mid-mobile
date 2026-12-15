#!/usr/bin/env python3
"""从 assets_riot/raw/cdragon/items.cdtb.bin.json 提取 Items/{id} 的 ItemData，
生成 config/items_wad.json（勿手改）。非 wad 读数放 config/items.json。

只抽 wad 字段：基础属性、mDataValues、DataValuesModeOverride（含 ARAM）、
mItemCalculations、商店可用性、主动标记。不改商店过滤规则（第 0 批不动过滤）。
6 位编号 / jade / 金铲铲一并抽出，进店与否留给以后的批次按「原版 Map12 商店实际在卖」裁定。
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BIN = ROOT / "assets_riot" / "raw" / "cdragon" / "items.cdtb.bin.json"
OUT = ROOT / "config" / "items_wad.json"

# wad 里见到的数值属性字段。未列出的数值不会被编造，只会在转换时若再出现则收入 stats。
STAT_KEYS = (
    "mFlatHPPoolMod",
    "mFlatHPRegenMod",
    "flatMPPoolMod",
    "flatMPRegenMod",
    "percentBaseMPRegenMod",
    "mPercentBaseHPRegenMod",
    "mFlatPhysicalDamageMod",
    "mFlatMagicDamageMod",
    "mFlatArmorMod",
    "mFlatSpellBlockMod",
    "mPercentAttackSpeedMod",
    "mPercentMultiplicativeAttackSpeedMod",
    "mFlatMovementSpeedMod",
    "mPercentMovementSpeedMod",
    "mFlatCritChanceMod",
    "mFlatCritDamageMod",
    "mPercentLifeStealMod",
    "PercentOmnivampMod",
    "mAbilityHasteMod",
    "mPercentCooldownMod",
    "PhysicalLethality",
    "mFlatArmorPenetrationMod",
    "mPercentArmorPenetrationMod",
    "mFlatMagicPenetrationMod",
    "mPercentMagicPenetrationMod",
    "mPercentTenacityItemMod",
    "mPercentSlowResistMod",
    "mPercentHealingAmountMod",
    "mFlatAttackRangeMod",
)

# 不写入生成物的客户端 / 特效块（体积大，也不给模拟用）。
SKIP_KEYS = {
    "__type",
    "mItemDataClient",
    "mVFXResourceResolver",
    "mScripts",
    "mItemCalloutSpectator",
    "mItemCalloutPlayer",
    "mDeathRecapName",
    "itemVOGroup",
    "ShowCooldownVfxToAllies",
    "ShowCooldownInPings",
    "mCooldownShowDisabledDuration",
    "LastMajorChangeMajorPatchVersion",
    "LastMajorChangeMinorPatchVersion",
}


def data_values(lst) -> dict[str, float]:
    out: dict[str, float] = {}
    if not isinstance(lst, list):
        return out
    for it in lst:
        if not isinstance(it, dict):
            continue
        name = it.get("mName")
        if not name:
            continue
        if "mValue" in it:
            out[str(name)] = it["mValue"]
    return out


def mode_overrides(raw) -> dict[str, dict[str, float]]:
    out: dict[str, dict[str, float]] = {}
    if not isinstance(raw, dict):
        return out
    for mode, block in raw.items():
        if mode == "__type" or not isinstance(block, dict):
            continue
        dvs = data_values(block.get("DataValues") or block.get("mDataValues"))
        if dvs:
            out[str(mode)] = dvs
    return out


def extract_item(rec: dict) -> dict:
    item: dict = {}
    iid = rec.get("itemID")
    if iid is not None:
        item["id"] = str(int(iid) if isinstance(iid, float) and iid == int(iid) else iid)
    if rec.get("mDisplayName"):
        item["displayName"] = rec["mDisplayName"]
    if "price" in rec:
        item["price"] = rec["price"]
    if "mCanBeSold" in rec:
        item["canBeSold"] = rec["mCanBeSold"]
    if "sellBackModifier" in rec:
        item["sellBackModifier"] = rec["sellBackModifier"]
    if "maxStack" in rec:
        item["maxStack"] = rec["maxStack"]
    if rec.get("mCategories"):
        item["categories"] = rec["mCategories"]
    if rec.get("mItemAttributes"):
        item["attributes"] = rec["mItemAttributes"]
    av = rec.get("mItemDataAvailability") or {}
    if isinstance(av, dict):
        if "mInStore" in av:
            item["inStore"] = av["mInStore"]
        if "mHidefromAll" in av:
            item["hideFromAll"] = av["mHidefromAll"]
        if "mForceLoad" in av:
            item["forceLoad"] = av["mForceLoad"]
    if "clickable" in rec:
        item["clickable"] = rec["clickable"]
    if rec.get("spellName"):
        item["spellName"] = rec["spellName"]
    if rec.get("mRequiredChampion"):
        item["requiredChampion"] = rec["mRequiredChampion"]
    if rec.get("recipeItemLinks"):
        item["recipeItemLinks"] = rec["recipeItemLinks"]
    if "specialRecipe" in rec:
        item["specialRecipe"] = rec["specialRecipe"]
    if "consumed" in rec:
        item["consumed"] = rec["consumed"]
    if "consumeOnAcquire" in rec:
        item["consumeOnAcquire"] = rec["consumeOnAcquire"]
    if rec.get("RestrictedBuffName"):
        item["restrictedBuffName"] = rec["RestrictedBuffName"]
    if rec.get("usableInStore"):
        item["usableInStore"] = rec["usableInStore"]
    if rec.get("mRequiredSpellName"):
        item["requiredSpellName"] = rec["mRequiredSpellName"]
    if rec.get("mRequiredBuffCurrencyName"):
        item["requiredBuffCurrencyName"] = rec["mRequiredBuffCurrencyName"]
        if "mRequiredBuffCurrencyCost" in rec:
            item["requiredBuffCurrencyCost"] = rec["mRequiredBuffCurrencyCost"]
    if rec.get("mItemGroups"):
        item["itemGroups"] = rec["mItemGroups"]
    if "epicness" in rec:
        item["epicness"] = rec["epicness"]
    if "mRequiredLevel" in rec:
        item["requiredLevel"] = rec["mRequiredLevel"]

    stats = {k: rec[k] for k in STAT_KEYS if k in rec}
    if stats:
        item["stats"] = stats
    # 未列入 STAT_KEYS 的其它数值字段原样保留（含哈希名），不当属性用，也不编含义。
    unknown = {}
    known = set(STAT_KEYS) | set(item) | SKIP_KEYS | {
        "itemID", "mDisplayName", "price", "mCanBeSold", "sellBackModifier", "maxStack",
        "mCategories", "mItemAttributes", "mItemDataAvailability", "clickable", "spellName",
        "mRequiredChampion", "recipeItemLinks", "specialRecipe", "consumed", "consumeOnAcquire",
        "RestrictedBuffName", "usableInStore", "mRequiredSpellName", "mRequiredBuffCurrencyName",
        "mRequiredBuffCurrencyCost", "mItemGroups", "epicness", "mRequiredLevel", "mDataValues",
        "DataValuesModeOverride", "mItemCalculations", "mEffectAmount", "StringCalculations",
        "mItemModifiers", "mItemAdviceAttributes", "mItemDataBuild", "sidegradeItemLinks",
        "requiredItemLinks", "mRequiredPurchaseIdentities", "RecommendationTags",
        "ShopOrderPriority", "SecondaryEpicness", "mDisabledDescriptionOverride",
        "mHiddenFromOpponents", "mEffectByLevelAmount", "LastHitData",
    }
    for k, v in rec.items():
        if k in known:
            continue
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            unknown[k] = v
    if unknown:
        item["unknownNumeric"] = unknown

    dvs = data_values(rec.get("mDataValues"))
    if dvs:
        item["dataValues"] = dvs
    ov = mode_overrides(rec.get("DataValuesModeOverride"))
    if ov:
        item["dataValuesModeOverride"] = ov
        if "ARAM" in ov:
            item["dataValuesAram"] = ov["ARAM"]
    calcs = rec.get("mItemCalculations")
    if isinstance(calcs, dict) and calcs:
        item["calculations"] = calcs
    return item


def classify(iid: str, rec: dict, item: dict) -> list[str]:
    tags = []
    name = (item.get("displayName") or "") + " " + (rec.get("mDisplayName") or "")
    low = name.lower()
    if len(iid) >= 6 and iid.isdigit():
        tags.append("sixDigit")
    if "jade" in low or "jade" in iid.lower():
        tags.append("jade")
    # 金铲铲：显示名或分类里带 TFT / 金铲铲
    cats = " ".join(item.get("categories") or [])
    if "金铲铲" in name or "tft" in low or "tft" in cats.lower() or "champspatula" in low:
        tags.append("spatula")
    return tags


def main() -> int:
    if not BIN.exists():
        raise SystemExit(f"missing {BIN}")
    raw = json.loads(BIN.read_text())
    items: dict[str, dict] = {}
    n_aram = 0
    n_click = 0
    n_six = 0
    extra_stat_keys: set[str] = set()
    for key, rec in raw.items():
        if not (isinstance(rec, dict) and rec.get("__type") == "ItemData"):
            continue
        # 只收 Items/{id} 这一层（一条斜杠），子记录（Spells/Particles）不收。
        if not key.startswith("Items/"):
            continue
        rest = key[len("Items/") :]
        if "/" in rest:
            continue
        item = extract_item(rec)
        iid = item.get("id") or rest
        item["id"] = str(iid)
        tags = classify(str(iid), rec, item)
        if tags:
            item["_tags"] = tags
            if "sixDigit" in tags:
                n_six += 1
        if item.get("dataValuesAram"):
            n_aram += 1
        if item.get("clickable"):
            n_click += 1
        for k in item.get("stats") or {}:
            if k not in STAT_KEYS:
                extra_stat_keys.add(k)
        items[str(iid)] = item

    doc = {
        "_note": "由 tools/convert/items.py 从 assets_riot/raw/cdragon/items.cdtb.bin.json 的 Items/{id} ItemData 生成，勿手改。只含 wad 读数。非 wad 读数见 config/items.json。price 是组件价（bin 的 price），不是商店总价。本文件包含全部 ItemData，含 6 位编号 / jade / 金铲铲；进店过滤不在第 0 批改。",
        "_statKeys": list(STAT_KEYS),
        "items": items,
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {OUT}  items={len(items)}  clickable={n_click}  ARAM_overrides={n_aram}  sixDigit={n_six}")
    if extra_stat_keys:
        print("extra stat keys:", sorted(extra_stat_keys))

    def show(iid: str, *paths: str) -> None:
        it = items.get(iid)
        if not it:
            print(f"  missing {iid}")
            return
        bits = [f"id={iid}", f"price={it.get('price')}", f"inStore={it.get('inStore')}", f"clickable={it.get('clickable')}"]
        print(" ", "  ".join(str(b) for b in bits))
        if it.get("stats"):
            print("    stats", it["stats"])
        if it.get("dataValues"):
            print("    dv", it["dataValues"])
        if it.get("dataValuesAram"):
            print("    aram", it["dataValuesAram"])

    print("抽查：")
    show("3031")  # 无尽之刃
    show("3078")  # 三相之力
    show("3157")  # 中娅沙漏
    show("3057")  # 耀光
    show("1036")  # 长剑
    # 一件有 ARAM 覆盖的装备（死亡之舞 6333）
    show("6333")
    return 0


if __name__ == "__main__":
    sys.exit(main())
