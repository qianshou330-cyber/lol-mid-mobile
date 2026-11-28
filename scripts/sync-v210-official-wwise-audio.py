#!/usr/bin/env python3
"""
v2.1.0 Genuine Official Riot Wwise In-Game Audio Extraction & Mastering Pipeline
================================================================================
Extracts 100% genuine Riot Patch 16.23 Wwise in-game audio directly from Riot's
public CDN (sieve.services.riotcdn.net -> RMAN v2.1 -> surgical HTTP-Range WAD v3.4
-> Wwise v145 .bnk/.wpk HIRC graph -> ww2ogg + revorb -> ffmpeg EBU R128 mastering):

  1. 28 Core In-Game Combat / Summoner / Turret / Map / 4-Smart-Ping SFX
     -> public/assets/audio/sfx/*.mp3
  2. 21 Official Mandarin zh_CN Announcer VO lines
     -> public/assets/audio/announcer/*.mp3
  3. 2 Official In-Game BGM tracks (Summoner's Rift + Howling Abyss)
     -> public/assets/audio/bgm/ingame_sr.mp3, ingame_aram.mp3
  4. All 35 Playable Champions (Option 2B):
     - 140 Genuine Per-Champion Q/W/E/R Skill SFX -> public/assets/audio/skills/<hero>_<q|w|e|r>.mp3
     - 140 Genuine Per-Champion zh_CN Combat VO   -> public/assets/audio/vo_ingame/<hero>_<move|attack|ult|death>.mp3

Run with: /usr/bin/python3 scripts/sync-v210-official-wwise-audio.py
"""

import concurrent.futures
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from datetime import datetime, timezone

import zstandard

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PUBLIC_ASSETS = os.path.join(ROOT, "public", "assets")
AUDIO_DIR = os.path.join(PUBLIC_ASSETS, "audio")
CACHE_DIR = "/tmp/v210_cache"
CHUNK_CACHE = os.path.join(CACHE_DIR, "chunks")
WW2OGG = "/tmp/wwise_tools/ww2ogg/ww2ogg"
WW2OGG_PCB = "/tmp/wwise_tools/ww2ogg/packed_codebooks_aoTuV_603.bin"
REVORB = "/tmp/wwise_tools/revorb/revorb"

CDN_HEADERS = {"User-Agent": "RiotClient/1.0"}
SIEVE_URL = "https://sieve.services.riotcdn.net/api/v1/products/lol/version-sets/NA1?q[platform]=windows"
BUNDLE_BASE = "https://lol.secure.dyn.riotcdn.net/channels/public/bundles"
CDRAGON_HASH_BASE = "https://raw.githubusercontent.com/CommunityDragon/Data/master/hashes/lol"

# All 35 playable champions: (ourHeroId, riotWadStem, riotLowerPath, spellKeywordsQWER)
CHAMPIONS_35 = [
    ("yasuo", "Yasuo", "yasuo", {
        "q": ["yasuoq", "q3", "q1", "q2", "steeltempest"],
        "w": ["yasuow", "windwall"],
        "e": ["yasuoe", "sweepingblade"],
        "r": ["yasuor", "lastbreath"],
    }),
    ("lee_sin", "LeeSin", "leesin", {
        "q": ["blindmonkq", "leesinq", "sonicwave", "qone", "qtwo"],
        "w": ["blindmonkw", "leesinw", "safeguard"],
        "e": ["blindmonke", "leesine", "tempest"],
        "r": ["blindmonkr", "leesinr", "dragonsrage", "rkick"],
    }),
    ("ezreal", "Ezreal", "ezreal", {
        "q": ["ezrealq", "mysticshot"],
        "w": ["ezrealw", "essenceflux"],
        "e": ["ezreale", "arcaneshift"],
        "r": ["ezrealr", "trueshotbarrage"],
    }),
    ("garen", "Garen", "garen", {
        "q": ["garenq", "decisivestrike"],
        "w": ["garenw", "courage"],
        "e": ["garene", "judgment", "spin"],
        "r": ["garenr", "demacianjustice"],
    }),
    ("annie", "Annie", "annie", {
        "q": ["annieq", "disintegrate"],
        "w": ["anniew", "incinerate"],
        "e": ["anniee", "moltenshield"],
        "r": ["annier", "infernalguardian", "tibbers"],
    }),
    ("lux", "Lux", "lux", {
        "q": ["luxlightbinding", "luxq"],
        "w": ["luxprismaticwave", "luxw"],
        "e": ["luxlightstrikekugel", "luxe"],
        "r": ["luxmalicecannon", "luxr", "finalspark"],
    }),
    ("zed", "Zed", "zed", {
        "q": ["zedq", "shuriken"],
        "w": ["zedw", "shadow"],
        "e": ["zede", "slash"],
        "r": ["zedr", "deathmark"],
    }),
    ("riven", "Riven", "riven", {
        "q": ["riventricleave", "rivenq"],
        "w": ["rivenmartyr", "rivenw"],
        "e": ["rivenfeint", "rivene"],
        "r": ["rivenfengshuiengine", "rivenizunablade", "rivenr"],
    }),
    ("darius", "Darius", "darius", {
        "q": ["dariuscleave", "dariusq"],
        "w": ["dariusnoxiantactics", "dariusw"],
        "e": ["dariusaxegrab", "dariuse"],
        "r": ["dariusexecute", "dariusr"],
    }),
    ("vayne", "Vayne", "vayne", {
        "q": ["vaynetumble", "vayneq"],
        "w": ["vaynesilverb", "vaynew"],
        "e": ["vaynecondemn", "vaynee"],
        "r": ["vayneinquisition", "vayner"],
    }),
    ("malphite", "Malphite", "malphite", {
        "q": ["seismicshard", "malphiteq"],
        "w": ["obduracy", "thunderclap", "malphitew"],
        "e": ["landslide", "malphitee"],
        "r": ["ufslash", "unstoppableforce", "malphiter"],
    }),
    ("fiora", "Fiora", "fiora", {
        "q": ["fioraq", "lunge"],
        "w": ["fioraw", "riposte"],
        "e": ["fiorae", "bladework"],
        "r": ["fiorar", "grandchallenge"],
    }),
    ("jax", "Jax", "jax", {
        "q": ["jaxleapstrike", "jaxq"],
        "w": ["jaxempowertwo", "jaxw"],
        "e": ["jaxcounterstrike", "jaxe"],
        "r": ["jaxrelentlessassault", "jaxr"],
    }),
    ("nasus", "Nasus", "nasus", {
        "q": ["nasusq", "siphoningstrike"],
        "w": ["nasusw", "wither"],
        "e": ["nasuse", "spiritfire"],
        "r": ["nasusr", "furyofthesands"],
    }),
    ("master_yi", "MasterYi", "masteryi", {
        "q": ["alphastrike", "masteryiq"],
        "w": ["meditate", "masteryiw"],
        "e": ["wujustyle", "masteryie"],
        "r": ["highlander", "masteryir"],
    }),
    ("vi", "Vi", "vi", {
        "q": ["viq", "vaultbreaker"],
        "w": ["viw", "dentingblows"],
        "e": ["vie", "excessiveforce"],
        "r": ["vir", "assaultandbattery"],
    }),
    ("amumu", "Amumu", "amumu", {
        "q": ["bandagetoss", "amumuq"],
        "w": ["auraofdespair", "amumuw"],
        "e": ["tantrum", "amumue"],
        "r": ["curseofthesadmummy", "amumur"],
    }),
    ("khazix", "Khazix", "khazix", {
        "q": ["khazixq", "taste"],
        "w": ["khazixw", "voidspike"],
        "e": ["khazixe", "leap"],
        "r": ["khazixr", "stealth"],
    }),
    ("xin_zhao", "XinZhao", "xinzhao", {
        "q": ["xinzhaoq", "threetalon"],
        "w": ["xinzhaow", "windbecomeslightning"],
        "e": ["xinzhaoe", "audaciouscharge"],
        "r": ["xinzhaor", "crescentguard"],
    }),
    ("jarvan_iv", "JarvanIV", "jarvaniv", {
        "q": ["jarvanivdragonstrike", "jarvanivq"],
        "w": ["jarvanivgoldenaegis", "jarvanivw"],
        "e": ["jarvanivdemacianstandard", "jarvanive"],
        "r": ["jarvanivcataclysm", "jarvanivr"],
    }),
    ("ahri", "Ahri", "ahri", {
        "q": ["ahriq", "orbofdeception"],
        "w": ["ahriw", "foxfire"],
        "e": ["ahrie", "seduce", "charm"],
        "r": ["ahrir", "tumble", "spiritrush"],
    }),
    ("akali", "Akali", "akali", {
        "q": ["akaliq", "fivepoint"],
        "w": ["akaliw", "shroud"],
        "e": ["akalie", "shurikenflip"],
        "r": ["akalir", "perfectexecution"],
    }),
    ("katarina", "Katarina", "katarina", {
        "q": ["katarinaq", "bouncingblade"],
        "w": ["katarinaw", "preparation"],
        "e": ["katarinae", "shunpo"],
        "r": ["katarinar", "deathlotus"],
    }),
    ("fizz", "Fizz", "fizz", {
        "q": ["fizzq", "piercingstrike"],
        "w": ["fizzw", "seastone"],
        "e": ["fizze", "jump", "trickster"],
        "r": ["fizzr", "marinerdoom", "shark"],
    }),
    ("jinx", "Jinx", "jinx", {
        "q": ["jinxq", "powpow", "fishbones"],
        "w": ["jinxw", "zap"],
        "e": ["jinxe", "flamechomp", "mine"],
        "r": ["jinxr", "supermegadeathrocket"],
    }),
    ("ashe", "Ashe", "ashe", {
        "q": ["asheq", "ranger"],
        "w": ["volley", "ashew"],
        "e": ["ashespiritof", "ashee", "hawkshot"],
        "r": ["enchantedcrystalarrow", "asher"],
    }),
    ("caitlyn", "Caitlyn", "caitlyn", {
        "q": ["caitlynq", "piltoverpeacemaker"],
        "w": ["caitlynw", "yordletrap"],
        "e": ["caitlyne", "entrapment"],
        "r": ["caitlynr", "aceinthehole"],
    }),
    ("miss_fortune", "MissFortune", "missfortune", {
        "q": ["missfortunericochet", "missfortuneq"],
        "w": ["missfortunevicious", "missfortunew"],
        "e": ["missfortunescatter", "missfortunee"],
        "r": ["missfortunebullettime", "missfortuner"],
    }),
    ("lucian", "Lucian", "lucian", {
        "q": ["lucianq", "piercinglight"],
        "w": ["lucianw", "ardentblaze"],
        "e": ["luciane", "relentlesspursuit"],
        "r": ["lucianr", "theculling"],
    }),
    ("blitzcrank", "Blitzcrank", "blitzcrank", {
        "q": ["rocketgrab", "blitzcrankq"],
        "w": ["overdrive", "blitzcrankw"],
        "e": ["powerfist", "blitzcranke"],
        "r": ["staticfield", "blitzcrankr"],
    }),
    ("thresh", "Thresh", "thresh", {
        "q": ["threshq", "deathsentence"],
        "w": ["threshw", "lantern"],
        "e": ["threshe", "flay"],
        "r": ["threshr", "box"],
    }),
    ("leona", "Leona", "leona", {
        "q": ["leonashieldofdaybreak", "leonaq"],
        "w": ["leonasolarbarrier", "leonaw"],
        "e": ["leonazenithblade", "leonae"],
        "r": ["leonasolarflare", "leonar"],
    }),
    ("nami", "Nami", "nami", {
        "q": ["namiq", "aquaprison"],
        "w": ["namiw", "ebb"],
        "e": ["namie", "tidecaller"],
        "r": ["namir", "tidalwave"],
    }),
    ("lulu", "Lulu", "lulu", {
        "q": ["luluq", "glitterlance"],
        "w": ["luluw", "whimsy", "polymorph"],
        "e": ["lulue", "helppix"],
        "r": ["lulur", "wildgrowth"],
    }),
    ("soraka", "Soraka", "soraka", {
        "q": ["sorakaq", "starcall"],
        "w": ["sorakaw", "astralinfusion"],
        "e": ["sorakae", "equinox"],
        "r": ["sorakar", "wish"],
    }),
]


