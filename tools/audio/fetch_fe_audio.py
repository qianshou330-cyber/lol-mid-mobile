"""前端（客户端）原版音频：从 CommunityDragon 的 rcp-fe-lol-* / rcp-be-lol-game-data 插件拉 .ogg（客户端本来就是 ogg，不需要解码）。
存到 assets_riot/public/riot/audio/fe/<本地名>.ogg（不进 git）。登录页不用任何登录开场音乐/音效（硬规则）。
用法: python3 tools/audio/fetch_fe_audio.py"""
import os, json, urllib.request
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'assets_riot/public/riot/audio/fe')
L = 'https://raw.communitydragon.org/latest/plugins/'
CS = L + 'rcp-fe-lol-champ-select/global/default/sounds/'
ARAM = L + 'rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets/aram/sound/'
PA = L + 'rcp-fe-lol-parties/global/default/'
UK = L + 'rcp-fe-lol-uikit/global/default/'
NAV = L + 'rcp-fe-lol-navigation/global/default/'
PG = L + 'rcp-fe-lol-postgame/global/default/'
FILES = {
    # 音乐
    'music_home': NAV + 'music-ac-home-main.ogg',                       # 客户端主页音乐（大厅、登录页点「游客」之后）
    'music_queue': ARAM + 'music-inqueue-loop-howlingabyss.ogg',        # 大乱斗排队循环
    'music_select': ARAM + 'music-cs-allrandom-howlingabyss.ogg',       # 大乱斗（全随机）选英雄音乐
    'amb_select': ARAM + 'sfx-ambience-loop-howlingabyss.ogg',          # 嚎哭深渊选英雄环境声
    # 匹配 / 大厅
    'readycheck': ARAM + 'sfx-readycheck-ha-portal.ogg',                # 找到对局（确认弹窗）
    'find_click': PA + 'sfx-lobby-button-find-match-click.ogg',
    'find_hover': PA + 'sfx-lobby-button-find-match-hover.ogg',
    'quit_click': PA + 'sfx-lobby-button-quit-click.ogg',
    'to_lobby': PA + 'sfx-gameselect-trans-to-lobby.ogg',
    'confirm_click': PA + 'sfx-gameselect-button-confirm-click.ogg',
    'confirm_hover': PA + 'sfx-gameselect-button-confirm-hover.ogg',
    # 通用 UI
    'click': UK + 'sfx-uikit-click-generic.ogg',
    'hover': UK + 'sfx-uikit-button-generic-hover.ogg',
    'gold_click': UK + 'sfx-uikit-button-gold-click.ogg',
    'gold_hover': UK + 'sfx-uikit-button-gold-hover.ogg',
    'grid_click': UK + 'sfx-uikit-grid-click.ogg',
    'grid_hover': UK + 'sfx-uikit-grid-hover.ogg',
    'slide': UK + 'sfx-uikit-click-and-slide.ogg',
    # 选英雄
    'reroll_click': CS + 'sfx-cs-button-reroll-click.ogg',
    'reroll_hover': CS + 'sfx-cs-button-reroll-hover.ogg',
    'bench_update': CS + 'sfx-champ-select-bench-update.ogg',
    'swap_click': CS + 'sfx-cs-button-swap-click.ogg',
    'trade_click': CS + 'sfx-cs-button-trade-click.ogg',
    'trade_rcvd': CS + 'sfx-cs-notif-traderequest-rcvd.ogg',
    'trade_ok': CS + 'sfx-cs-notif-traderequest-accepted.ogg',
    'trade_no': CS + 'sfx-cs-notif-traderequest-declined.ogg',
    'lock_click': CS + 'sfx-cs-lockin-button-click.ogg',
    'lock_hover': CS + 'sfx-cs-lockin-button-hover.ogg',
    'tick': CS + 'sfx-cs-timer-tick.ogg',
    'tick_small': CS + 'sfx-cs-timer-tick-small.ogg',
    'cs_intro': CS + 'sfx-cs-draft-pick-intro.ogg',
    'cs_final': CS + 'music-cs-draft-finalization-01.ogg',
    # 结算
    'eog_click': PG + 'sfx-nav-button-play-click.ogg',
    'playagain': PG + 'sfx-parties-notif-playagain.ogg',
}
# 选英雄时的英雄台词（客户端 champion-choose-vo）：只取 zh_cn（国服中文），没有就留空、不退回其他语言
CHOOSE = L + 'rcp-be-lol-game-data/global/zh_cn/v1/champion-choose-vo/%s.ogg'
def champ_keys():
    dd = json.load(open(os.path.join(ROOT, 'research/ddragon/champion_zh.json'), encoding='utf-8'))['data']
    cfg = json.load(open(os.path.join(ROOT, 'config/champions.json'), encoding='utf-8'))['champions']
    return {c['id']: dd[c['id']]['key'] for c in cfg if c.get('playable') and c['id'] in dd}
if __name__ == '__main__':
    for cid, key in champ_keys().items(): FILES['choose_' + cid.lower()] = CHOOSE % key
    os.makedirs(OUT, exist_ok=True); man = {}
    for k, u in FILES.items():
        dst = os.path.join(OUT, k + '.ogg'); man[k] = u.replace(L, 'plugins/')
        if os.path.exists(dst): continue
        try:
            d = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'curl/8'}), timeout=60).read()
            open(dst, 'wb').write(d); print('OK %8d %s' % (len(d), k))
        except Exception as e: print('MISSING', k, u, e); man[k] = None
    json.dump(man, open(os.path.join(OUT, 'index.json'), 'w'), indent=1)
