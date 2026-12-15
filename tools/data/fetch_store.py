"""客户端商城 / 藏品原版素材拉取。
来源：CommunityDragon latest（rcp-fe-lol-store / collections / postgame / static-assets / navigation / game-data）。
只放到本机 .gap_assets（或 --out），不进 git。运行时由本地 dev server 读，CSP 不变，不联网。

按 proposal.md §1.3 剔除变现相关：RP / 充值 / 礼物 / 转服 / 加速道具等，见 EXCLUDE 与 is_excluded()。

用法:
  python3 tools/data/fetch_store.py --out /workspace/aram3d_store/.gap_assets/public/riot/frontend/store
"""
from __future__ import annotations
import argparse, os, re, sys, urllib.request

UA = {'User-Agent': 'aram3d-local-fan-project/0.1'}
CD = 'https://raw.communitydragon.org/latest/plugins/'
STORE = CD + 'rcp-fe-lol-store/global/default/'
STORE_IMG = STORE + 'storefront/addon/public/img/'
COL = CD + 'rcp-fe-lol-collections/global/default/'
SA = CD + 'rcp-fe-lol-static-assets/global/default/images/'
PG = CD + 'rcp-fe-lol-postgame/global/default/'
NAV = CD + 'rcp-fe-lol-navigation/global/default/'
GD = CD + 'rcp-be-lol-game-data/global/default/'

# 文件名或路径命中这些就不拉（变现 / 点券 / 礼物 / 转服 / 加速）
EXCLUDE_RE = re.compile(
    r'(ric-rp|icon-rp|rp-top-up|gift_rp|g-rp|ip_boost|xp_boost|primegaming|xbox|'
    r'ric-riot-logo|content/transfer|gift|/rp|top-up|riot-points)',
    re.I,
)

FILES: dict[str, str] = {
    # 商城外框和卡片
    'store/background.png': STORE + 'background.png',
    'store/bg-product-card.png': STORE_IMG + 'bg-product-card.png',
    'store/bg-modal.jpg': STORE_IMG + 'bg-modal.jpg',
    'store/bg-chroma-card.jpg': STORE_IMG + 'bg-chroma-card.jpg',
    'store/navigation-item-selected.png': STORE_IMG + 'navigation-item-selected.png',
    'store/sub-border-primary-horizontal.png': STORE_IMG + 'sub-border-primary-horizontal.png',
    'store/sub-border-primary-vertical.png': STORE_IMG + 'sub-border-primary-vertical.png',
    'store/sub-border-secondary-horizontal.png': STORE_IMG + 'sub-border-secondary-horizontal.png',
    'store/sub-border-secondary-vertical.png': STORE_IMG + 'sub-border-secondary-vertical.png',
    'store/close.png': STORE_IMG + 'close.png',
    'store/search-icon.png': STORE_IMG + 'search-icon.png',
    'store/sheen.png': STORE_IMG + 'sheen.png',
    'store/magic-bg.png': STORE_IMG + 'magic-bg.png',
    'store/hextechmagicbg.png': STORE_IMG + 'hextechmagicbg.png',
    'store/spinner.png': STORE_IMG + 'spinner.png',
    # 藏品
    'collection/background.jpg': COL + 'background.jpg',
    'collection/no_champ.png': COL + 'no_champ.png',
    'collection/role-filter-enabled.png': COL + 'role-filter-enabled.png',
    'collection/role-filter-disabled.png': COL + 'role-filter-disabled.png',
    'collection/icon-blue-essence.png': COL + 'images/currencies/icon-blue-essence.png',
    'collection/poro-question.png': COL + 'images/grid/poro-question.png',
    'collection/icon-lock.png': COL + 'images/purchase/icon-lock.png',
    'collection/icon-lock-hover.png': COL + 'images/purchase/icon-lock-hover.png',
    'skins/card-background.png': COL + 'images/skins-viewer/card-background.png',
    'skins/icon-legacy.png': COL + 'images/skins-viewer/icon-legacy.png',
    'skins/icon-chroma.png': COL + 'images/skins-viewer/icon-chroma.png',
    'skins/icon-lock-large.png': COL + 'images/skins-viewer/purchase/icon-lock-large.png',
    'skins/icon-blue-essence.png': COL + 'images/skins-viewer/currencies/icon-blue-essence.png',
    # 货币图标（不要 RP）
    'currency/icon-be-150.png': SA + 'icon-be-150.png',
    'currency/be-icon.png': SA + 'be-icon.png',
    'currency/npe-rewards-blue-essence.png': SA + 'npe-rewards-blue-essence.png',
    'currency/npe-rewards-orange-essence.png': SA + 'npe-rewards-orange-essence.png',
    'currency/orange-essence-icon.png': GD + 'assets/currencies/images/orange-essence-icon.png',
    # 到账提示
    'toast/toast-blue-essence.png': PG + 'toast-blue-essence.png',
    'toast/sfx-eog-ui-exp-burst.ogg': PG + 'sfx-eog-ui-exp-burst.ogg',
    'toast/add-blue-essence.webm': NAV + 'add-blue-essence.webm',
    # 中文文案
    'i18n/collections-zh_cn.json': CD + 'rcp-fe-lol-collections/global/zh_cn/trans.json',
    'i18n/store-zh_cn.json': CD + 'rcp-fe-lol-store/global/zh_cn/trans.json',
    # 藏品音效（方案点名的几个；其余若目录能列再补）
    'audio/sfx-uikit-grid-click.ogg': COL + 'audio/sfx-uikit-grid-click.ogg',
    'audio/sfx-uikit-grid-hover.ogg': COL + 'audio/sfx-uikit-grid-hover.ogg',
    'audio/sfx-uikit-button-gold-click.ogg': COL + 'audio/sfx-uikit-button-gold-click.ogg',
    'audio/sfx-uikit-button-gold-hover.ogg': COL + 'audio/sfx-uikit-button-gold-hover.ogg',
    'audio/sfx-splash-switch.ogg': COL + 'audio/sfx-splash-switch.ogg',
}