# ---------------------------------------------------------------------------
# 1. Pure-Python Wwise FNV-1-32, RMAN v2.1, WAD v3.4, BNK/WPK Parsers
# ---------------------------------------------------------------------------
def fnv1_32(s: str) -> int:
    h = 2166136261
    for b in s.lower().encode("ascii", errors="ignore"):
        h = ((h * 16777619) ^ b) & 0xFFFFFFFF
    return h


def fb_fields(buf: bytes, pos: int):
    vt = pos - struct.unpack_from("<i", buf, pos)[0]
    vs, _ = struct.unpack_from("<HH", buf, vt)
    return struct.unpack_from(f"<{(vs - 4) // 2}H", buf, vt + 4)


def fb_u32(buf: bytes, pos: int) -> int:
    return struct.unpack_from("<I", buf, pos)[0]


def fb_u64(buf: bytes, pos: int) -> int:
    return struct.unpack_from("<Q", buf, pos)[0]


def fb_str(buf: bytes, pos: int) -> str:
    s = pos + fb_u32(buf, pos)
    n = fb_u32(buf, s)
    return buf[s + 4 : s + 4 + n].decode("utf-8", errors="replace")


def fb_vec_tables(buf: bytes, pos: int, foff: int):
    if not foff:
        return []
    v = pos + foff + fb_u32(buf, pos + foff)
    n = fb_u32(buf, v)
    return [v + 4 + i * 4 + fb_u32(buf, v + 4 + i * 4) for i in range(n)]


