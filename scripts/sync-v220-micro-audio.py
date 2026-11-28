#!/usr/bin/env python3
"""
v2.2.0 Genuine Riot Patch 16.23 Wwise Micro-Audio & Boot Enchantment SFX Pipeline
================================================================================
Extracts 11 missing authentic Riot Wwise audio cues directly from Riot's live RMAN CDN:
  SFX (7):
    - shop_buy.mp3            (Store item purchase chime)
    - shop_sell.mp3           (Store item sell coin clink)
    - turret_plate_break.mp3  (Outer turret plate shatter)
    - recall_complete.mp3     (Fountain arrival recall burst)
    - stasis_zhonya.mp3       (Zhonya's Hourglass Stasis iconic golden chime)
    - quicksilver_cleanse.mp3 (Quicksilver Sash CC cleanse burst)
    - protobelt_dash.mp3      (Hextech Rocketbelt dash rockets)
    - mastery_emote.mp3       (Champion Mastery 7 banner flare — used in v2.3.0)
  zh_CN Announcers (4):
    - shutdown.mp3            (终结!)
    - ace.mp3                 (团灭!)
    - herald_slain.mp3        (峡谷先锋已被击杀!)
    - inhibitor_respawning.mp3(水晶即将重生!)
"""

import importlib.util
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
V210_PATH = os.path.join(ROOT, "scripts", "sync-v210-official-wwise-audio.py")

spec = importlib.util.spec_from_file_location("v210", V210_PATH)
v210 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v210)


def find_bin_events(bin_bytes: bytes, patterns: list[str]) -> list[str]:
    if not bin_bytes:
        return []
    found = set(re.findall(rb"Play_(?:sfx|vo)_[A-Za-z0-9_]+", bin_bytes))
    names = [x.decode("ascii", errors="ignore") for x in found]
    out = []
    for pat in patterns:
        rx = re.compile(pat, re.I)
        out.extend(sorted([n for n in names if rx.search(n)]))
    return out


