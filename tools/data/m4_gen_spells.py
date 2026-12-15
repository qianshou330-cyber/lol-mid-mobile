# M4：生成 20 名新英雄的 config/spells.json 条目（数值引用 CDragon DataValues 名，特效引用 assets_riot/public/riot/vfx 下的原版贴图，会校验贴图存在）。用法：python3 tools/data/m4_gen_spells.py
import json, os
# gameplay1 B10：ROOT 原先写死 /workspace/aram3d（主仓库），在 worktree 里运行会误写主仓库。
# 现在默认取脚本自己所在的仓库（tools/data/ 往上两级），可用第一个参数覆盖：python3 tools/data/m4_gen_spells.py [ROOT]
# 注意：config/spells.json 里有不少后来手改的项（盖伦/锤石/卡特琳娜等特效、亚索 Q 键序、拉克丝 E recast、persistAfterDeath…）没回写到本脚本，
#       直接运行会把这些手改冲掉；改技能请手改 json，本脚本只作字段说明的镜像。
import sys as _sys
ROOT=os.path.abspath(_sys.argv[1]) if len(_sys.argv)>1 else os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
VFX=ROOT+'/assets_riot/public/riot/vfx'
missing=[]
def T(c, stem, size=160, **kw):
    low=c.lower(); p=f'{low}/{stem}'
    if not os.path.exists(f'{VFX}/{p}.png'):
        # 尝试加英雄前缀
        if os.path.exists(f'{VFX}/{low}/{low}_{stem}.png'): p=f'{low}/{low}_{stem}'
        else: missing.append(p)
    d={'tex':p,'size':size}; 
    for k,v in kw.items():
        if k=='trail': v = T(c, v)['tex']
        d[k]=v
    return d
def DMG(t, **kw): d={'type':t}; d.update(kw); return d
def CC(t, dur, amt=None, **kw):
    d={'type':t}
    if amt is not None: d['amount']=amt
    d['duration']=dur; d.update(kw); return d