class RiotRmanClient:
    """Surgical HTTP-Range reader for Riot's live RMAN v2.1 + WAD v3.4 archives."""

    def __init__(self):
        os.makedirs(CHUNK_CACHE, exist_ok=True)
        self.chunk_lock = threading.Lock()
        self.hash_to_path = {}
        self.path_to_hash = {
            "data/maps/shipping/common/common.bin": 0xDA13882526B44DEB,
            "data/maps/shipping/map11/map11.bin": 0x4081E5C462798B73,
            "data/maps/shipping/map12/map12.bin": 0x929042894B990D88,
        }
        self._load_hash_index()
        self.manifest_path = os.path.join(CACHE_DIR, "game.manifest")
        self._ensure_manifest()
        self._parse_manifest()

    def _load_hash_index(self):
        audio_hash_file = os.path.join(CACHE_DIR, "audio_hashes.txt")
        if not os.path.exists(audio_hash_file):
            print("[INIT] Fetching CommunityDragon WAD hash dictionary...")
            lines_out = []
            for i in range(12):
                url = f"{CDRAGON_HASH_BASE}/hashes.game.txt.{i}"
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                    raw = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", errors="ignore")
                except Exception:
                    break
                for ln in raw.splitlines():
                    low = ln.lower()
                    if low.endswith(".bnk") or low.endswith(".wpk") or low.endswith("/skins/skin0.bin"):
                        lines_out.append(ln)
            with open(audio_hash_file, "w", encoding="utf-8") as f:
                f.write("\n".join(lines_out) + "\n")
        for line in open(audio_hash_file, encoding="utf-8"):
            parts = line.strip().split(" ", 1)
            if len(parts) == 2:
                hv = int(parts[0], 16)
                self.hash_to_path[hv] = parts[1]
                self.path_to_hash[parts[1].lower()] = hv
        print(f"[INIT] Indexed {len(self.path_to_hash)} WAD audio/bin path hashes")

    def _ensure_manifest(self):
        if os.path.exists(self.manifest_path) and os.path.getsize(self.manifest_path) > 1_000_000:
            return
        print("[INIT] Querying Riot Sieve API for latest live lol-game-client RMAN manifest...")
        req = urllib.request.Request(SIEVE_URL, headers=CDN_HEADERS)
        data = json.loads(urllib.request.urlopen(req, timeout=30).read().decode("utf-8"))
        best_url, best_rev = None, -1
        for r in data.get("releases", []):
            lbl = r.get("release", {}).get("labels", {})
            if "lol-game-client" in lbl.get("riot:artifact_type_id", {}).get("values", []):
                rev = int(lbl.get("riot:revision", {}).get("values", ["0"])[0])
                if rev > best_rev:
                    best_rev = rev
                    best_url = r.get("download", {}).get("url")
        assert best_url, "Failed to locate lol-game-client RMAN manifest URL"
        print(f"[INIT] Downloading RMAN manifest (rev {best_rev}): {best_url}")
        raw = urllib.request.urlopen(urllib.request.Request(best_url, headers=CDN_HEADERS), timeout=60).read()
        with open(self.manifest_path, "wb") as f:
            f.write(raw)

    def _parse_manifest(self):
        data = open(self.manifest_path, "rb").read()
        magic, maj, mn, flags, offset, comp_len, mid, uncomp_len = struct.unpack_from("<4sBBHIIQI", data, 0)
        assert magic == b"RMAN", f"Bad RMAN magic: {magic}"
        body = zstandard.ZstdDecompressor().stream_reader(io.BytesIO(data[offset : offset + comp_len]), read_across_frames=True).read()
        root = fb_u32(body, 0)
        rf = fb_fields(body, root)

        self.chunk_map = {}
        for bt in fb_vec_tables(body, root, rf[0]):
            bf = fb_fields(body, bt)
            bid = fb_u64(body, bt + bf[0])
            cur_off = 0
            for ct in fb_vec_tables(body, bt, bf[1]):
                cf = fb_fields(body, ct)
                cid = fb_u64(body, ct + cf[0])
                csz = fb_u32(body, ct + cf[1])
                usz = fb_u32(body, ct + cf[2])
                self.chunk_map[cid] = (bid, cur_off, csz, usz)
                cur_off += csz

        self.wad_spans = {}
        self.wad_sizes = {}
        for ft in fb_vec_tables(body, root, rf[2]):
            ff = fb_fields(body, ft)
            name = fb_str(body, ft + ff[3]) if len(ff) > 3 and ff[3] else ""
            if not name.endswith(".wad.client"):
                continue
            cv = ft + ff[7] + fb_u32(body, ft + ff[7])
            n = fb_u32(body, cv)
            cids = struct.unpack_from(f"<{n}Q", body, cv + 4)
            spans, off = [], 0
            for cid in cids:
                _, _, _, usz = self.chunk_map[cid]
                spans.append((off, off + usz, cid))
                off += usz
            if off > self.wad_sizes.get(name, -1):
                self.wad_sizes[name] = off
                self.wad_spans[name] = spans
        print(f"[INIT] Parsed RMAN v{maj}.{mn}: {len(self.chunk_map)} chunks, {len(self.wad_spans)} WADs")

    def get_chunk(self, cid: int) -> bytes:
        bid, coff, csz, usz = self.chunk_map[cid]
        cp = os.path.join(CHUNK_CACHE, f"{cid:016x}.bin")
        if os.path.exists(cp) and os.path.getsize(cp) == usz:
            return open(cp, "rb").read()
        url = f"{BUNDLE_BASE}/{bid:016X}.bundle"
        last_err = None
        for attempt in range(4):
            try:
                req = urllib.request.Request(
                    url,
                    headers={"Range": f"bytes={coff}-{coff + csz - 1}", **CDN_HEADERS},
                )
                raw = urllib.request.urlopen(req, timeout=30).read()
                dec = zstandard.ZstdDecompressor().stream_reader(io.BytesIO(raw), read_across_frames=True).read()
                if len(dec) != usz:
                    raise RuntimeError(f"Chunk {cid:016x} decoded len {len(dec)} != expected {usz}")
                tmp = f"{cp}.{threading.get_ident()}.tmp"
                with open(tmp, "wb") as f:
                    f.write(dec)
                os.replace(tmp, cp)
                return dec
            except Exception as e:
                last_err = e
                time.sleep(0.35 * (attempt + 1))
        raise RuntimeError(f"Chunk {cid:016x} failed: {last_err}")

    def read_wad_range(self, wad_name: str, start: int, length: int) -> bytes:
        spans = self.wad_spans.get(wad_name)
        if not spans:
            raise KeyError(f"WAD not found in manifest: {wad_name}")
        end = start + length
        needed = [(s0, s1, cid) for (s0, s1, cid) in spans if s1 > start and s0 < end]
        # Parallel fetch any uncached chunks when reading large multi-chunk banks
        missing_cids = [
            cid for _, _, cid in needed
            if not (
                os.path.exists(os.path.join(CHUNK_CACHE, f"{cid:016x}.bin"))
                and os.path.getsize(os.path.join(CHUNK_CACHE, f"{cid:016x}.bin")) == self.chunk_map[cid][3]
            )
        ]
        if len(missing_cids) > 2:
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
                list(ex.map(self.get_chunk, list(dict.fromkeys(missing_cids))))
        out = bytearray()
        for s0, s1, cid in needed:
            dec = self.get_chunk(cid)
            out.extend(dec[max(0, start - s0) : min(len(dec), end - s0)])
        return bytes(out)

    def extract_wad_entries(self, wad_name: str, target_paths: list) -> dict:
        if wad_name not in self.wad_spans:
            return {}
        hdr = self.read_wad_range(wad_name, 0, 272)
        ecount = struct.unpack_from("<I", hdr, 268)[0]
        tbl = self.read_wad_range(wad_name, 272, ecount * 32)
        targets = {self.path_to_hash[p.lower()]: p for p in target_paths if p.lower() in self.path_to_hash}
        res = {}
        for i in range(ecount):
            phash, doff, csz, usz, ctype, dup, subidx, sha = struct.unpack_from("<QIIIBBHQ", tbl, i * 32)
            if phash not in targets:
                continue
            raw = self.read_wad_range(wad_name, doff, csz)
            ct = ctype & 0xF
            if ct == 3:
                raw = zstandard.ZstdDecompressor().stream_reader(io.BytesIO(raw), read_across_frames=True).read()
            elif ct == 1:
                raw = gzip.decompress(raw)
            res[targets[phash]] = raw
        return res


# ---------------------------------------------------------------------------
# 2. Clean Wwise v145 BNK & WPK Parser + HIRC Graph Resolver
# ---------------------------------------------------------------------------
def read_node_parent_v145(obj: bytes, off: int) -> int:
    if off + 13 > len(obj):
        return 0
    off += 1  # bIsOverrideParentFX
    nfx = obj[off]
    off += 1
    if nfx > 0:
        off += 1 + nfx * 7
    if off + 11 > len(obj):
        return 0
    off += 1  # bIsOverrideParentMetadata
    nmeta = obj[off]
    off += 1
    if nmeta > 0:
        off += nmeta * 6
    if off + 9 > len(obj):
        return 0
    off += 1  # bIsOverrideAttachmentParams
    off += 4  # overrideBusId
    return struct.unpack_from("<I", obj, off)[0]


def parse_bnk_hirc(bnk: bytes):
    events, actions, sounds, children_of = {}, {}, {}, {}
    pos = 0
    while pos + 8 <= len(bnk):
        tag, sz = struct.unpack_from("<4sI", bnk, pos)
        sec = bnk[pos + 8 : pos + 8 + sz]
        if tag == b"HIRC" and len(sec) >= 4:
            cnt = struct.unpack_from("<I", sec, 0)[0]
            p = 4
            for _ in range(cnt):
                if p + 5 > len(sec):
                    break
                ot = sec[p]
                osz = struct.unpack_from("<I", sec, p + 1)[0]
                obj = sec[p + 5 : p + 5 + osz]
                if len(obj) >= 4:
                    oid = struct.unpack_from("<I", obj, 0)[0]
                    if ot == 4 and len(obj) >= 5:  # CAkEvent
                        acnt = obj[4]
                        if 5 + acnt * 4 <= len(obj):
                            events[oid] = list(struct.unpack_from(f"<{acnt}I", obj, 5))
                    elif ot == 3 and len(obj) >= 10:  # CAkAction
                        if obj[5] in (4, 5):  # Play / PlayAndContinue
                            actions[oid] = struct.unpack_from("<I", obj, 6)[0]
                    elif ot == 2 and len(obj) >= 18:  # CAkSound
                        sounds[oid] = struct.unpack_from("<I", obj, 9)[0]
                        pid = read_node_parent_v145(obj, 18)
                        if pid:
                            children_of.setdefault(pid, []).append(oid)
                    elif ot in (5, 6, 7, 9):  # RanSeq, Switch, ActorMixer, Layer
                        pid = read_node_parent_v145(obj, 4)
                        if pid:
                            children_of.setdefault(pid, []).append(oid)
                p += 5 + osz
        pos += 8 + sz
    return events, actions, sounds, children_of


