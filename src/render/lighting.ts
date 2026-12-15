import * as THREE from 'three';
/**
 * 单位（英雄/小兵/建筑）光照，与地图烘焙光照协调：冷色天光 + 暖色主光 + 冷色轮廓光。
 * three 的 Lambert 会除以 π，所以强度按 π 放大。M0 查看器和 M1 地图共用。
 * 审查 audit_1 P1-1（只峡谷 rift=true）：原来三盏灯合计 3.0+2.2+0.9=6.1，Lambert 结果 ≈ 贴图 ×1.23–1.61、B 通道多 10–13% → 过曝发白偏冷。
 * 峡谷按同一比例降到合计 3.4（1.7 / 1.3 / 0.4），天光 0xc8dcff → 0xe6ecff 往中性调。数值是按 three r170 BRDF_Lambert 算出来的（不是 wad 读数），待截图 A/B 定值；
 * 大乱斗 / 查看器 / mapApp 不传 rift → 原值不变（大乱斗像素差 0）。
 */
export const UNIT_LIGHT_RIFT = { ambient: 1.7, sun: 1.3, rim: 0.4, sky: 0xe6ecff };
export function addUnitLights(scene: THREE.Scene, rift = false) {
  const R = UNIT_LIGHT_RIFT;
  const L = {
    ambient: new THREE.HemisphereLight(rift ? R.sky : 0xc8dcff, 0x4a5a70, rift ? R.ambient : 3.0),
    sun: new THREE.DirectionalLight(0xfff0dc, rift ? R.sun : 2.2),
    rim: new THREE.DirectionalLight(0x9cc4ff, rift ? R.rim : 0.9),
  };
  L.sun.position.set(-0.45, 1.0, 0.35); L.rim.position.set(0.6, 0.5, -0.8);
  Object.values(L).forEach(l => scene.add(l));
  return L;
}