# 可能的 lock / back 变体
for name in (
    'back.png', 'back-hover.png', 'search-box-clear.png', 'search-box-clear-hover.png',
    'dropdown-closed.png', 'dropdown-open.png', 'up-down-arrow.png', 'checkbox-spritesheet.png',
    'skin-variant-mask.svg',
):
    FILES[f'store/{name}'] = STORE_IMG + name

# 皮肤查看器边框
for rarity in ('normal', 'epic', 'legendary', 'ultimate', 'mythic'):
    FILES[f'skins/borders_{rarity}.png'] = COL + f'images/skins-viewer/borders/borders_{rarity}.png'
FILES['skins/skin-carousel-locked.png'] = COL + 'images/skins-viewer/skin-carousel/skin-carousel-locked.png'

# 购买锁图标常见后缀
for sfx in ('', '-hover', '-disabled'):
    FILES[f'collection/icon-lock{sfx}.png'] = COL + f'images/purchase/icon-lock{sfx}.png'


def is_excluded(url: str, rel: str) -> bool:
    return bool(EXCLUDE_RE.search(url) or EXCLUDE_RE.search(rel))


def get(url: str, dst: str) -> bool:
    if os.path.exists(dst) and os.path.getsize(dst) > 0:
        return True
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
            data = r.read()
        if len(data) < 16:
            print('  过短', url, len(data)); return False
        # 粗滤 HTML 错误页
        if data[:15].lstrip().lower().startswith(b'<!doctype') or data[:6].lstrip().lower().startswith(b'<html'):
            print('  不是文件', url); return False
        open(dst, 'wb').write(data); return True
    except Exception as e:
        print('  拿不到', url, e); return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '../../.gap_assets/public/riot/frontend'))
    args = ap.parse_args()
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    miss, skipped, ok = [], [], []
    for rel, url in FILES.items():
        if is_excluded(url, rel):
            skipped.append(rel); continue
        dst = os.path.join(out, rel)
        if get(url, dst):
            ok.append(rel)
        else:
            miss.append(rel)
    # 审查：产物里不得出现被剔除的变现文件名
    leaked = []
    for dp, _, fs in os.walk(out):
        for f in fs:
            p = os.path.join(dp, f)
            if is_excluded(p, f):
                leaked.append(p)
    tot = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(out) for f in fs)
    print(f'完成：成功 {len(ok)}，缺 {len(miss)}，跳过剔除 {len(skipped)}，合计 {tot/1e6:.2f} MB -> {out}')
    if miss:
        print('缺失：', ', '.join(miss))
    if leaked:
        print('审查失败，发现应剔除的文件：', leaked)
        return 2
    print('变现素材审查：通过（产物中无 RP/充值/礼物等）')
    return 0 if ok else 1

if __name__ == '__main__':
    sys.exit(main())