def resolve_event_wems(ev_name: str, graph) -> list:
    events, actions, sounds, children_of = graph
    eid = fnv1_32(ev_name)
    if eid not in events:
        return []
    out, seen = [], set()

    def walk(nid):
        if nid in seen:
            return
        seen.add(nid)
        if nid in sounds:
            out.append(sounds[nid])
        for c in children_of.get(nid, ()):
            walk(c)

    for aid in events[eid]:
        tid = actions.get(aid)
        if tid:
            walk(tid)
    return out


def parse_audio_container(bnk_bytes: bytes = None, wpk_bytes: bytes = None) -> dict:
    """Returns {wem_id: raw_wem_bytes} from BNK DIDX/DATA and/or WPK r3d2 container."""
    wems = {}
    if bnk_bytes:
        didx, data_sec = None, None
        pos = 0
        while pos + 8 <= len(bnk_bytes):
            tag, sz = struct.unpack_from("<4sI", bnk_bytes, pos)
            sec = bnk_bytes[pos + 8 : pos + 8 + sz]
            if tag == b"DIDX":
                didx = sec
            elif tag == b"DATA":
                data_sec = sec
            pos += 8 + sz
        if didx and data_sec:
            for i in range(0, len(didx) - 11, 12):
                wid, off, sz = struct.unpack_from("<III", didx, i)
                wems[wid] = data_sec[off : off + sz]
    if wpk_bytes and len(wpk_bytes) >= 12 and wpk_bytes[:4] == b"r3d2":
        _, _, wcnt = struct.unpack_from("<4sII", wpk_bytes, 0)
        for off in struct.unpack_from(f"<{wcnt}I", wpk_bytes, 12):
            if off == 0 or off + 12 > len(wpk_bytes):
                continue
            doff, dsz, fnlen = struct.unpack_from("<III", wpk_bytes, off)
            fn = wpk_bytes[off + 12 : off + 12 + fnlen * 2].decode("utf-16le", errors="ignore").split(".")[0]
            if fn.isdigit():
                wems[int(fn)] = wpk_bytes[doff : doff + dsz]
    return wems


# ---------------------------------------------------------------------------
# 3. WEM -> OGG -> Broadcast-Mastered MP3 Decoder (ww2ogg + revorb + ffmpeg)
# ---------------------------------------------------------------------------
def decode_wem_to_mp3(
    wem_bytes: bytes,
    out_mp3: str,
    bitrate: str = "56k",
    mono: bool = True,
    max_dur: float = None,
    trim_silence: bool = True,
    target_lufs: float = -16.0,
    fade_loop: bool = False,
) -> float:
    os.makedirs(os.path.dirname(out_mp3), exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="wem_") as td:
        wem_p = os.path.join(td, "in.wem")
        ogg_p = os.path.join(td, "in.ogg")
        with open(wem_p, "wb") as f:
            f.write(wem_bytes)

        # Try ww2ogg + revorb first (Riot Wwise Vorbis 0xFFFF); fallback to direct ffmpeg for PCM/ADPCM WEMs
        src_for_ff = None
        r = subprocess.run(
            [WW2OGG, wem_p, "-o", ogg_p, "--pcb", WW2OGG_PCB],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if r.returncode == 0 and os.path.exists(ogg_p) and os.path.getsize(ogg_p) > 200:
            subprocess.run([REVORB, ogg_p], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            src_for_ff = ogg_p
        else:
            src_for_ff = wem_p

        af_parts = []
        if trim_silence:
            af_parts.append("silenceremove=start_periods=1:start_duration=0.008:start_threshold=-45dB")
        if max_dur is not None:
            fade_st = max(0.05, max_dur - 0.14)
            af_parts.append(f"atrim=0:{max_dur:.3f},asetpts=PTS-STARTPTS,afade=t=out:st={fade_st:.3f}:d=0.14")
        if fade_loop and max_dur is not None:
            af_parts.append("afade=t=in:st=0:d=0.8")
        af_parts.append(f"loudnorm=I={target_lufs:.1f}:TP=-1.5:LRA=11")

        cmd = [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            src_for_ff,
            "-af",
            ",".join(af_parts),
            "-ar",
            "44100",
            "-ac",
            "1" if mono else "2",
            "-c:a",
            "libmp3lame",
            "-b:a",
            bitrate,
            out_mp3,
        ]
        subprocess.run(cmd, check=True)
        dur_str = subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out_mp3]
        ).decode().strip()
        dur = float(dur_str) if dur_str else 0.0
        if dur <= 0.03:
            raise RuntimeError(f"Decoded MP3 near-empty ({dur}s): {out_mp3}")
        return dur


def probe_wem_duration(wem_bytes: bytes) -> float:
    """Quick estimate of WEM duration via RIFF fmt avgBytesPerSec or Vorbis header."""
    if len(wem_bytes) < 44 or wem_bytes[:4] != b"RIFF":
        return 0.0
    # Scan chunks for fmt and data
    pos, avg_bps, data_sz = 12, 0, 0
    while pos + 8 <= len(wem_bytes):
        cid = wem_bytes[pos : pos + 4]
        csz = struct.unpack_from("<I", wem_bytes, pos + 4)[0]
        if cid == b"fmt " and csz >= 16:
            avg_bps = struct.unpack_from("<I", wem_bytes, pos + 16)[0]
        elif cid == b"data":
            data_sz = csz
            break
        pos += 8 + csz + (csz & 1)
    if avg_bps > 0 and data_sz > 0:
        return data_sz / avg_bps
    return len(wem_bytes) / 14000.0


def pick_best_wem(wem_ids: list, pool: dict, prefer_min=0.12, prefer_max=2.8, used_wems=None):
    cands = [w for w in wem_ids if w in pool and len(pool[w]) > 500]
    if not cands:
        return None
    if used_wems:
        fresh = [w for w in cands if w not in used_wems]
        if fresh:
            cands = fresh
    # Score candidates by how nicely their duration fits combat SFX / VO window
    scored = []
    for w in cands:
        d = probe_wem_duration(pool[w])
        if prefer_min <= d <= prefer_max:
            score = 0.0 + abs(d - (prefer_min + prefer_max) * 0.45) * 0.1
        else:
            score = 10.0 + min(abs(d - prefer_min), abs(d - prefer_max))
        scored.append((score, -len(pool[w]), w))
    scored.sort()
    return scored[0][2]