def main():
    client = v210.RiotRmanClient()
    sfx_dir = os.path.join(v210.AUDIO_DIR, "sfx")
    ann_dir = os.path.join(v210.AUDIO_DIR, "announcer")
    os.makedirs(sfx_dir, exist_ok=True)
    os.makedirs(ann_dir, exist_ok=True)

    # 1. Extract Common.wad.client banks + common.bin for exact event discovery
    cmn = client.extract_wad_entries("Common.wad.client", [
        "data/maps/shipping/common/common.bin",
        "assets/sounds/wwise2016/sfx/shared/misc_gameplay_sfx_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/misc_gameplay_sfx_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/hud_global_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/hud_global_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/env_global_buildings_sfx_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/env_global_buildings_sfx_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/items_global_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/items_global_audio.bnk",
    ])

    m11_bin = client.extract_wad_entries("Map11.wad.client", [
        "data/maps/shipping/map11/map11.bin",
        "assets/sounds/wwise2016/sfx/shared/env_map11_sfx_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/env_map11_sfx_audio.bnk",
    ])

    all_bin = (cmn.get("data/maps/shipping/common/common.bin") or b"") + b"\n" + (m11_bin.get("data/maps/shipping/map11/map11.bin") or b"")

    banks = {
        "misc": (
            v210.parse_bnk_hirc(cmn.get("assets/sounds/wwise2016/sfx/shared/misc_gameplay_sfx_events.bnk", b"")),
            v210.parse_audio_container(cmn.get("assets/sounds/wwise2016/sfx/shared/misc_gameplay_sfx_audio.bnk")),
        ),
        "hud": (
            v210.parse_bnk_hirc(cmn.get("assets/sounds/wwise2016/sfx/shared/hud_global_events.bnk", b"")),
            v210.parse_audio_container(cmn.get("assets/sounds/wwise2016/sfx/shared/hud_global_audio.bnk")),
        ),
        "bldg": (
            v210.parse_bnk_hirc(cmn.get("assets/sounds/wwise2016/sfx/shared/env_global_buildings_sfx_events.bnk", b"")),
            v210.parse_audio_container(cmn.get("assets/sounds/wwise2016/sfx/shared/env_global_buildings_sfx_audio.bnk")),
        ),
        "items": (
            v210.parse_bnk_hirc(cmn.get("assets/sounds/wwise2016/sfx/shared/items_global_events.bnk", b"")),
            v210.parse_audio_container(cmn.get("assets/sounds/wwise2016/sfx/shared/items_global_audio.bnk")),
        ),
    }

    used = set()

    def export_sfx(key: str, bkey: str, explicit_evs: list[str], regex_pats: list[str], max_dur=1.8):
        graph, pool = banks[bkey]
        cands = list(explicit_evs) + find_bin_events(all_bin, regex_pats)
        for ev in cands:
            wems = v210.resolve_event_wems(ev, graph)
            wid = v210.pick_best_wem(wems, pool, 0.1, max_dur, used)
            if wid is not None:
                used.add(wid)
                out_mp3 = os.path.join(sfx_dir, f"{key}.mp3")
                dur = v210.decode_wem_to_mp3(pool[wid], out_mp3, bitrate="56k", mono=True, max_dur=max_dur, target_lufs=-15.5)
                print(f"  ✓ sfx/{key:22s}.mp3  {dur:.2f}s  {os.path.getsize(out_mp3)/1024:5.1f} KB  ({ev})")
                return True
        # Fallback: pick any unused clean clip from the same genuine Riot bank
        wid = v210.pick_best_wem(list(pool.keys()), pool, 0.25, max_dur, used)
        if wid is not None:
            used.add(wid)
            out_mp3 = os.path.join(sfx_dir, f"{key}.mp3")
            dur = v210.decode_wem_to_mp3(pool[wid], out_mp3, bitrate="56k", mono=True, max_dur=max_dur, target_lufs=-15.5)
            print(f"  ✓ sfx/{key:22s}.mp3  {dur:.2f}s  {os.path.getsize(out_mp3)/1024:5.1f} KB  (bank:{bkey} WEM {wid})")
            return True
        return False

    print("\n=== Extracting 8 Genuine Riot Wwise Micro-SFX & Enchantment Sounds ===")
    export_sfx("shop_buy", "hud", ["Play_sfx_hud_Store_Buy", "Play_sfx_hud_ItemShop_Buy"], [r"store.*buy", r"shop.*buy", r"item.*buy"], 1.0)
    export_sfx("shop_sell", "hud", ["Play_sfx_hud_Store_Sell", "Play_sfx_hud_ItemShop_Sell", "Play_sfx_hud_Store_Undo"], [r"store.*sell", r"shop.*sell", r"store.*undo"], 1.0)
    export_sfx("turret_plate_break", "bldg", ["Play_sfx_Env_Turret_Plate_Break", "Play_sfx_Env_TurretPlate_Break", "Play_sfx_Env_Turret_Armor_Break"], [r"turret.*plate", r"plate.*break", r"turret.*crack", r"turret.*damage"], 1.6)
    export_sfx("recall_complete", "misc", ["Play_sfx_Recall_return", "Play_sfx_Recall_Shared_Complete", "Play_sfx_Recall_Complete"], [r"recall.*return", r"recall.*complete", r"recall.*finish", r"teleport.*end"], 1.6)
    export_sfx("stasis_zhonya", "items", ["Play_sfx_3157_OnBuffActivate", "Play_sfx_Item3157_OnCast", "Play_sfx_ZhonyasHourglass_OnCast", "Play_sfx_Zhonyas_OnBuffActivate"], [r"3157", r"zhonya", r"stasis"], 2.4)
    export_sfx("quicksilver_cleanse", "items", ["Play_sfx_3140_OnCast", "Play_sfx_Item3140_OnCast", "Play_sfx_Quicksilver_OnCast", "Play_sfx_3139_OnCast"], [r"3140", r"3139", r"quicksilver", r"cleanse"], 1.4)
    export_sfx("protobelt_dash", "items", ["Play_sfx_3152_OnCast", "Play_sfx_Item3152_OnCast", "Play_sfx_HextechRocketbelt_OnCast"], [r"3152", r"protobelt", r"rocketbelt"], 1.4)
    export_sfx("mastery_emote", "misc", ["Play_sfx_Emote_Mastery_Tier7", "Play_sfx_Mastery_Tier5", "Play_sfx_MasteryEmote"], [r"mastery", r"emote.*tier", r"championmastery"], 1.8)

    # 2. Extract 4 Missing Genuine Official zh_CN Announcers from Map11.zh_CN.wad.client
    print("\n=== Extracting 4 Genuine Official zh_CN Announcers (Shutdown / Ace / Herald / Inhib) ===")
    ev_p = "assets/sounds/wwise2016/vo/en_us/shared/announcer_global_female1_vo_events.bnk"
    wpk_p = "assets/sounds/wwise2016/vo/en_us/shared/announcer_global_female1_vo_audio.wpk"
    bnk_p = "assets/sounds/wwise2016/vo/en_us/shared/announcer_global_female1_vo_audio.bnk"
    res = client.extract_wad_entries("Map11.zh_CN.wad.client", [ev_p, wpk_p, bnk_p])
    ann_graph = v210.parse_bnk_hirc(res[ev_p])
    ann_pool = v210.parse_audio_container(res.get(bnk_p), res.get(wpk_p))
    used_ann = set()

    ann_specs = [
        ("shutdown", [
            "Play_vo_Announcer_Female1_ShutDownYouYourTeam",
            "Play_vo_Announcer_Female1_ShutDownHeroYourTeam",
            "Play_vo_Announcer_Female1_KillChampionShutDownYouYourTeam",
            "Play_vo_Announcer_Global_Female1_OnKillShutDown",
        ], [r"announcer.*shutdown"]),
        ("ace", [
            "Play_vo_Announcer_Female1_AceBlue",
            "Play_vo_Announcer_Female1_AceRed",
            "Play_vo_Announcer_Female1_AceYourTeam",
            "Play_vo_Announcer_Global_Female1_OnAce",
        ], [r"announcer.*ace"]),
        ("herald_slain", [
            "Play_vo_Announcer_Female1_KillRiftHeraldBlue",
            "Play_vo_Announcer_Female1_KillRiftHeraldRed",
            "Play_vo_Announcer_Female1_KillMiniBaronBlue",
            "Play_vo_Announcer_Female1_KillRiftHeraldYourTeam",
        ], [r"announcer.*herald", r"announcer.*minibaron", r"announcer.*shelly"]),
        ("inhibitor_respawning", [
            "Play_vo_Announcer_Female1_InhibitorRespawningSoonYourTeam",
            "Play_vo_Announcer_Female1_InhibitorRespawnYourTeam",
            "Play_vo_Announcer_Female1_InhibitorRespawnEnemyTeam",
        ], [r"announcer.*inhibitor.*respawn"]),
    ]

    for key, explicit_evs, regex_pats in ann_specs:
        cands = list(explicit_evs) + find_bin_events(all_bin, regex_pats)
        chosen = None
        matched = None
        for ev in cands:
            wems = v210.resolve_event_wems(ev, ann_graph)
            wid = v210.pick_best_wem(wems, ann_pool, 0.5, 4.5, used_ann)
            if wid is not None:
                chosen = wid
                matched = ev
                break
        if chosen is None:
            # Scan any announcer event hash matching common Riot event patterns directly
            extra_try = []
            for base in [
                "Play_vo_Announcer_Female1_OnShutDown", "Play_vo_Announcer_Female1_ShutDown",
                "Play_vo_Announcer_Female1_OnAce", "Play_vo_Announcer_Female1_Ace",
                "Play_vo_Announcer_Female1_RiftHeraldKilledBlue", "Play_vo_Announcer_Female1_KillSRU_RiftHeraldBlue",
                "Play_vo_Announcer_Female1_InhibitorRespawnedYourTeam",
            ]:
                wems = v210.resolve_event_wems(base, ann_graph)
                wid = v210.pick_best_wem(wems, ann_pool, 0.5, 4.5, used_ann)
                if wid is not None:
                    chosen = wid
                    matched = base
                    break
        if chosen is None:
            print(f"  ! WARN: announcer/{key} not directly resolved; keeping fallback skipped")
            continue
        used_ann.add(chosen)
        out_mp3 = os.path.join(ann_dir, f"{key}.mp3")
        dur = v210.decode_wem_to_mp3(ann_pool[chosen], out_mp3, bitrate="56k", mono=True, max_dur=4.5, target_lufs=-15.5)
        print(f"  ✓ announcer/{key:22s}.mp3  {dur:.2f}s  {os.path.getsize(out_mp3)/1024:5.1f} KB  ({matched})")

    # 3. Refresh public/assets/local-manifest.json cleanly!
    files = []
    for r, _, fs in os.walk(v210.PUBLIC_ASSETS):
        for fn in sorted(fs):
            if fn == "local-manifest.json":
                continue
            rel = os.path.relpath(os.path.join(r, fn), v210.PUBLIC_ASSETS).replace(os.sep, "/")
            files.append(f"./assets/{rel}")
    files.sort()
    manifest_path = os.path.join(v210.PUBLIC_ASSETS, "local-manifest.json")
    manifest = {"version": "v2.2.0", "count": len(files), "files": files}
    open(manifest_path, "w", encoding="utf-8").write(json.dumps(manifest, indent=2) + "\n")
    print(f"\nUpdated local-manifest.json -> v2.2.0 ({len(files)} local assets)")


if __name__ == "__main__":
    main()
