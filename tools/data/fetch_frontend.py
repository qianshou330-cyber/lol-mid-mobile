"""M3 前后流程素材拉取（按 /workspace/share/aram3d/frontend/素材清单.md 已定的选择）。
全部来自 CommunityDragon（raw.communitydragon.org）原版客户端素材，只放本机 assets_riot/public/riot/frontend/，不进 git。
明确不拉：Riot 拳头标、登录/signin 音效、任何声音、2019 splash 视频、Jade 风格切图、Map11 模式图。
用法: python3 tools/data/fetch_frontend.py"""
import os, json, urllib.request
ROOT = os.path.join(os.path.dirname(__file__), '../..')
OUT = os.path.join(ROOT, 'assets_riot/public/riot/frontend')
CD = 'https://raw.communitydragon.org/'
L = CD + 'latest/plugins/'
GD = L + 'rcp-be-lol-game-data/global/default/'
ARAM = GD + 'content/src/leagueclient/gamemodeassets/aram/'
SA = L + 'rcp-fe-lol-static-assets/global/default/'
PA = L + 'rcp-fe-lol-parties/global/default/'
CS = L + 'rcp-fe-lol-champ-select/global/default/images/'
PG = L + 'rcp-fe-lol-postgame/global/default/'
UA = {'User-Agent': 'aram3d-local-fan-project/0.1'}
FILES = {
  # 登录：嚎哭深渊流程背景 + 12.12 静态字标（不用 Riot 拳头标）
  'login/gameflow-background.jpg': ARAM + 'img/gameflow-background.jpg',
  'login/lol-logo.png': CD + '12.12/plugins/rcp-fe-lol-login/global/default/lol-logo.png',
  # 大厅
  'lobby/parties-background.jpg': ARAM + 'img/parties-background.jpg',
  'lobby/gameflow-background-dark.jpg': ARAM + 'img/gameflow-background-dark.jpg',
  'lobby/game-select-icon-default.png': ARAM + 'img/game-select-icon-default.png',
  'lobby/game-select-icon-hover.png': ARAM + 'img/game-select-icon-hover.png',
  'lobby/play-button-default.png': SA + 'images/play-button-default.png',
  'lobby/play-button-hover.png': SA + 'images/play-button-hover.png',
  'lobby/play-button-frame-default.png': SA + 'images/play-button-frame-default.png',
  'lobby/button-find-match.png': PA + 'button-find-match.png',
  'lobby/button-find-match-over.png': PA + 'button-find-match-over.png',
  'lobby/button-find-match-disabled.png': PA + 'button-find-match-disabled.png',
  'lobby/banner-filled.png': PA + 'banner-filled.png',
  'lobby/banner-empty.png': PA + 'banner-empty.png',
  'lobby/summoner-icon-ring.png': PA + 'summoner-icon-ring.png',
  'lobby/player-icon-frame.png': PA + 'player-icon-frame.png',
  'lobby/static_game_panel_bg.png': PA + 'static_game_panel_bg.png',
  'lobby/vignette_background.png': SA + 'images/vignette_background.png',
  'lobby/profile-icon-29.jpg': GD + 'v1/profile-icons/29.jpg',
  # 匹配（视频只用排队 webm）+ 找到对局
  'queue/queue-delay-bg-loop.webm': PA + 'queue-delay-bg-loop.webm',
  'queue/static_queue_delay_bg.jpg': PA + 'static_queue_delay_bg.jpg',
  'queue/ready-check-main-frame.png': SA + 'images/ready-check-main-frame.png',
  'queue/ready-check-background.png': ARAM + 'img/ready-check-background.png',
  'queue/button-accept-default.png': SA + 'images/button-accept-default.png',
  'queue/button-accept-hover.png': SA + 'images/button-accept-hover.png',
  'queue/spinner.png': SA + 'images/spinner.png',
  # 选英雄（现行 LCU 暗色，不混 Jade）
  'select/blue-background-backlight-bg.png': CS + 'background/blue-background-backlight-bg.png',
  'select/red-background-backlight-bg.png': CS + 'background/red-background-backlight-bg.png',
  'select/center-splash-mask.png': CS + 'background/center-splash-mask.png',
  'select/top-darkening.png': CS + 'top-darkening.png',
  'select/champ-select-flyout-background.png': ARAM + 'img/champ-select-flyout-background.png',
  'select/button-lockin.png': CS + 'action-button/button-lockin.png',
  'select/button-lockin-hover.png': CS + 'action-button/button-lockin-hover.png',
  'select/button-lockin-click.png': CS + 'action-button/button-lockin-click.png',
  'select/button-lockin-disable.png': CS + 'action-button/button-lockin-disable.png',
  'select/player-object-m.png': CS + 'summoner-object/player-object-m.png',
  'select/player-object-m-red.png': CS + 'summoner-object/player-object-m-red.png',
  'select/player-object-ring.png': CS + 'summoner-object/player-object-ring.png',
  # 大乱斗重随 / 替补席 / 交换（原版选英雄插件素材）
  'select/dice.png': CS + 'config/dice.png',
  'select/dice-hover.png': CS + 'config/dice-hover.png',
  'select/dice-click.png': CS + 'config/dice-click.png',
  'select/dice-disable.png': CS + 'config/dice-disable.png',
  'select/button-trade.png': CS + 'summoner/button-trade.png',
  'select/button-trade-hover.png': CS + 'summoner/button-trade-hover.png',
  'select/button-trade-click.png': CS + 'summoner/button-trade-click.png',
  'select/button-trade-disable.png': CS + 'summoner/button-trade-disable.png',
  'select/trade-border-h.png': CS + 'trades/sub-border-secondary-horizontal.png',
  'select/trade-border-v.png': CS + 'trades/sub-border-secondary-vertical.png',
  'select/icon-lock-small-noframe.png': CS + 'config/icon-lock-small-noframe.png',
  # 加载界面（10.16 底图 + 虚线框）
  'loading/loading-bg.png': CD + '10.16/plugins/rcp-fe-lol-loading-screen/global/default/loading-bg.png',
  'loading/inner-dashes.png': CD + '10.16/plugins/rcp-fe-lol-loading-screen/global/default/inner-dashes.png',
  'loading/lol_icon.png': CD + '10.16/plugins/rcp-fe-lol-loading-screen/global/default/lol_icon.png',
  # 结算
  'postgame/background.png': PG + 'background.png',
  'postgame/icon-victory.png': ARAM + 'img/icon-victory.png',
  'postgame/icon-defeat.png': ARAM + 'img/icon-defeat.png',
  'postgame/summoner-icon-frame-small.png': PG + 'summoner-icon-frame-small.png',
  # M5.2 召唤师峡谷（classic_sru 模式素材 + 分路选择 + 自选英雄）
  **{f'rift/{n}': GD + 'content/src/leagueclient/gamemodeassets/classic_sru/img/' + n for n in (
    'game-select-icon-default.png', 'game-select-icon-hover.png', 'game-select-icon-active.png', 'gameflow-background.jpg', 'gameflow-background-dark.jpg',
    'parties-background.jpg', 'ready-check-background.png', 'champ-select-flyout-background.jpg', 'champ-select-planning-intro.jpg', 'icon-victory.png', 'icon-defeat.png')},
  **{f'rift/{n}': PA + n for n in [f'icon-position-{r}{v}.png' for r in ('top', 'jungle', 'middle', 'bottom', 'utility', 'fill') for v in ('', '-hover', '-blue', '-red')]
     + [f'icon-position-banner-{k}-{r}.png' for k in ('primary', 'secondary') for r in ('top', 'jungle', 'middle', 'bottom', 'utility', 'fill', 'unselected')]
     + ['role-selector-tray-background.png', 'role-selector-carrot.png', 'button-role-selector.png', 'button-role-selector-over.png', 'button-role-selector-down.png', 'position-separator.png', 'icon-position-glow.png']},
  **{f'rift/{n.split("/")[-1]}': CS + n for n in (
    'champion-grid/random-champion.png', 'champion-grid/role-filter-enabled.png', 'champion-grid/role-filter-disabled.png',
    'summoner-object/action-pointer-blue.png', 'summoner-object/player-object-spinner-blue.png', 'summoner-object/background-magic-blue.png', 'summoner-object/player-ring-bright-blue.png',
    'config/icon-lock-large.png', 'config/icon-lock-large-hover.png', 'config/overlay-defocus.png', 'config/linework-top.png', 'config/linework-button.png',
    'champion-ring/ring-splash-outer-left.png', 'champion-ring/ring-splash-inner-left.png', 'position-assignment/map-north.png', 'position-assignment/map-south.png', 'position-assignment/pin_me.png')},
}
def get(url, dst):
    if os.path.exists(dst) and os.path.getsize(dst) > 0: return True
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r: data = r.read()
        open(dst, 'wb').write(data); return True
    except Exception as e: print('  拿不到', url, e); return False