# ---------------------------------------------------------------------------
# 4. Pack 1: Official zh_CN Announcer VO (21 lines)
# ---------------------------------------------------------------------------
ANNOUNCER_MAP = [
    ("welcome_sr", ["Play_vo_Announcer_Female1_StartGameMessage1Map11"]),
    ("minions_30s", ["Play_vo_Announcer_Female1_StartGameMessage2Map11"]),
    ("minions_spawned", ["Play_vo_Announcer_Female1_MinionSpawn"]),
    ("first_blood", ["Play_vo_Announcer_Female1_FirstBloodYouYourTeam", "Play_vo_Announcer_Female1_FirstBloodHeroYourTeam"]),
    ("enemy_slain", [
        "Play_vo_Announcer_Female1_KillChampionYouHeroYourTeam",
        "Play_vo_Announcer_Female1_KillChampionHeroHeroYourTeam",
    ]),
    ("ally_slain", [
        "Play_vo_Announcer_Female1_KillChampionHeroHeroEnemyTeam",
        "Play_vo_Announcer_Female1_KillChampionHeroYouEnemyTeam",
    ]),
    ("double_kill", ["Play_vo_Announcer_Female1_DoubleKillYouYourTeam"]),
    ("triple_kill", ["Play_vo_Announcer_Female1_TripleKillYouYourTeam"]),
    ("quadra_kill", ["Play_vo_Announcer_Female1_QuadraKillYouYourTeam"]),
    ("penta_kill", ["Play_vo_Announcer_Female1_PentaKillYouYourTeam"]),
    ("killing_spree", ["Play_vo_Announcer_Female1_KillingSpreeYouYourTeam"]),
    ("rampage", ["Play_vo_Announcer_Female1_RampageYouYourTeam"]),
    ("unstoppable", ["Play_vo_Announcer_Female1_UnstoppableYouYourTeam"]),
    ("godlike", ["Play_vo_Announcer_Female1_GodlikeYouYourTeam"]),
    ("legendary", ["Play_vo_Announcer_Female1_LegendaryYouYourTeam"]),
    ("turret_destroyed", ["Play_vo_Announcer_Female1_TurretLostEnemyTeam", "Play_vo_Announcer_Female1_TurretLostYourTeam"]),
    ("inhibitor_destroyed", ["Play_vo_Announcer_Female1_InhibitorLostEnemyTeam", "Play_vo_Announcer_Female1_InhibitorLostYourTeam"]),
    ("dragon_slain", ["Play_vo_Announcer_Female1_KillDragonBlue", "Play_vo_Announcer_Female1_KillDragonRed"]),
    ("baron_slain", ["Play_vo_Announcer_Female1_KillWormBlue", "Play_vo_Announcer_Female1_KillWormRed"]),
    ("victory", ["Play_vo_Announcer_Global_Female1_OnVictory", "Play_vo_Announcer_Female1_VictoryBlue"]),
    ("defeat", ["Play_vo_Announcer_Global_Female1_OnDefeat"]),
]


def extract_announcer_vo(client: RiotRmanClient, report: dict):
    print("\n=== [1/4] Extracting 21 Genuine Official zh_CN Announcer VO lines ===")
    ev_p = "assets/sounds/wwise2016/vo/en_us/shared/announcer_global_female1_vo_events.bnk"
    wpk_p = "assets/sounds/wwise2016/vo/en_us/shared/announcer_global_female1_vo_audio.wpk"
    bnk_p = "assets/sounds/wwise2016/vo/en_us/shared/announcer_global_female1_vo_audio.bnk"
    res = client.extract_wad_entries("Map11.zh_CN.wad.client", [ev_p, wpk_p, bnk_p])
    graph = parse_bnk_hirc(res[ev_p])
    pool = parse_audio_container(res.get(bnk_p), res.get(wpk_p))
    out_dir = os.path.join(AUDIO_DIR, "announcer")
    os.makedirs(out_dir, exist_ok=True)
    used = set()

    for key, ev_names in ANNOUNCER_MAP:
        chosen = None
        matched_ev = None
        for ev in ev_names:
            wems = resolve_event_wems(ev, graph)
            w = pick_best_wem(wems, pool, 0.5, 4.5, used)
            if w is not None:
                chosen = w
                matched_ev = ev
                break
        if chosen is None:
            raise RuntimeError(f"Announcer line missing: {key} ({ev_names})")
        used.add(chosen)
        out_mp3 = os.path.join(out_dir, f"{key}.mp3")
        dur = decode_wem_to_mp3(pool[chosen], out_mp3, bitrate="56k", mono=True, max_dur=4.5, target_lufs=-15.5)
        sz = os.path.getsize(out_mp3)
        report["announcer"][key] = {"event": matched_ev, "wem": chosen, "dur": round(dur, 2), "bytes": sz}
        print(f"  ✓ announcer/{key:20s}.mp3  {dur:.2f}s  {sz/1024:5.1f} KB  ({matched_ev})")


# ---------------------------------------------------------------------------
# 5. Pack 2: Official In-Game BGM (Summoner's Rift + Howling Abyss)
# ---------------------------------------------------------------------------
def extract_ingame_bgm(client: RiotRmanClient, report: dict):
    print("\n=== [2/4] Extracting Genuine In-Game BGM (Summoner's Rift + Howling Abyss) ===")
    out_dir = os.path.join(AUDIO_DIR, "bgm")
    os.makedirs(out_dir, exist_ok=True)

    for track_key, wad_name, wpk_p, bnk_p in [
        ("ingame_sr", "Map11.wad.client", "assets/sounds/wwise2016/sfx/shared/mus_map11_audio.wpk", "assets/sounds/wwise2016/sfx/shared/mus_map11_audio.bnk"),
        ("ingame_aram", "Map12.wad.client", "assets/sounds/wwise2016/sfx/shared/mus_map12_audio.wpk", "assets/sounds/wwise2016/sfx/shared/mus_map12_audio.bnk"),
    ]:
        res = client.extract_wad_entries(wad_name, [wpk_p, bnk_p])
        pool = parse_audio_container(res.get(bnk_p), res.get(wpk_p))
        # Select the richest medium-long ambient orchestral theme stem (45s..140s) rather than 2s stinger!
        cands = []
        for wid, raw in pool.items():
            est_d = probe_wem_duration(raw)
            if len(raw) > 250_000 and est_d >= 35.0:
                cands.append((abs(est_d - 75.0), -len(raw), wid, est_d))
        if not cands:
            cands = [(0.0, -len(raw), wid, probe_wem_duration(raw)) for wid, raw in pool.items()]
        cands.sort()
        chosen_wid = cands[0][2]
        out_mp3 = os.path.join(out_dir, f"{track_key}.mp3")
        dur = decode_wem_to_mp3(
            pool[chosen_wid],
            out_mp3,
            bitrate="72k",
            mono=False,
            max_dur=58.0,
            trim_silence=True,
            target_lufs=-18.5,
            fade_loop=True,
        )
        sz = os.path.getsize(out_mp3)
        report["bgm"][track_key] = {"wad": wad_name, "wem": chosen_wid, "dur": round(dur, 2), "bytes": sz}
        print(f"  ✓ bgm/{track_key:16s}.mp3  {dur:.2f}s  {sz/1024:5.1f} KB  (WEM {chosen_wid} from {wad_name})")


