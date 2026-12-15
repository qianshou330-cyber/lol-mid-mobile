"""M5.5 第 2 批：回城按钮图标（Items/2001 inventoryIcon = assets/items/icons2d/teleporthome.dds）。
从 Global.wad / DATA.wad 取原版 DDS，PIL 解码成 png，不改像素。输出 assets_riot/public/riot/hud/recall/teleporthome.png（不进 git）。
用法: ARAM3D_ALLOW_MAP11=1 CDTB_HASHES_DIR=research/riot_cdn research/.venv/bin/python tools/data/extract_recall_icon.py
"""
import os, sys, io
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
sys.path.insert(0, os.path.join(ROOT, 'tools/fetch'))
os.environ.setdefault('CDTB_HASHES_DIR', os.path.join(ROOT, 'research/riot_cdn'))
os.environ.setdefault('ARAM3D_ALLOW_MAP11', '1')
from fetch_m0_lib import get
from PIL import Image
PUB = os.path.join(ROOT, 'assets_riot/public/riot/hud/recall'); os.makedirs(PUB, exist_ok=True)
for name in ['teleporthome']:
    d = get(f'assets/items/icons2d/{name}.dds', ['Global.wad.client', 'DATA.wad.client'])
    if not d: print('MISSING', name); continue
    im = Image.open(io.BytesIO(d)); im.save(os.path.join(PUB, name + '.png')); print('OK', name, im.size)