S={}
# ---------------- Garen ----------------
c='Garen'
S[c]={
 'Q':{'kind':'buff','ai':'combat','on':{'moveSpeed':{'pct':'MovementSpeedAmount','duration':'MovementSpeedDuration'},'nextAttack':{'adMult':'tADRatio','base':'BaseDamage','cc':CC('silence','SilenceDuration')}},
      'vfx':{'self':T(c,'garen_base_q_cas_bubble',220,life=1.6,intensity=1.2)}},
 'W':{'kind':'buff','ai':'combat','on':{'shield':{'base':'BaseShield','duration':'UpfrontDuration'},'damageReduction':{'pct':'DRPercent','duration':'DRDuration'}},
      'vfx':{'self':T(c,'garen_base_w_glow_hoop',240,life=4.0,color='#ffd890',intensity=1.1)}},
 'E':{'kind':'area','target':'self','radius':325,'repeat':{'count':'NumTicks','interval':0.43},'ai':'enemy','aiRange':300,
      'on':{'damage':DMG('physical',base='BaseDamagePerTick',ad='ADRatioPerTick')},
      'vfx':{'area':T(c,'garen_base_e_sword_trail',680,life=0.45,spin=14,color='#ffe6a0',intensity=1.5),'burst':T(c,'garen_base_e_spin_edge',420,life=0.4,intensity=1.3)}},
 'R':{'kind':'projectile','target':'unit','unitTypes':'champion','speed':6000,'ai':'executeDmg',
      'on':{'damage':DMG('true',base='BaseDamage',targetMissingHp='ExecuteDamage')},
      'vfx':{'hit':T(c,'garen_base_r_sword_plane',520,life=0.9,intensity=1.5),'projectile':T(c,'garen_base_r_lightbar',60,intensity=0.2)}},
}
# ---------------- Yasuo ----------------
c='Yasuo'
S[c]={
 'Q':{'kind':'projectile','target':'direction','range':'StabRange','width':'StabWidth','speed':5000,'pierce':True,'ai':'any','aiRange':450,
      'on':{'damage':DMG('physical',base='BaseDamage',ad='ADRatio')},
      # gameplay1 B10：斩钢闪叠层（命中叠 1 层，GatheringStormDuration 秒，wad）；满 2 层（非 wad 读数：LoL Wiki）放旋风：射程 TornadoRange、击飞 KnockUpDurationTOOLTIPONLY（wad）；旋风宽 180 / 速度 1200 推测，未核实
      'stacked':{'count':2,'duration':'GatheringStormDuration','alt':{'kind':'projectile','target':'direction','range':'TornadoRange','width':180,'speed':1200,'pierce':True,
        'on':{'damage':DMG('physical',base='BaseDamage',ad='ADRatio'),'cc':CC('knockup','KnockUpDurationTOOLTIPONLY')},
        'vfx':{'projectile':T(c,'yasuo_base_q_tonado_wind_cas',420,intensity=1.6),'hit':T(c,'yasuo_base_q_hit_spark_tar',240,life=0.4,frames=[2,2])}}},
      'vfx':{'projectile':T(c,'yasuo_base_q_tonado_wind_cas',260,intensity=1.5),'hit':T(c,'yasuo_base_q_hit_spark_tar',200,life=0.3,frames=[2,2])}},
 'W':{'kind':'wall','length':'Width','duration':'WallLife','ai':'combat',
      'vfx':{'wall':T(c,'yasuo_w_windwall_main',260,life=4.0,intensity=1.0)}},
 'E':{'kind':'dash','target':'unit','range':'castRange','speed':1100,'ai':'enemy',
      'then':{'kind':'area','target':'self','radius':175,'on':{'damage':DMG('magic',base='BaseDamage',ap='APRatio',bonusAd='ADRatio')},'vfx':{'burst':T(c,'yasuo_base_e_dash_ring',300,life=0.35,frames=[2,2])}},
      'vfx':{'trail':T(c,'yasuo_e_dash_smoke',220,frames=[2,2])}},
 'R':{'kind':'dash','target':'unit','unitTypes':'champion','range':'castRange','blink':True,'needsAirborne':True,'ai':'airborne','aiRange':1200,  # gameplay1 B10：只能对击飞中的英雄
     
      'then':{'kind':'area','target':'self','radius':'RRadius','on':{'damage':DMG('physical',base='RBaseDamage',bonusAd=1.5),'cc':CC('knockup','RKnockupDuration')},
              'vfx':{'area':T(c,'yasuo_base_r_land_exp_ring',800,life=0.7,intensity=1.3),'burst':T(c,'yasuo_base_r_wind_blast',650,life=0.5)}},
      'vfx':{'start':T(c,'yasuo_base_e_dash_flash' if False else 'yasuo_base_r_hit_flash_tar_2',260,life=0.3)}},
}
# ---------------- Lux ----------------
c='Lux'
S[c]={
 'basicAttack':{'projectile':T(c,'lux_base_e_mote',80,color='#fff0b0',intensity=1.4)},
 'Q':{'kind':'projectile','target':'direction','range':1240,'width':'lineWidth','speed':1200,'stopAt':'any','ai':'enemy',
      'on':{'damage':DMG('magic',base='BaseDamage',ap='APRatio'),'cc':CC('root','RootDuration')},
      'vfx':{'projectile':T(c,'lux_base_q_gradient_1',140,trail='lux_base_q_trail',color='#fff6c0',intensity=1.4),'hit':T(c,'lux_base_e_flash',260,life=0.6,intensity=1.3)}},
 'W':{'kind':'buff','allies':800,'ai':'allyFight','aiRange':800,'on':{'shield':{'base':'BaseShieldAmount','ap':'APRatio','duration':'ShieldDuration'}},
      'vfx':{'self':T(c,'lux_base_w_prism',220,life=2.5,intensity=1.2)}},
 'E':{'kind':'area','target':'location','range':'castRange','radius':'castRadius','delay':0.6,'ai':'enemy',
      'on':{'damage':DMG('magic',base='BaseDamage',ap=0.8),'cc':CC('slow','SlowLingerDuration','SlowPercent'),'reveal':{'radius':'VisionRadius','duration':2}},
      'vfx':{'area':T(c,'lux_base_e_flame_ring',620,life=1.0,intensity=1.3),'burst':T(c,'lux_base_e_flash',640,life=0.45,intensity=1.4)}},
 'R':{'kind':'projectile','target':'direction','range':3400,'width':'lineWidth','speed':9000,'pierce':True,'ai':'enemy','aiRange':2500,
      'on':{'damage':DMG('magic',base='Damage',ap=1.2)},
      'vfx':{'projectile':T(c,'lux_base_r_lazurbeamglow',320,trail='lux_base_r_lazurbeam01',color='#fff2c0',intensity=1.5),'hit':T(c,'lux_base_r_flash',260,life=0.4)}},
}
# ---------------- Jinx ----------------
c='Jinx'
S[c]={
 'basicAttack':{'projectile':T(c,'jinx_base_w_mis_bullet_rgb',70,color='#ffb0e0')},
 'Q':{'kind':'buff','ai':'swap','swap':True,'cooldown':'cooldown','on':{},  # gameplay1 B10：换枪（机枪叠层 / 火箭射程+溅射，passives.ts jinxQHit，数值读 wad），取代 polish 的攻速 buff 近似
      'vfx':{'self':T(c,'jinx_base_q_glow',220,life=1.2,color='#ff80d0',intensity=1.3)}},
 'W':{'kind':'projectile','target':'direction','range':1450,'width':'lineWidth','speed':3300,'stopAt':'any','ai':'enemy','aiRange':1400,
      'on':{'damage':DMG('physical',base='Damage',ad='ADRatio'),'cc':CC('slow','SlowDuration','SlowPercent'),'reveal':{'radius':300,'duration':2}},
      'vfx':{'projectile':T(c,'jinx_base_w_beam_glow_rgb',160,trail='jinx_base_w_trail02',color='#c080ff',intensity=1.4),'hit':T(c,'jinx_w_hit_rgb',240,life=0.35)}},
 'E':{'kind':'area','target':'location','range':'castRange','radius':200,'trap':{'arm':'GrenadeArmTime','duration':'GrenadeDuration','trigger':140},'ai':'enemy',
      'on':{'damage':DMG('magic',base='Damage',ap=1.0),'cc':CC('root','RootDuration')},
      'vfx':{'trap':T(c,'jinx_base_e_mine_debuff_geo_ringfire',220,life=1.1,intensity=1.2),'burst':T(c,'jinx_base_e_tar_firering',520,life=0.6,intensity=1.4)}},
 'R':{'kind':'projectile','target':'direction','range':6000,'width':'lineWidth','speed':2200,'stopAt':'champion','ai':'executeDmg','aiRange':3000,
      'on':{'damage':DMG('physical',base='MaxDamage',bonusAd=1.5,targetMissingHp='PercentDamage',hpScale=0.01),'splash':{'radius':'AoERadius','damagePct':0.8}},
      'vfx':{'projectile':T(c,'jinx_r_rocket_flare',260,trail='jinx_base_r_mis_addsmoke',intensity=1.3),'hit':T(c,'jinx_base_r_tar_firering',820,life=0.8,intensity=1.5)}},
}
# ---------------- MasterYi ----------------
c='MasterYi'
S[c]={
 'Q':{'kind':'dash','target':'unit','range':'castRange','blink':True,'ai':'any',
      'then':{'kind':'area','target':'self','radius':'castRadius','on':{'damage':DMG('physical',base='BaseDamage',ad='AttackDamageRatio'),'strikes':{'count':'AlphaStrikeBounces','repeatMul':'SubsequentHitMultiplier'}},'vfx':{'burst':T(c,'masteryi_base_q_slash_scroll_tar',520,life=0.4,intensity=1.4)}},
      'vfx':{'start':T(c,'masteryi_base_q_disappear',280,life=0.4),'end':T(c,'masteryi_base_q_cas_bubble',300,life=0.4,color='#c8ff80')}},
 'W':{'kind':'buff','ai':'lowHp','lock':2.0,'repeat':{'count':8,'interval':0.5},'on':{'heal':{'base':'BaseHeal','scale':0.125},'damageReduction':{'pct':'DamageReduction','duration':0.6}},
      'vfx':{'self':T(c,'masteryi_base_w_heal_sparkles',220,life=0.7,color='#a0ffa0')}},
 'E':{'kind':'buff','ai':'melee','on':{'empowerAttacks':{'base':'BaseDamage','ad':0.35,'type':'true','duration':'Duration'}},
      'vfx':{'self':T(c,'masteryi_e_wuju_beam',200,life=5.0,color='#d0ff80',intensity=0.8)}},
 'R':{'kind':'buff','ai':'combat','on':{'attackSpeed':{'pct':'RASBonus','scale':0.01,'duration':'RDuration'},'moveSpeed':{'pct':'RMSBonus','duration':'RDuration'}},
      'vfx':{'self':T(c,'masteryi_base_r_buff_bubble',240,life=7.0,color='#ffe080',intensity=0.7)}},
}
# ---------------- Teemo ----------------
c='Teemo'
S[c]={
 'basicAttack':{'projectile':T(c,'teemo_base_ba_mis_core_add',70,color='#c0ff90')},
 'Q':{'kind':'projectile','target':'unit','speed':'missileSpeed','ai':'enemy',
      'on':{'damage':DMG('magic',base='BaseDamage',ap='APRatio'),'cc':CC('blind','BlindDuration')},
      'vfx':{'projectile':T(c,'teemo_base_ba_mis_core_add',130,color='#d0ff90',intensity=1.4),'hit':T(c,'teemo_base_q_hiteffect',220,life=0.4)}},
 'W':{'kind':'buff','ai':'combat','on':{'moveSpeed':{'pct':'ActiveMoveSpeedBonus','duration':'ActiveMoveSpeedBuffDuration'}},
      'vfx':{'self':T(c,'teemo_base_w_leaf',160,life=1.5,frames=[2,2])}},
 'E':{'kind':'buff','passiveOnly':True,'on':{},  # gameplay1 B10：原版 E 为被动（普攻附毒），在 passives.ts teemoEHit 实现；不可主动施放
     
      'vfx':{'self':T(c,'teemo_base_e_global_poison_bubble',150,life=1.0,color='#90ff60',frames=[2,2])}},
 'R':{'kind':'area','target':'location','range':'castRange','radius':'ExplosionRadius','trap':{'arm':'ArmTime','duration':'MushroomDuration','durationScale':60,'trigger':'TriggerRadius'},'cooldown':'cooldown','ai':'enemy',  # gameplay1 B10：充能（b10_ammo.json），蘑菇持续读 wad（分钟×60，推测）
      'on':{'damage':DMG('magic',base='BaseDamage',ap='APRatioPerTick'),'cc':CC('slow','DebuffDuration','SlowAmount')},
      'vfx':{'trap':T(c,'teemo_r_yordleplant_01',150,life=1.2,intensity=1.0,frames=[4,1]),'burst':T(c,'teemo_base_r_poison_cloud_shapes',760,life=1.2,color='#90ff60',intensity=1.2,frames=[4,2])}},
}
# ---------------- XinZhao ----------------
c='XinZhao'; X='xinzhaorework_'
S[c]={
 'Q':{'kind':'buff','ai':'melee','on':{'nextAttack':{'adMult':1,'base':'BaseDamage','cc':CC('knockup','KnockUpDuration')}},
      'vfx':{'self':T(c,X+'q_weaponglow',200,life=3.0,intensity=1.2)}},
 'W':{'kind':'projectile','target':'direction','range':900,'width':100,'speed':5000,'pierce':True,'also':{'kind':'cone','angle':180,'coneRange':450,'on':{'damage':DMG('physical',base='SlashBaseDamage',ad=0.3)}},  # gameplay1 B10 扫击段：伤害 SlashBaseDamage（wad），0.3 AD 取 Wiki（非 wad），180°/450 推测，未核实
      'ai':'enemy','aiRange':850,
      'on':{'damage':DMG('physical',base='ThrustBaseDamage',ad=0.8),'cc':CC('slow','BaseSlowDuration',0.5)},
      'vfx':{'projectile':T(c,X+'base_w_spearsmear',220,intensity=1.3),'hit':T(c,X+'base_w_marker_cross',200,life=0.4)}},
 'E':{'kind':'dash','target':'unit','range':'castRange','speed':2500,'ai':'enemy','self':{'attackSpeed':{'pct':'ASMod','duration':'ASDuration'}},
      'then':{'kind':'area','target':'self','radius':'AoERadius','on':{'damage':DMG('magic',base='BaseDamage',ap='APRatio'),'cc':CC('slow','SlowDuration','SlowAmount')},'vfx':{'burst':T(c,X+'rework_base_q_yellowrings',520,life=0.45,intensity=1.3)}},
      'vfx':{'trail':T(c,X+'base_w_mis_brightlead',200)}},
 'R':{'kind':'area','target':'self','radius':'MissileDefenseRadius','ai':'enemy','aiRange':400,
      'on':{'damage':DMG('physical',base='BaseDamage',bonusAd=1.0,targetCurHp='PercentCurrentHealthDamage'),'knockback':{'distance':250}},
      'vfx':{'burst':T(c,X+'base_r_blast_ring',900,life=0.6,intensity=1.4)}},
}
# ---------------- Ahri ----------------
c='Ahri'
S[c]={
 'basicAttack':{'projectile':T(c,'ahri_base_ba_orbbackground',80,trail='ahri_base_ba_trail2',color='#ffb0e8')},
 'Q':{'kind':'projectile','target':'direction','range':880,'width':'lineWidth','speed':1550,'pierce':True,'returns':{'type':'true'},'ai':'any',  # gameplay1 B10：回程真伤（非 wad 读数：LoL Wiki）
     
      'on':{'damage':DMG('magic',base='BaseDamage',ap=0.45)},
      'vfx':{'projectile':T(c,'ahri_base_q_orbbackground',170,trail='ahri_base_q_trail_01',color='#b0c8ff',intensity=1.3)}},
 'W':{'kind':'projectile','target':'nearestEnemy','range':'AcquisitionRange','speed':1800,'repeat':{'count':2,'interval':0.25},'ai':'enemy','aiRange':550,
      'self':{'moveSpeed':{'pct':'MovementSpeed','duration':'MovementSpeedDuration'}},
      'on':{'damage':DMG('magic',base='BaseDamage',ap='APRatio')},
      'vfx':{'projectile':T(c,'ahri_base_w_fire2x2',110,frames=[2,2],color='#a0c0ff',intensity=1.3)}},
 'E':{'kind':'projectile','target':'direction','range':1000,'width':'lineWidth','speed':1550,'stopAt':'any','ai':'enemy',
      'on':{'damage':DMG('magic',base='BaseDamage',ap='APRatio'),'cc':CC('stun','CharmDuration'),'pull':{'distance':0.15}},
      'vfx':{'projectile':T(c,'ahri_e_heart',130,color='#ff90c0',intensity=1.3),'hit':T(c,'ahri_base_e_heart_01',240,life=1.0)}},
 'R':{'kind':'dash','target':'location','range':'RDashDistance','speed':'RBaseDashSpeed','multiCast':{'count':'RMaxCasts','window':'RRecastWindow','gap':'RDashCooldown'},'ai':'enemy','aiRange':900,  # gameplay1 B10：三段（wad）
     
      'then':{'kind':'projectile','target':'nearestEnemy','range':'RAcquisitionRange','speed':1800,'on':{'damage':DMG('magic',base='RBaseDamage',ap='RAPCoefficient')},
              'vfx':{'projectile':T(c,'ahri_base_r_aura_glow',120,trail='ahri_base_r_trail2',color='#b0c8ff',intensity=1.3)}},
      'vfx':{'trail':T(c,'ahri_base_r_trail2',200,color='#d0b0ff')}},
}
# ---------------- Thresh ----------------
c='Thresh'
S[c]={
 'basicAttack':{'projectile':T(c,'thresh_base_ba_glow',80,trail='thresh_base_ba_mis_smoke_trail',color='#80ffc0')},
 'Q':{'kind':'projectile','target':'direction','range':1100,'width':70,'speed':1900,'stopAt':'any','ai':'enemy','aiRange':1050,
      'on':{'damage':DMG('magic',base='BaseDamage',ap='APRatio'),'cc':CC('stun','TauntLength'),'pull':{'distance':0.8}},
      'vfx':{'projectile':T(c,'thresh_base_q_missilehead',130,trail='thresh_base_q_trail',color='#80ffc0',intensity=1.2),'hit':T(c,'thresh_lantern_shine_green',260,life=0.5,intensity=1.3)}},
 'W':{'kind':'buff','allies':950,'ai':'allyFight','aiRange':950,'on':{'shield':{'base':'BaseShieldValue','duration':'ShieldDuration'}},
      'vfx':{'self':T(c,'thresh_lantern_shine_green',220,life=2.0,intensity=1.2)}},
 'E':{'kind':'cone','range':500,'angle':90,'ai':'enemy','aiRange':450,
      'on':{'damage':DMG('magic',base='ActiveBaseDamage',ap='APRatio'),'cc':CC('slow','SlowDuration','ActiveSlowPercentage'),'knockback':{'distance':150}},
      'vfx':{'cone':T(c,'thresh_base_e_wave_01',160,count=12,life=0.45,color='#80ffc0',intensity=1.4)}},
 'R':{'kind':'area','target':'self','radius':'ThreshRCageRadius','delay':0.25,'ai':'enemyGroup','aiRange':380,
      'on':{'damage':DMG('magic',base='Damage',ap='APRatio'),'cc':CC('slow','SlowDuration','SlowAmount')},
      'vfx':{'area':T(c,'thresh_base_r_floor',900,life=2.0,color='#80ffc0',intensity=1.2),'burst':T(c,'thresh_base_r_scratch',800,life=0.6)}},
}
# ---------------- Vayne ----------------
c='Vayne'
S[c]={
 'basicAttack':{'projectile':T(c,'vayne_base_ba_glow',70,color='#d0d8ff')},
 'Q':{'kind':'dash','target':'location','range':300,'speed':900,'ai':'enemy','aiRange':650,'self':{'nextAttack':{'adMult':1.85}},
      'vfx':{'trail':T(c,'vayne_base_q_wispysmoke',200,frames=[2,2])}},
 'W':{'kind':'buff','ai':'combat','cooldown':10,'on':{'empowerAttacks':{'base':0,'type':'true','targetMaxHp':'MaxHealthRatio','hpScale':0.34,'duration':10,'stack':True}},
      'vfx':{'self':T(c,'vayne_base_w_ring_glow',160,life=1.0)}},
 'E':{'kind':'projectile','target':'unit','speed':2200,'ai':'enemy',
      'on':{'damage':DMG('physical',base='Damage',bonusAd=0.5),'knockback':{'distance':'KnockbackDistance','stunIfWall':'StunDuration'}},
      'vfx':{'projectile':T(c,'vayne_base_e_glow',140,trail='vayne_base_e_smoketip',intensity=1.3),'hit':T(c,'vayne_base_e_lensflare',220,life=0.4)}},
 'R':{'kind':'buff','ai':'combat','on':{'empowerAttacks':{'base':'BonusAttackDamage','type':'physical','duration':'BaseDuration','stack':True}},
      'vfx':{'self':T(c,'vayne_base_r_glow',260,life=2.5,intensity=1.0)}},
}
# ---------------- LeeSin ----------------
c='LeeSin'
S[c]={
 'Q':{'kind':'projectile','target':'direction','range':1100,'width':'lineWidth','speed':1800,'stopAt':'any','ai':'enemy','aiRange':1050,
      'on':{'damage':DMG('physical',base='Q1BaseDamage',bonusAd='Q1ADRatio'),'reveal':{'radius':300,'duration':2}},
      # gameplay1 B10：Q1 命中标记 ReactivateTime 秒，再按 Q2 冲刺（DashSpeed）+ Q2BaseDamage/Q2ADRatio，按已损失生命增伤 Q2MaxMissingHealthMod（均 wad）
      'markRecast':{'window':'ReactivateTime','dashSpeed':'DashSpeed','on':{'damage':{'type':'physical','base':'Q2BaseDamage','bonusAd':'Q2ADRatio','missingHpAmp':'Q2MaxMissingHealthMod'}}},
      'vfx':{'projectile':T(c,'base_leesin_q_mis_orb_02',140,trail='base_leesin_q_mis_trail',intensity=1.3),'hit':T(c,'base_leesin_q_mark_01',240,life=1.0)}},
 'W':{'kind':'buff','ai':'combat','on':{'shield':{'base':'ShieldValue','duration':'ShieldDuration'}},
      'vfx':{'self':T(c,'leesin_base_w_shield_1',240,life=2.0,intensity=1.0)}},
 'E':{'kind':'area','target':'self','radius':350,'ai':'enemy','aiRange':330,
      'on':{'damage':DMG('magic',base='E1Damage',ad=1.0),'reveal':{'radius':350,'duration':2}},
      # gameplay1 B10：减速挪到 E2——E1 命中后 ReactivateTime 秒内再按，对被 E1 打中的敌人减速 SlowAmount/SlowDuration（wad；原版减速随时间衰减，这里不衰减，推测简化）
      'hitRecast':{'window':'ReactivateTime','on':{'cc':CC('slow','SlowDuration','SlowAmount')}},
      'vfx':{'burst':T(c,'leesin_base_e_shockring',760,life=0.5,intensity=1.4)}},
 'R':{'kind':'projectile','target':'unit','unitTypes':'champion','speed':3000,'ai':'enemy',
      'on':{'damage':DMG('physical',base='BaseDamage',bonusAd=2.0),'knockback':{'distance':'KickDistance'}},
      'vfx':{'projectile':T(c,'leesin_base_r_glow_01',80,intensity=0.5),'hit':T(c,'leesin_base_r_hit_bolts',360,life=0.5,intensity=1.4)}},
}
# ---------------- Zed ----------------
c='Zed'
S[c]={
 'Q':{'kind':'projectile','target':'direction','range':925,'width':'lineWidth','speed':1700,'pierce':True,'ai':'any',
      'on':{'damage':DMG('physical',base='BaseDamage',bonusAd='BonusADRatio',falloff=0.4,minPct=0.6)},
      'vfx':{'projectile':T(c,'zed_e_hitslash',150,spin=20,intensity=1.4)}},
 'W':{'kind':'dash','target':'location','range':650,'speed':2600,'ai':'enemy','aiRange':900,
      'vfx':{'start':T(c,'zed_w_groundshadow',260,life=1.5,intensity=0.9),'trail':T(c,'zed_e_wisps',160,color='#ff6060')}},
 'E':{'kind':'area','target':'self','radius':'ShadowRadius','ai':'enemy','aiRange':280,
      'on':{'damage':DMG('physical',base='BaseDamage',bonusAd='ADRatio'),'cc':CC('slow','SlowDuration','MoveSpeedMod',amountScale=-1)},
      'vfx':{'burst':T(c,'zed_e_slash',620,life=0.4,intensity=1.4)}},
 'R':{'kind':'dash','target':'unit','unitTypes':'champion','range':'castRange','blink':True,'ai':'enemy',
      'then':{'kind':'area','target':'self','radius':200,'on':{'damage':DMG('physical',ad=1.0)},'vfx':{'burst':T(c,'zed_ultswirls',420,life=0.8,intensity=1.3)}},
      'vfx':{'start':T(c,'zed_w_groundshadow',260,life=1.2),'end':T(c,'zed_r_marker',300,life=1.5,intensity=1.3)}},
}
# ---------------- Katarina ----------------
c='Katarina'
S[c]={
 'Q':{'kind':'projectile','target':'unit','speed':1600,'ai':'any',
      'on':{'damage':DMG('magic',base='BaseDamage',ap='QAPRatio'),'splash':{'radius':400,'damagePct':1.0}},
      'vfx':{'projectile':T(c,'katarina_base_q_blade_glows',120,spin=18,trail='katarina_base_q_blade_trail',frames=[2,2]),'hit':T(c,'katarina_base_dagger_pickup_slash',240,life=0.35)}},
 'W':{'kind':'buff','ai':'combat','on':{'moveSpeed':{'pct':'MovespeedAmount','duration':'MovespeedDuration'}},
      'vfx':{'self':T(c,'katarina_base_w_blastshape',220,life=0.8,intensity=1.2)}},
 'E':{'kind':'dash','target':'unit','range':725,'blink':True,'ai':'enemy','aiRange':725,
      'then':{'kind':'area','target':'self','radius':200,'on':{'damage':DMG('magic',base='BaseDamage',ad='EADRatio',ap='EAPRatio')},'vfx':{'burst':T(c,'katarina_base_e_mis_ring',360,life=0.35)}},
      'vfx':{'start':T(c,'katarina_base_e_leadingedge',200,life=0.3,frames=[2,2])}},
 'R':{'kind':'area','target':'self','radius':'castRadius','repeat':{'count':15,'interval':0.166},'lock':2.5,'ai':'enemy','aiRange':450,
      'on':{'damage':DMG('magic',base='DamagePerTick',ap='RAPRatio')},
      'vfx':{'burst':T(c,'katarina_base_r_blurryblades_v2',700,life=0.3,spin=14,intensity=1.2)}},
}
# ---------------- Braum ----------------
c='Braum'
S[c]={
 'Q':{'kind':'projectile','target':'direction','range':'MissileRange','width':'lineWidth','speed':1700,'stopAt':'any','ai':'enemy',
      'on':{'damage':DMG('magic',base='BaseDamage',selfMaxHp='MaxHPDamageValue'),'cc':CC('slow','SlowDuration','InitialSlow')},
      'vfx':{'projectile':T(c,'braum_base_q_frost_tail_mis',170,intensity=1.3),'hit':T(c,'braum_base_q_hit_tar_slow',260,life=0.6)}},
 'W':{'kind':'dash','target':'location','range':'castRange','speed':1500,'ai':'allyFight','aiRange':650,
      'then':{'kind':'buff','target':'self','allies':300,'on':{'damageReduction':{'pct':0.2,'duration':'Duration'}},'vfx':{'self':T(c,'braum_base_w_ground_shield_decal',260,life=1.0)}},
      'vfx':{'trail':T(c,'braum_base_w_ice_shard_trail',180)}},
 'E':{'kind':'buff','ai':'allyFight','aiRange':500,'on':{'damageReduction':{'pct':'ShieldFacingDRAmount','duration':'ShieldHoldDuration'}},
      'vfx':{'self':T(c,'braum_base_w_ground_shield_decal',260,life=3.0,intensity=1.2)}},
 'R':{'kind':'projectile','target':'direction','range':1250,'width':'lineWidth','speed':1400,'pierce':True,'ai':'enemyGroup','aiRange':1200,
      'on':{'damage':DMG('magic',base='BaseDamage',ap=0.6),'cc':CC('knockup','FirstKnockupDuration')},
      'vfx':{'projectile':T(c,'braum_base_r_frozen_ground_mis',260,intensity=1.2),'hit':T(c,'braum_base_r_hit_tar',300,life=0.5)}},
}
# ---------------- Morgana ----------------
c='Morgana'
# gameplay1 B10：R 第二段只给施放时被拴住、3 秒后仍在拴绳距离内的英雄（距离 1050 推测，未核实）
S[c]={
 'basicAttack':{'projectile':T(c,'morgana_base_q_mis_core',70)},
 'Q':{'kind':'projectile','target':'direction','range':1250,'width':'lineWidth','speed':1200,'stopAt':'any','ai':'enemy',
      'on':{'damage':DMG('magic',base='Damage',ap=0.9),'cc':CC('root','RootDuration')},
      'vfx':{'projectile':T(c,'morgana_base_q_mis_core',150,trail='morgana_base_q_chaintrail',intensity=1.3),'hit':T(c,'morgana_base_q_tar_impact',260,life=1.0)}},
 'W':{'kind':'area','target':'location','range':'castRange','radius':'castRadius','repeat':{'count':10,'interval':'TickRate'},'ai':'enemy',
      'on':{'damage':DMG('magic',base='BaseDamage',ap='BaseAPRatio')},
      'vfx':{'burst':T(c,'morgana_base_w_tar_ground',580,life=0.6,spin=0.4,intensity=1.2)}},
 'E':{'kind':'buff','allies':'castRange','allyPick':'lowestAny','ai':'allyFight','aiRange':800,'on':{'shield':{'base':'ShieldStrength','ap':0.7,'duration':'ShieldDuration'}},
      'vfx':{'self':T(c,'morgana_base_e_shield_fill',260,life=3.0,intensity=0.9)}},
 'R':{'kind':'area','target':'self','radius':'castRadius','ai':'enemyGroup','aiRange':550,
      'on':{'damage':DMG('magic',base='Damage',ap=0.8),'cc':CC('slow','ChainDuration','SlowPercent')},
      'also':{'kind':'area','target':'self','radius':'castRadius','delay':3.0,'tether':{'range':1050},'on':{'damage':DMG('magic',base='Damage',ap=0.8),'cc':CC('stun','StunDuration')},'vfx':{'burst':T(c,'morgana_base_r_cas_burstring',1000,life=0.6,intensity=1.4)}},
      'vfx':{'area':T(c,'morgana_base_r_indicator_waves',1100,life=3.0,intensity=1.0),'burst':T(c,'morgana_base_r_energyburst',700,life=0.5)}},
}
# ---------------- Caitlyn ----------------
c='Caitlyn'
S[c]={
 'basicAttack':{'projectile':T(c,'caitlyn_base_q2_bullet_head_glow',70,trail='caitlyn_base_q_mis_trail_2x2')},
 'Q':{'kind':'projectile','target':'direction','range':1300,'width':90,'speed':2200,'pierce':True,'ai':'enemy','aiRange':1250,'cooldown':10,
      'on':{'damage':DMG('physical',base='BaseDamage',ad='tADRatio',adScale=0.45,falloff=0.4,minPct=0.6)},  # polish 平衡：AI 凯特琳 Q 命中率远高于真人 → AD 系数 ×0.45、冷却固定 10 秒（消融：去掉 Q 后胜率 7/10→5/10，去掉 W/E/R 反而更高，强度主要来自 Q 远程消耗）
      'vfx':{'projectile':T(c,'caitlyn_base_q_flamehead',240,trail='caitlyn_base_q_trail',intensity=1.5)}},
 'W':{'kind':'area','target':'location','range':'castRange','radius':150,'trap':{'arm':0.5,'duration':'TrapDuration','trigger':110,'max':'MaximumTraps'},'cooldown':'cooldown','ai':'enemy',  # gameplay1 B10：充能（config/b10_ammo.json，wad）取代 polish 的 10 秒冷却；陷阱持续 / 上限读 wad DV；补回被注释吞掉的 ai
     
      'on':{'damage':DMG('physical',base='BaseDamage',bonusAd='ADRatio'),'cc':CC('root','RootDuration')},
      'vfx':{'trap':T(c,'caitlyn_base_w_trap_gadget',130,life=1.1),'burst':T(c,'caitlyn_base_w_indicator_ring',360,life=0.6)}},
 'E':{'kind':'projectile','target':'direction','range':750,'width':'lineWidth','speed':1600,'stopAt':'any','ai':'enemy','aiRange':700,'cooldown':16,  # polish 平衡：AI 后跳拉扯太强
      'on':{'damage':DMG('magic',base='Damage',ap=0.8),'cc':CC('slow','SlowDuration','SlowAmount')},
      'also':{'kind':'dash','target':'location','backward':True,'range':390,'speed':1200},
      'vfx':{'projectile':T(c,'caitlyn_hex_net',200,intensity=1.0),'hit':T(c,'caitlyn_base_r_hit_flash',260,life=0.4)}},
 'R':{'kind':'projectile','target':'unit','unitTypes':'champion','speed':3200,'lock':1.0,'ai':'executeDmg','aiRange':2500,
      'on':{'damage':DMG('physical',base='RBaseDamage',bonusAd='RADRatio')},
      'vfx':{'projectile':T(c,'caitlyn_base_ult_mis_mult',200,trail='caitlyn_base_q_trail',intensity=1.4),'hit':T(c,'caitlyn_base_r_hit_flash',320,life=0.5)}},
}
# ---------------- Sejuani ----------------
c='Sejuani'
S[c]={
 'Q':{'kind':'dash','target':'location','range':'MaxTravelDistance','speed':'DashSpeed','ai':'enemy','aiRange':650,
      'then':{'kind':'area','target':'self','radius':260,'on':{'damage':DMG('magic',base='BaseDamage',ap='APRatio'),'cc':CC('knockup',0.5)},'vfx':{'burst':T(c,'sejuani_base_temp_e_braum_base_q_ini_ring',600,life=0.5,intensity=1.3)}},
      'vfx':{'trail':T(c,'sejuani_basicattack_trail_01',220,color='#a0d8ff')}},
 'W':{'kind':'cone','range':600,'angle':75,'ai':'enemy','aiRange':550,
      # gameplay1 B10：两段分开——第一段 BaseDamageOne/APRatioOne/HPRatioOne；第二段 BaseDamageTwo/APRatioTwo/HPRatioTwo + 减速 SlowAmount/SlowDuration（均 wad）；第二段延迟 0.6 秒、夹角 30° 为推测，未核实
      'on':{'damage':DMG('magic',base='BaseDamageOne',ap='APRatioOne',selfMaxHp='HPRatioOne')},
      'also':{'kind':'cone','range':600,'angle':30,'delay':0.6,'on':{'damage':DMG('magic',base='BaseDamageTwo',ap='APRatioTwo',selfMaxHp='HPRatioTwo'),'cc':CC('slow','SlowDuration','SlowAmount')},
              'vfx':{'cone':T(c,'sejuani_base_w_swipe_01',180,count=6,life=0.45,intensity=1.3)}},
      'vfx':{'cone':T(c,'sejuani_base_w_swipe_01',180,count=10,life=0.45,intensity=1.3)}},
 'E':{'kind':'projectile','target':'unit','speed':3000,'ai':'enemy','cooldown':14,  # polish 平衡：原版要队友叠满 4 层冰霜才能晕，1.5 秒冷却等于无限晕
      'on':{'damage':DMG('magic',base='BaseDamage',ap='APRatio'),'cc':CC('stun','CCDuration')},
      'vfx':{'projectile':T(c,'sejuani_base_e_frostcrystal',120,intensity=1.2),'hit':T(c,'sejuani_base_e_icering',300,life=0.6)}},
 'R':{'kind':'projectile','target':'direction','range':1300,'width':'lineWidth','speed':1600,'stopAt':'champion','ai':'enemy','aiRange':1200,
      'on':{'damage':DMG('magic',base='BaseDamage',ap=0.4),'cc':CC('stun','BaseStunDuration'),'splash':{'radius':300,'damagePct':1.0,'cc':CC('slow','ExplosionSlowDuration','ExplosionSlowAmount')}},
      'vfx':{'projectile':T(c,'sejuani_base_r_mis_bolablur',200,intensity=1.2),'hit':T(c,'sejuani_base_r_groundfreeze',800,life=1.0,intensity=1.3)}},
}
# ---------------- Amumu ----------------
c='Amumu'
S[c]={
 'Q':{'kind':'projectile','target':'direction','range':1100,'width':'lineWidth','speed':2000,'stopAt':'any','ai':'enemy','aiRange':1050,'cooldown':'cooldown',  # gameplay1 B10：2 层充能（b10_ammo.json），施放冷却读 wad 3 秒
      'on':{'damage':DMG('magic',base='BaseDamage',ap=0.85),'cc':CC('stun','StunDuration'),'dashToTarget':{'speed':1800}},
      'vfx':{'projectile':T(c,'amumu_bandages',150,trail='amumu_base_q_trail_cas',intensity=1.1),'hit':T(c,'amumu_base_q_sand_smoke',260,life=0.5,frames=[2,2])}},
 'W':{'kind':'area','target':'self','radius':'castRadius','toggle':{'interval':1.0,'offRange':600},'cooldown':'cooldown','ai':'enemy','aiRange':300,  # gameplay1 B10：开关技（每秒一跳、按 DDragon cost 每秒耗蓝；跳伤间隔 1 s 推测，原版 0.5 s 半额，未核实；AI 600 内无敌方英雄就关，推测）
     
      'on':{'damage':DMG('magic',base='BaseDamage',targetMaxHp='HealthDamage',hpScale=0.01)},
      'vfx':{'burst':T(c,'amumu_base_w_despairpool_tar_ring_blue',640,life=0.9,spin=0.5,intensity=1.0)}},
 'E':{'kind':'area','target':'self','radius':'castRadius','ai':'enemy','aiRange':330,
      'on':{'damage':DMG('magic',base='BaseDamage',ap=0.5)},
      'vfx':{'burst':T(c,'amumu_base_e_mummyclaw',700,life=0.4,intensity=1.3)}},
 'R':{'kind':'area','target':'self','radius':'castRadius','ai':'enemyGroup','aiRange':500,
      'on':{'damage':DMG('magic',base='RDamage',ap='RCoefficient'),'cc':CC('stun','RDuration')},
      'vfx':{'area':T(c,'amumu_base_r_hieroglyphdisc32',1150,life=1.2,intensity=1.2),'burst':T(c,'amumu_base_r_flare',700,life=0.6,intensity=1.2)}},
}
# ---------------- Soraka ----------------
c='Soraka'
S[c]={
 'basicAttack':{'projectile':T(c,'soraka_aa_crescent',80,color='#fff0a0')},
 'Q':{'kind':'area','target':'location','range':'castRange','radius':'castRadius','delay':0.5,'ai':'enemy',
      'self':{'heal':{'base':'BaseHoT','ap':'HealAPRatio'},'moveSpeed':{'pct':'MoveSpeedHaste','duration':'MoveSpeedDuration'}},
      'on':{'damage':DMG('magic',base='BaseDamage',ap=0.35),'cc':CC('slow','SlowDuration','MoveSpeedSlow')},
      'vfx':{'area':T(c,'soraka_base_decal_q',460,life=0.6,intensity=1.2),'burst':T(c,'soraka_base_q_tar_shockwave',520,life=0.5,intensity=1.3)}},
 'W':{'kind':'buff','allies':'castRange','allyPick':'lowest','ai':'ally','aiRange':550,'hpCost':{'pct':'PercentHealthCost','min':'MinimumPercentHealth'},  # gameplay1 B10：生命消耗（wad）
     'on':{'heal':{'base':'BaseHeal','ap':0.35}},
      'vfx':{'self':T(c,'soraka_base_w_buf_sparkle',220,life=1.0,color='#a0ffa0')}},
 'E':{'kind':'area','target':'location','range':'castRange','radius':'castRadius','ai':'enemy',
      'on':{'damage':DMG('magic',base='BaseDamage',ap=0.4),'cc':CC('silence','RootDelay')},
      'also':{'kind':'area','target':'location','range':'castRange','radius':'castRadius','delay':1.5,'on':{'cc':CC('root','RootDuration')},'vfx':{'burst':T(c,'soraka_base_e_ringlight',540,life=0.5,color='#fff0a0')}},
      'vfx':{'area':T(c,'soraka_base_e_decal_star_01',540,life=1.6,intensity=1.2)}},
 'R':{'kind':'buff','allies':25000,'ai':'allyGlobal','on':{'heal':{'base':'BaseHeal','ap':0.55}},
      'vfx':{'self':T(c,'soraka_base_r_halo_1',260,life=1.2,intensity=1.3)}},
}
# ---------------- Lucian ----------------
c='Lucian'
S[c]={
 'basicAttack':{'projectile':T(c,'lucian_base_q_mis_beam_bloom',60,color='#fff0c0')},
 'Q':{'kind':'projectile','target':'direction','range':'Range','width':'Width','speed':8000,'pierce':True,'ai':'enemy','aiRange':950,
      'on':{'damage':DMG('physical',base='BaseDamage',bonusAd='BonusADRatio')},
      'vfx':{'projectile':T(c,'lucian_base_q_laser_revision',220,trail='lucian_base_q_mis_beam_1',intensity=1.3)}},
 'W':{'kind':'projectile','target':'direction','range':900,'width':'lineWidth','speed':1600,'stopAt':'any','ai':'enemy',
      'on':{'damage':DMG('magic',base='BaseDamage',ap=0.9),'splash':{'radius':200,'damagePct':1.0}},
      'vfx':{'projectile':T(c,'lucian_base_q_buleglow_1',130,intensity=1.3),'hit':T(c,'lucian_base_w_star_revision',360,life=0.5,intensity=1.3)}},
 'E':{'kind':'dash','target':'location','range':'MaxDistance','speed':'DashSpeed','ai':'enemy','aiRange':800,
      'vfx':{'trail':T(c,'lucian_base_e_cas_trail_light_mask',200)}},
 'R':{'kind':'projectile','target':'direction','range':1200,'width':'lineWidth','speed':2800,'stopAt':'any','repeat':{'count':'NumShots','interval':0.136},'ai':'enemy','aiRange':1000,
      'on':{'damage':DMG('physical',base='BaseDamage',ad='DamageADRatio',ap='DamageAPRatio')},
      'vfx':{'projectile':T(c,'lucian_base_q_buleglow_1',80,intensity=1.4)}},
}
p=ROOT+'/config/spells.json'; d=json.loads(open(p).read())
for k,v in S.items(): d[k]=v
# polish 平衡：大乱斗造成/承受伤害系数（同原版 ARAM 逐英雄修正的做法）。凯特琳 AI 650 射程放风筝普攻占 67% 伤害，技能削完仍偏高 → 造成伤害 ×0.85（after3 用 0.9：伤害回到中上但 A 组单独上场仍 8/10）；
# 瑟庄妮坦度+控制在 AI 对局里胜率 80%+ → 承受伤害 ×1.08
# gameplay1 B12：大乱斗逐英雄系数改由 config/aram_balance.json（公开资料，非 wad 读数）提供，这里不再写 polish 值，并清掉旧的 aram 字段
for k in d: d[k].pop('aram', None) if isinstance(d[k], dict) else None
open(p,'w').write(json.dumps(d,indent=2,ensure_ascii=False))
print('missing', missing)