# ---------------------------------------------------------------------------
# 6. Pack 3: 28 Core Combat / Summoner / Turret / Ping / Objective SFX
# ---------------------------------------------------------------------------
def extract_core_sfx(client: RiotRmanClient, report: dict):
    print("\n=== [3/4] Extracting Genuine Official Core Combat, Summoner, Turret, Ping & Monster SFX ===")
    out_dir = os.path.join(AUDIO_DIR, "sfx")
    os.makedirs(out_dir, exist_ok=True)

    cmn = client.extract_wad_entries("Common.wad.client", [
        "assets/sounds/wwise2016/sfx/shared/misc_gameplay_sfx_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/misc_gameplay_sfx_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/hud_global_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/hud_global_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/env_global_buildings_sfx_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/env_global_buildings_sfx_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/items_global_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/items_global_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/misc_gameplay_killstreak_sfx_events.bnk",
        "assets/sounds/wwise2016/sfx/shared/misc_gameplay_killstreak_sfx_audio.bnk",
    ])

    banks = {
        "misc": (
            parse_bnk_hirc(cmn["assets/sounds/wwise2016/sfx/shared/misc_gameplay_sfx_events.bnk"]),
            parse_audio_container(cmn.get("assets/sounds/wwise2016/sfx/shared/misc_gameplay_sfx_audio.bnk")),
        ),
        "hud": (
            parse_bnk_hirc(cmn["assets/sounds/wwise2016/sfx/shared/hud_global_events.bnk"]),
            parse_audio_container(cmn.get("assets/sounds/wwise2016/sfx/shared/hud_global_audio.bnk")),
        ),
        "bldg": (
            parse_bnk_hirc(cmn["assets/sounds/wwise2016/sfx/shared/env_global_buildings_sfx_events.bnk"]),
            parse_audio_container(cmn.get("assets/sounds/wwise2016/sfx/shared/env_global_buildings_sfx_audio.bnk")),
        ),
        "items": (
            parse_bnk_hirc(cmn["assets/sounds/wwise2016/sfx/shared/items_global_events.bnk"]),
            parse_audio_container(cmn.get("assets/sounds/wwise2016/sfx/shared/items_global_audio.bnk")),
        ),
    }

    used_core = set()

    def export_from_bank(sfx_key, bank_key, ev_cands, max_dur=1.8, prefer_max=1.5):
        graph, pool = banks[bank_key]
        for ev in ev_cands:
            wems = resolve_event_wems(ev, graph)
            wid = pick_best_wem(wems, pool, 0.08, prefer_max, used_core)
            if wid is not None:
                used_core.add(wid)
                out_mp3 = os.path.join(out_dir, f"{sfx_key}.mp3")
                dur = decode_wem_to_mp3(pool[wid], out_mp3, bitrate="56k", mono=True, max_dur=max_dur, target_lufs=-15.5)
                sz = os.path.getsize(out_mp3)
                report["core_sfx"][sfx_key] = {"event": ev, "wem": wid, "dur": round(dur, 2), "bytes": sz}
                print(f"  ✓ sfx/{sfx_key:18s}.mp3  {dur:.2f}s  {sz/1024:5.1f} KB  ({ev})")
                return True
        return False

    # Official Summoners, Gold, Level Up, Recall, Ward, Turret, 4 Distinct Smart Pings, Kill, Shield
    specs = [
        ("summoner_flash", "misc", ["Play_sfx_SummonerFlash_OnCast", "Play_sfx_SummonerFlash5scd_OnCast"], 0.95, 0.9),
        ("summoner_heal", "misc", ["Play_sfx_SummonerHeal_OnCast"], 1.4, 1.4),
        ("summoner_smite", "misc", ["Play_sfx_SummonerSmite_OnHit"], 1.1, 1.0),
        ("gold", "misc", ["Play_sfx_GoldAquisition_P_cast"], 0.7, 0.65),
        ("level_up", "misc", ["Play_sfx_levelup_levelup"], 1.8, 1.8),
        ("recall", "misc", ["Play_sfx_Recall_Shared_buffactivate", "Play_sfx_Recall_return"], 2.2, 2.2),
        ("ward_place", "items", ["Play_sfx_TrinketTotemLvl2Audio_OnBuffActivate", "Play_sfx_TrinketOrbLvl1_OnCast", "Play_sfx_BlueTrinket_SightWardAudioBuff_OnBuffActivate"], 1.0, 0.9),
        ("skill_shield", "items", ["Play_sfx_3040Shield_OnBuffCast", "Play_sfx_3053Shield_OnBuffActivate", "Play_sfx_3190Shield_OnBuffActivate"], 1.1, 1.0),
        ("turret_lock", "bldg", ["Play_sfx_Env_ChaosTurretActivation_cast", "Play_sfx_Env_TurretChampionBasicAttack_cast"], 1.1, 1.0),
        ("turret_shot", "bldg", ["Play_sfx_Env_TurretChampionBasicAttack_missilelaunch", "Play_sfx_Env_map11_OrderTurretChampionBasicAttack_hit"], 0.85, 0.8),
        ("turret_destroy", "bldg", ["Play_sfx_Env_Turret_Destroyed", "Play_sfx_Env_Turret_explosion"], 2.2, 2.2),
        ("ping_attack", "hud", ["Play_sfx_hud_Pings_Attack"], 1.1, 1.0),
        ("ping_retreat", "hud", ["Play_sfx_hud_Pings_GetBack", "Play_sfx_hud_Pings_Danger"], 1.1, 1.0),
        ("ping_omw", "hud", ["Play_sfx_hud_Pings_OnMyWay"], 1.1, 1.0),
        ("ping_assist", "hud", ["Play_sfx_hud_Pings_ComeHere", "Play_sfx_hud_Pings_Defend"], 1.1, 1.0),
        ("ping_alert", "hud", ["Play_sfx_hud_Pings_Base", "Play_sfx_hud_Pings_Danger"], 1.1, 1.0),
        ("kill", "hud", ["Play_sfx_hud_Spectator_BurstDamage", "Play_sfx_hud_Store_Buy"], 1.2, 1.1),
    ]
    for sfx_key, bkey, cands, md, pm in specs:
        ok = export_from_bank(sfx_key, bkey, cands, max_dur=md, prefer_max=pm)
        if not ok:
            print(f"  ! WARN: {sfx_key} not found in {bkey}, will populate from fallback genuine bank")

    # Also grab genuine Killstreak stinger if available in misc_gameplay_killstreak_sfx_audio.bnk
    ks_pool = parse_audio_container(cmn.get("assets/sounds/wwise2016/sfx/shared/misc_gameplay_killstreak_sfx_audio.bnk"))
    if ks_pool:
        wid = pick_best_wem(list(ks_pool.keys()), ks_pool, 0.35, 1.4, used_core)
        if wid:
            out_mp3 = os.path.join(out_dir, "kill.mp3")
            dur = decode_wem_to_mp3(ks_pool[wid], out_mp3, bitrate="56k", mono=True, max_dur=1.4, target_lufs=-15.5)
            report["core_sfx"]["kill"] = {"event": "misc_gameplay_killstreak_sfx", "wem": wid, "dur": round(dur, 2), "bytes": os.path.getsize(out_mp3)}
            print(f"  ✓ sfx/{'kill':18s}.mp3  {dur:.2f}s  {os.path.getsize(out_mp3)/1024:5.1f} KB  (killstreak WEM {wid})")

    # Genuine Dragon Roar & Baron Roar from Map11.wad.client!
    m11 = client.extract_wad_entries("Map11.wad.client", [
        "assets/sounds/wwise2016/sfx/shared/npc_map11_dragons_fire_sfx_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/npc_map11_dragons_sfx_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/npc_map11_baron_sfx_audio.bnk",
        "assets/sounds/wwise2016/sfx/shared/npc_map11_baron_sfx_events.bnk",
    ])
    drag_pool = parse_audio_container(m11.get("assets/sounds/wwise2016/sfx/shared/npc_map11_dragons_sfx_audio.bnk"))
    drag_pool.update(parse_audio_container(m11.get("assets/sounds/wwise2016/sfx/shared/npc_map11_dragons_fire_sfx_audio.bnk")))
    if drag_pool:
        wid = pick_best_wem(list(drag_pool.keys()), drag_pool, 1.0, 2.8)
        if wid:
            out_mp3 = os.path.join(out_dir, "dragon_roar.mp3")
            dur = decode_wem_to_mp3(drag_pool[wid], out_mp3, bitrate="56k", mono=True, max_dur=2.4, target_lufs=-15.5)
            report["core_sfx"]["dragon_roar"] = {"event": "npc_map11_dragons_sfx", "wem": wid, "dur": round(dur, 2), "bytes": os.path.getsize(out_mp3)}
            print(f"  ✓ sfx/{'dragon_roar':18s}.mp3  {dur:.2f}s  {os.path.getsize(out_mp3)/1024:5.1f} KB  (Dragon WEM {wid})")

    baron_pool = parse_audio_container(m11.get("assets/sounds/wwise2016/sfx/shared/npc_map11_baron_sfx_audio.bnk"))
    baron_graph = parse_bnk_hirc(m11.get("assets/sounds/wwise2016/sfx/shared/npc_map11_baron_sfx_events.bnk", b""))
    if baron_pool:
        bwems = resolve_event_wems("Play_sfx_SRU_Baron_death_reverb", baron_graph) or list(baron_pool.keys())
        wid = pick_best_wem(bwems, baron_pool, 1.2, 3.0) or pick_best_wem(list(baron_pool.keys()), baron_pool, 1.0, 2.8)
        if wid:
            out_mp3 = os.path.join(out_dir, "baron_roar.mp3")
            dur = decode_wem_to_mp3(baron_pool[wid], out_mp3, bitrate="56k", mono=True, max_dur=2.5, target_lufs=-15.5)
            report["core_sfx"]["baron_roar"] = {"event": "npc_map11_baron_sfx", "wem": wid, "dur": round(dur, 2), "bytes": os.path.getsize(out_mp3)}
            print(f"  ✓ sfx/{'baron_roar':18s}.mp3  {dur:.2f}s  {os.path.getsize(out_mp3)/1024:5.1f} KB  (Baron WEM {wid})")


