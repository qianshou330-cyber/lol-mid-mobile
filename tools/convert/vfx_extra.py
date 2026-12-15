#!/usr/bin/env python3
"""vfx/faithful：英雄包 defs.json 的补充字段（vfx_champ.py 转换时丢掉的）。

不重新生成、不覆盖共用的 defs.json（24MB，assets_riot 由多个 worktree 共享），只额外写一个小文件
  assets_riot/public/riot/vfx/champions/defs.vfxf.json
  { "systems": { 系统路径: { "emitters": { "下标": { 字段: 值 } } } } }
运行时（src/render/vfx/runtime.ts，VFXF 开时）加载后按下标合并进对应发射器；文件不存在 = 不合并。
只对 src/render/vfx/runtime.ts 的 VFXF_PACKS（当前仅 champions）发 defs.vfxf.json 请求，避免其它包 404。
若本脚本开始为其它包写补充文件，请同步把包名加进 VFXF_PACKS，否则新包的补充字段不会被加载。

当前补的字段：
  reflection   VfxReflectionDefinitionData 的 fresnel（缺省 1）/ fresnelColor（缺省 [0,0,0,0]），
               缺省值取自 lol-meta-classes 的 class 定义；fresnelColor 全 0 的不写（不起作用）。
数据源：assets_riot/raw/_meta/_vfxdef_champions_raw.json（与 defs.json 同一份 bin 的完整读数，发射器顺序 = complex + simple，与 defs 一致）。
用法：python3 tools/convert/vfx_extra.py
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, 'assets_riot/raw/_meta/_vfxdef_champions_raw.json')
DEFS = os.path.join(ROOT, 'assets_riot/public/riot/vfx/champions/defs.json')
OUT = os.path.join(ROOT, 'assets_riot/public/riot/vfx/champions/defs.vfxf.json')


def main():
    raw = json.load(open(RAW))
    defs = json.load(open(DEFS))['systems']
    out, n = {}, 0
    for path, s in raw.items():
        ems = (s.get('complexEmitterDefinitionData') or []) + (s.get('simpleEmitterDefinitionData') or [])
        d = defs.get(path)
        if not d or len(d.get('emitters', [])) != len(ems):
            continue
        for i, e in enumerate(ems):
            rd = e.get('reflectionDefinition')
            if not rd:
                continue
            col = rd.get('fresnelColor', [0, 0, 0, 0])
            if not any(col):
                continue
            out.setdefault(path, {'emitters': {}})['emitters'][str(i)] = {'reflection': {'fresnel': rd.get('fresnel', 1.0), 'fresnelColor': col}}
            n += 1
    json.dump({'systems': out, 'source': 'tools/convert/vfx_extra.py'}, open(OUT, 'w'), separators=(',', ':'))
    print(f'{OUT}: {len(out)} systems, {n} emitters with reflection')


if __name__ == '__main__':
    sys.exit(main())
