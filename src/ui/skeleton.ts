/**
 * gap/rift_only ② 峡谷手机端骨架屏（牵手 12-11 12:10 方向「只做峡谷，大乱斗隐藏」后，德邦派活）。
 * 图片还没加载出来时，在图片的位置画一块灰色圆角轮廓 + 一道斜向扫光；贴图到了（或加载失败）就摘掉。
 * 前端各页全在 WebGL 画布里画（没有 HTML 叠层，见 game.html / site.html），所以「纯 CSS」在这里落成：
 * 程序画的着色器（同 Panel 的圆角距离场），不加任何图片、不发任何请求、不多占首包（这一个文件 ≈ 3 KB）。
 * 扫光按屏幕坐标（gl_FragCoord）走，所有骨架块同步扫过，观感同 CSS 的 background-attachment: fixed 扫光。
 * 只在 UiLayer.skelOn() 为真时生效：gameApp 只给「峡谷 + 触屏 + 前端流程」装这个开关；大乱斗 / 桌面 / 对局内一律不建骨架，像素不变。
 */
import * as THREE from 'three';

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const FS = `
uniform vec2 uSize; uniform float uRadius; uniform float uTime; uniform float uPx; uniform float uBg;
varying vec2 vUv;
float sdRound(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q,0.0)) + min(max(q.x,q.y),0.0) - r; }
void main(){
  vec2 p = (vUv - 0.5) * uSize; float d = sdRound(p, uSize*0.5, uRadius);
  if (d > 0.5) discard;
  vec3 base = vec3(0.165, 0.180, 0.205);           // #2a2e34 灰底
  vec3 edge = vec3(0.235, 0.255, 0.285);           // 轮廓线稍亮
  float e = smoothstep(-1.75, -0.75, d);
  vec3 col = mix(base, edge, e);
  col = mix(col, vec3(0.071, 0.082, 0.098), uBg);   // 整屏底图的骨架：更暗（#12151a），让上面各块轮廓分得清
  // 扫光：斜向的一条亮带，周期 1.4 s，按屏幕 CSS 像素走（uPx = 设备像素比）
  float x = (gl_FragCoord.x + gl_FragCoord.y * 0.36) / uPx;
  float span = 900.0; float pos = mod(uTime / 1.4, 1.0) * (span + 240.0) - 120.0;
  float band = 1.0 - smoothstep(0.0, 90.0, abs(mod(x, span) - pos));
  col += vec3(0.11, 0.115, 0.125) * band * (1.0 - 0.7 * uBg);
  float a = (1.0 - smoothstep(-0.5, 0.5, d)) * 0.96;
  gl_FragColor = vec4(col, a);
}`;

/** 所有骨架块共用一个时间 / 像素比 uniform（UiLayer.render 每帧推进，只是两次赋值） */
export const SKEL_UNI = { uTime: { value: 0 }, uPx: { value: 1 } };
export function skelTick(renderer: THREE.WebGLRenderer) { SKEL_UNI.uTime.value = performance.now() / 1000; SKEL_UNI.uPx.value = renderer.getPixelRatio(); }

/** 一块骨架：挂在宿主 Group 下（跟宿主一起显隐），尺寸 / 位置按 rect（界面坐标）。bg = 整屏底图（更暗、直角） */
export class Skel {
  mesh: THREE.Mesh; private mat: THREE.ShaderMaterial; private gone = false;
  constructor(parent: THREE.Object3D, geo: THREE.BufferGeometry, r: { x: number; y: number; w: number; h: number }, z: number, round: boolean, bg = false) {
    const rad = round ? Math.min(r.w, r.h) / 2 : Math.min(6, Math.min(r.w, r.h) * 0.12);
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uSize: { value: new THREE.Vector2(r.w, r.h) }, uRadius: { value: bg ? 0 : rad }, uBg: { value: bg ? 1 : 0 }, uTime: SKEL_UNI.uTime, uPx: SKEL_UNI.uPx } });
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.renderOrder = z; this.mesh.name = 'skel';
    this.layout(r); parent.add(this.mesh);
  }
  layout(r: { x: number; y: number; w: number; h: number }) { this.mesh.scale.set(r.w, r.h, 1); this.mesh.position.set(r.x + r.w / 2, -(r.y + r.h / 2), 0); (this.mat.uniforms.uSize.value as THREE.Vector2).set(r.w, r.h); }
  remove() { if (this.gone) return; this.gone = true; this.mesh.removeFromParent(); this.mat.dispose(); }
}