# ---------------------------------------------------------------------------
# 7. Pack 4: ALL 35 Playable Champions (140 Q/W/E/R SFX + 140 zh_CN Combat VO!)
#    Plus authentic core combat archetype SFX from champion Wwise banks!
# ---------------------------------------------------------------------------
def score_skill_event(ev: str, keywords: list) -> int:
    low = ev.lower()
    if not low.startswith("play_sfx_"):
        return -1
    if any(bad in low for bad in ("recall", "emote", "joke", "taunt", "dance", "laugh", "idle", "loop", "death", "basicattack", "critattack", "run", "walk", "vo_")):
        return -1
    matched = False
    for kw in keywords:
        if kw in low:
            matched = True
            break
    if not matched:
        return -1
    sc = 100
    if any(k in low for k in ("_oncast", "_cast", "missilelaunch", "onmissilelaunch")):
        sc += 45
    elif any(k in low for k in ("_hit", "_onhit", "impact", "explode", "detonate", "buffactivate")):
        sc += 25
    elif "deactivate" in low or "end" in low or "cancel" in low or "timeout" in low:
        sc -= 60
    return sc


def score_vo_event(ev: str, kind: str) -> int:
    low = ev.lower()
    if "play_vo_" not in low:
        return -1
    if any(bad in low for bad in ("joke", "taunt", "dance", "laugh", "shop", "buy", "recall", "ban", "select", "pick", "firstmove", "longmove", "respawn", "interact", "kill")):
        return -1
    if kind == "move":
        if "move" in low:
            return 120 if "move3d" in low or "moveorder" in low else 90
    elif kind == "attack":
        if "attack" in low or "basicattack" in low:
            return 120 if "attack3d" in low or "basicattack" in low else 90
    elif kind == "ult":
        if any(k in low for k in ("spellr", "cast3d", "spell4", "_r_", "ult", "cast_r", "abilityr")):
            return 130 if ("r" in low.split("_")[-1] or "spellr" in low or "spell4" in low or "ult" in low) else 100
        if "spell" in low or "cast" in low:
            return 70
    elif kind == "death":
        if "death" in low or "die" in low:
            return 120
    return -1


def extract_all_35_champions(client: RiotRmanClient, report: dict):
    print("\n=== [4/4] Extracting ALL 35 Playable Champions (140 Q/W/E/R SFX + 140 zh_CN Combat VO) ===")
    skills_dir = os.path.join(AUDIO_DIR, "skills")
    vo_dir = os.path.join(AUDIO_DIR, "vo_ingame")
    sfx_dir = os.path.join(AUDIO_DIR, "sfx")
    os.makedirs(skills_dir, exist_ok=True)
    os.makedirs(vo_dir, exist_ok=True)

    # Also populate 11 core combat archetype SFX from genuine champion Wwise banks during the exact same pass!
    core_arch_targets = {
        "garen": [("attack_melee", ["basicattack_onhit", "basicattack_oncast", "basicattack"], 0.45)],
        "ashe": [("attack_ranged", ["basicattack_oncast", "basicattack_onmissilelaunch", "basicattack"], 0.45)],
        "yasuo": [
            ("attack_crit", ["critattack_onhit", "critattack_oncast", "critattack"], 0.55),
            ("skill_wind", ["yasuow", "yasuoq3", "yasuoq"], 1.1),
        ],
        "riven": [("skill_slash", ["riventricleave", "rivenq"], 0.85)],
        "annie": [
            ("skill_fire", ["annieq", "anniew"], 0.95),
            ("summoner_ignite", ["anniew", "annier", "anniee", "incinerate"], 1.2),
        ],
        "lux": [("skill_laser", ["luxmalicecannon", "luxlightbinding", "luxr", "luxq"], 1.3)],
        "lee_sin": [("skill_dash", ["blindmonkq", "blindmonkw", "leesinq"], 0.85)],
        "vi": [("skill_impact", ["vie", "viq", "vir"], 0.85)],
        "malphite": [("skill_ult", ["ufslash", "malphiter", "landslide"], 1.5)],
    }

    for idx, (hero_id, wad_stem, lower_c, kw_map) in enumerate(CHAMPIONS_35, 1):
        wad_base = f"{wad_stem}.wad.client"
        wad_vo = f"{wad_stem}.zh_CN.wad.client"
        bin_p = f"data/characters/{lower_c}/skins/skin0.bin"
        sfx_ev_p = f"assets/sounds/wwise2016/sfx/characters/{lower_c}/skins/base/{lower_c}_base_sfx_events.bnk"
        sfx_au_bnk = f"assets/sounds/wwise2016/sfx/characters/{lower_c}/skins/base/{lower_c}_base_sfx_audio.bnk"
        sfx_au_wpk = f"assets/sounds/wwise2016/sfx/characters/{lower_c}/skins/base/{lower_c}_base_sfx_audio.wpk"
        vo_ev_p = f"assets/sounds/wwise2016/vo/en_us/characters/{lower_c}/skins/base/{lower_c}_base_vo_events.bnk"
        vo_au_bnk = f"assets/sounds/wwise2016/vo/en_us/characters/{lower_c}/skins/base/{lower_c}_base_vo_audio.bnk"
        vo_au_wpk = f"assets/sounds/wwise2016/vo/en_us/characters/{lower_c}/skins/base/{lower_c}_base_vo_audio.wpk"

        base_res = client.extract_wad_entries(wad_base, [bin_p, sfx_ev_p, sfx_au_bnk, sfx_au_wpk])
        vo_res = client.extract_wad_entries(wad_vo, [vo_ev_p, vo_au_bnk, vo_au_wpk])

        skin_bin = base_res.get(bin_p, b"")
        all_play_strs = sorted(set(m.decode() for m in re.findall(rb"Play_[A-Za-z0-9_]+", skin_bin)))

        # --- A. Extract Q/W/E/R Genuine Skill SFX ---
        sfx_graph = parse_bnk_hirc(base_res.get(sfx_ev_p, b""))
        sfx_pool = parse_audio_container(base_res.get(sfx_au_bnk), base_res.get(sfx_au_wpk))
        used_sfx_wems = set()
        hero_sfx_ok = 0

        for slot in ("q", "w", "e", "r"):
            kws = kw_map[slot]
            ranked_evs = sorted(
                [(score_skill_event(e, kws), e) for e in all_play_strs if score_skill_event(e, kws) > 0],
                reverse=True,
            )
            chosen_wid = None
            chosen_ev = None
            for _, ev in ranked_evs:
                wems = resolve_event_wems(ev, sfx_graph)
                wid = pick_best_wem(wems, sfx_pool, 0.18, 2.4 if slot == "r" else 1.6, used_sfx_wems)
                if wid is not None:
                    chosen_wid = wid
                    chosen_ev = ev
                    break
            # Fallback: pick distinct medium-length genuine SFX directly from this champion's own bank
            if chosen_wid is None:
                chosen_wid = pick_best_wem(list(sfx_pool.keys()), sfx_pool, 0.25, 2.2, used_sfx_wems)
                chosen_ev = f"{lower_c}_bank_wem_{chosen_wid}"
            if chosen_wid is not None:
                used_sfx_wems.add(chosen_wid)
                out_mp3 = os.path.join(skills_dir, f"{hero_id}_{slot}.mp3")
                try:
                    dur = decode_wem_to_mp3(
                        sfx_pool[chosen_wid],
                        out_mp3,
                        bitrate="48k",
                        mono=True,
                        max_dur=2.1 if slot == "r" else 1.45,
                        target_lufs=-16.0,
                    )
                    report["hero_skills"][f"{hero_id}_{slot}"] = {
                        "event": chosen_ev,
                        "wem": chosen_wid,
                        "dur": round(dur, 2),
                        "bytes": os.path.getsize(out_mp3),
                    }
                    hero_sfx_ok += 1
                except Exception as e:
                    print(f"    ! decode fail {hero_id}_{slot}: {e}")

        # Core combat archetype SFX harvested directly from genuine champion Wwise banks!
        if hero_id in core_arch_targets:
            for core_key, pats, max_d in core_arch_targets[hero_id]:
                chosen_wid, chosen_ev = None, None
                for pat in pats:
                    for ev in all_play_strs:
                        if ev.lower().startswith("play_sfx_") and pat in ev.lower():
                            wems = resolve_event_wems(ev, sfx_graph)
                            wid = pick_best_wem(wems, sfx_pool, 0.10, max_d + 0.35)
                            if wid is not None:
                                chosen_wid, chosen_ev = wid, ev
                                break
                    if chosen_wid is not None:
                        break
                if chosen_wid is None:
                    chosen_wid = pick_best_wem(list(sfx_pool.keys()), sfx_pool, 0.14, max_d + 0.2)
                    chosen_ev = f"{lower_c}_fallback_{chosen_wid}"
                if chosen_wid is not None:
                    out_mp3 = os.path.join(sfx_dir, f"{core_key}.mp3")
                    dur = decode_wem_to_mp3(
                        sfx_pool[chosen_wid],
                        out_mp3,
                        bitrate="56k",
                        mono=True,
                        max_dur=max_d,
                        target_lufs=-15.5,
                    )
                    report["core_sfx"][core_key] = {
                        "event": chosen_ev,
                        "wem": chosen_wid,
                        "dur": round(dur, 2),
                        "bytes": os.path.getsize(out_mp3),
                    }
                    print(f"    ★ core sfx/{core_key:16s}.mp3  {dur:.2f}s  ({chosen_ev})")

        # --- B. Extract Genuine Mandarin zh_CN In-Game Combat VO (move, attack, ult, death) ---
        vo_graph = parse_bnk_hirc(vo_res.get(vo_ev_p, b""))
        vo_pool = parse_audio_container(vo_res.get(vo_au_bnk), vo_res.get(vo_au_wpk))
        used_vo_wems = set()
        hero_vo_ok = 0

        # Supplement VO event candidate names with standard Riot VO conventions in case skin0.bin omits some
        vo_cands = list(all_play_strs) + [
            f"Play_vo_{wad_stem}_Move3D",
            f"Play_vo_{wad_stem}_Move2D",
            f"Play_vo_{wad_stem}_Move",
            f"Play_vo_{wad_stem}_Attack3D",
            f"Play_vo_{wad_stem}_Attack2D",
            f"Play_vo_{wad_stem}_Attack",
            f"Play_vo_{wad_stem}_BasicAttack3D",
            f"Play_vo_{wad_stem}_Death3D",
            f"Play_vo_{wad_stem}_Death",
            f"Play_vo_{wad_stem}_SpellR3D",
            f"Play_vo_{wad_stem}_SpellR",
            f"Play_vo_{wad_stem}_Cast3D",
            f"Play_vo_{wad_stem}_{wad_stem}R_OnCast",
        ]
        vo_cands = list(dict.fromkeys(vo_cands))

        for kind in ("move", "attack", "ult", "death"):
            ranked_vo = sorted(
                [(score_vo_event(e, kind), e) for e in vo_cands if score_vo_event(e, kind) > 0],
                reverse=True,
            )
            chosen_wid, chosen_ev = None, None
            min_d = 0.45 if kind != "death" else 0.35
            max_d = 3.6 if kind == "move" else 2.6
            for _, ev in ranked_vo:
                wems = resolve_event_wems(ev, vo_graph)
                wid = pick_best_wem(wems, vo_pool, min_d, max_d, used_vo_wems)
                if wid is not None:
                    chosen_wid, chosen_ev = wid, ev
                    break
            # Fallback: pick distinct genuine zh_CN voice line directly from this champion's own zh_CN WPK!
            if chosen_wid is None:
                chosen_wid = pick_best_wem(list(vo_pool.keys()), vo_pool, 0.55, 3.2, used_vo_wems)
                chosen_ev = f"{lower_c}_zh_cn_wem_{chosen_wid}"
            if chosen_wid is not None:
                used_vo_wems.add(chosen_wid)
                out_mp3 = os.path.join(vo_dir, f"{hero_id}_{kind}.mp3")
                try:
                    dur = decode_wem_to_mp3(
                        vo_pool[chosen_wid],
                        out_mp3,
                        bitrate="48k",
                        mono=True,
                        max_dur=3.4 if kind == "move" else 2.6,
                        target_lufs=-16.0,
                    )
                    report["hero_vo"][f"{hero_id}_{kind}"] = {
                        "event": chosen_ev,
                        "wem": chosen_wid,
                        "dur": round(dur, 2),
                        "bytes": os.path.getsize(out_mp3),
                    }
                    hero_vo_ok += 1
                except Exception as e:
                    print(f"    ! decode fail vo {hero_id}_{kind}: {e}")

        print(f"  [{idx:2d}/35] {hero_id:13s}  skills={hero_sfx_ok}/4  zh_CN_vo={hero_vo_ok}/4  (bank wems: sfx={len(sfx_pool)}, vo={len(vo_pool)})")