miss = []
for rel, url in FILES.items():
    if not get(url, os.path.join(OUT, rel)): miss.append(rel)
# 英雄：方头像、默认+红方加载立绘、默认皮肤居中原画（选英雄背景）
cfg = json.load(open(os.path.join(ROOT, 'config/champions.json')))['champions']
dd = json.load(open(os.path.join(ROOT, 'assets_riot/public/riot/ddragon/16.22.1/data/zh_CN/champion.json')))['data']
asset = lambda p: GD + p.replace('/lol-game-data/assets/', '').lower()
manifest = {}
for c in cfg:
    cid = c['id']; num = int(dd[cid]['key']); red = c.get('red', 1)
    jdst = os.path.join(OUT, f'champ/{cid}/champ.json')
    if not get(GD + f'v1/champions/{num}.json', jdst): miss.append(cid + ' json'); continue
    j = json.load(open(jdst)); skins = {s['id'] % 1000: s for s in j['skins']}
    ent = {'num': num, 'icon': get(GD + f'v1/champion-icons/{num}.png', os.path.join(OUT, f'champ/{cid}/icon.png'))}
    for tag, sn in (('blue', 0), ('red', red)):
        s = skins.get(sn)
        if not s: miss.append(f'{cid} skin{sn}'); continue
        if get(asset(s['loadScreenPath']), os.path.join(OUT, f'champ/{cid}/load_{tag}.jpg')): ent['load_' + tag] = s['name']
        else: miss.append(f'{cid} load {tag}')
    if get(asset(skins[0]['splashPath']), os.path.join(OUT, f'champ/{cid}/splash.jpg')): ent['splash'] = True
    else: miss.append(f'{cid} splash')
    manifest[cid] = ent
json.dump({'files': list(FILES), 'champions': manifest, 'missing': miss}, open(os.path.join(OUT, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
tot = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(OUT) for f in fs)
print(f'完成：{len(FILES)} 个界面文件 + {len(manifest)} 名英雄，缺 {len(miss)}: {miss}，合计 {tot/1e6:.1f} MB -> {OUT}')