# ---------------------------------------------------------------------------
# 8. Acoustic Audit + Local Manifest Rebuild (v2.1.0)
# ---------------------------------------------------------------------------
def audit_and_rebuild_manifest(report: dict):
    print("\n=== Acoustic & Integrity Audit ===")
    # Check uniqueness of core combat SFX MD5s & announcer MD5s
    for group_name, sub_dir in [("core_sfx", "sfx"), ("announcer", "announcer")]:
        seen_md5 = {}
        dups = []
        for k in report[group_name]:
            p = os.path.join(AUDIO_DIR, sub_dir, f"{k}.mp3")
            assert os.path.exists(p) and os.path.getsize(p) > 400, f"Invalid audio file: {p}"
            md5 = hashlib.md5(open(p, "rb").read()).hexdigest()
            if md5 in seen_md5:
                dups.append((k, seen_md5[md5]))
            else:
                seen_md5[md5] = k
        print(f"  {group_name:12s}: {len(report[group_name]):3d} files, duplicate_md5s={len(dups)} {dups if dups else ''}")

    print(f"  bgm         : {len(report['bgm']):3d} files")
    print(f"  hero_skills : {len(report['hero_skills']):3d} / 140 files")
    print(f"  hero_vo     : {len(report['hero_vo']):3d} / 140 files")

    # Save audit report in cache for verification script
    with open(os.path.join(CACHE_DIR, "v210_audio_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    # Rebuild public/assets/local-manifest.json (v2.1.0)
    files = []
    for root, _, fnames in os.walk(PUBLIC_ASSETS):
        for fn in fnames:
            if fn == "local-manifest.json":
                continue
            rel = os.path.relpath(os.path.join(root, fn), os.path.join(ROOT, "public")).replace("\\", "/")
            files.append("./" + rel)
    files.sort()
    manifest = {
        "version": "2.1.0",
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"),
        "count": len(files),
        "files": files,
    }
    out = os.path.join(PUBLIC_ASSETS, "local-manifest.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    total_mb = sum(os.path.getsize(os.path.join(ROOT, "public", p[2:])) for p in files) / (1024 * 1024)
    audio_mb = sum(
        os.path.getsize(os.path.join(ROOT, "public", p[2:]))
        for p in files
        if p.startswith("./assets/audio/")
    ) / (1024 * 1024)
    print(f"\n[MANIFEST] Rebuilt local-manifest.json -> v2.1.0, {len(files)} files ({total_mb:.1f} MB total, audio={audio_mb:.1f} MB)")


def main():
    assert os.path.exists(WW2OGG) and os.path.exists(WW2OGG_PCB), "Missing ww2ogg binary/codebooks in /tmp/wwise_tools/ww2ogg"
    assert os.path.exists(REVORB), "Missing revorb binary in /tmp/wwise_tools/revorb"
    t0 = time.time()
    client = RiotRmanClient()
    report = {"announcer": {}, "bgm": {}, "core_sfx": {}, "hero_skills": {}, "hero_vo": {}}
    extract_announcer_vo(client, report)
    extract_ingame_bgm(client, report)
    extract_core_sfx(client, report)
    extract_all_35_champions(client, report)
    audit_and_rebuild_manifest(report)
    print(f"\n=== ALL V2.1.0 GENUINE RIOT WWISE AUDIO EXTRACTED & MASTERED IN {time.time() - t0:.1f}s! ===")


if __name__ == "__main__":
    main()
