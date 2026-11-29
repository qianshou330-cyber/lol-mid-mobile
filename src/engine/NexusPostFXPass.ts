import * as THREE from 'three';
import type { QualityLevel } from '../types/game';

export interface NexusPostFXParams {
  /** Projected Nexus screen UV.x (0..1) */
  centerX: number;
  /** Projected Nexus screen UV.y (0..1, bottom-up WebGL UV) */
  centerY: number;
  /** 0..1 gravitational swirl + radial inward warp (Stage 0) */
  swirlPull: number;
  /** Radians of spiral twist near core (e.g. 0 -> 1.85 rad) */
  swirlTwist: number;
  /** 0..1 golden-angle disc bokeh depth-of-field blur around periphery */
  dofBlur: number;
  /** 0..1.55 primary refraction shockwave radius */
  shockRadius: number;
  /** 0..0.095 primary refraction displacement amplitude */
  shockAmp: number;
  /** 0..1.55 secondary aftershock refraction radius */
  shock2Radius: number;
  /** 0..0.065 secondary aftershock displacement amplitude */
  shock2Amp: number;
  /** 0..0.032 radial RGB chromatic aberration */
  chromatic: number;
  /** 0..1 supernova white-core flash bloom */
  flash: number;
  /** 0..0.65 team-tinted cinema vignette */
  vignette: number;
  /** Team accent color (blue: 0x38bdf8, red: 0xf43f5e) */
  teamColor: THREE.Color | number;
}

export interface NexusPostFXDiagnostics {
  active: boolean;
  hasRenderTarget: boolean;
  rtWidth: number;
  rtHeight: number;
  dofTaps: number;
  shockTexLoaded: boolean;
  uniforms: {
    uCenter: [number, number];
    uSwirlPull: number;
    uSwirlTwist: number;
    uDofBlur: number;
    uShockRadius: number;
    uShockAmp: number;
    uShock2Radius: number;
    uShock2Amp: number;
    uChromatic: number;
    uFlash: number;
    uVignette: number;
    uAspect: number;
  };
}

const POST_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const POST_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D uShockTex;
  uniform float uHasShockTex;
  uniform vec2 uCenter;
  uniform float uAspect;
  uniform float uSwirlPull;
  uniform float uSwirlTwist;
  uniform float uDofBlur;
  uniform float uDofTaps;
  uniform float uShockRadius;
  uniform float uShockAmp;
  uniform float uShock2Radius;
  uniform float uShock2Amp;
  uniform float uChromatic;
  uniform float uFlash;
  uniform float uVignette;
  uniform vec3 uTeamColor;

  varying vec2 vUv;

  const float GOLDEN_ANGLE = 2.39996323;

  // Decode official 256x256 tangent-space normal ring (distort_shockwave.png, loaded linear NoColorSpace).
  // Neutral center is (129, 128, 255, 255); smoothstep gates interior 8-bit rounding noise cleanly.
  vec2 sampleShockwave(vec2 uv, vec2 center, float radius, float amp) {
    if (amp <= 0.0004 || radius <= 0.002) {
      return vec2(0.0);
    }
    vec2 d = (uv - center) * vec2(uAspect, 1.0);
    vec2 shockUv = vec2(0.5) + d * (0.46 / max(0.001, radius));
    float inBounds =
      step(0.002, shockUv.x) * step(shockUv.x, 0.998) *
      step(0.002, shockUv.y) * step(shockUv.y, 0.998);
    if (inBounds < 0.5) {
      return vec2(0.0);
    }

    vec2 nDisp;
    if (uHasShockTex > 0.5) {
      vec4 s = texture2D(uShockTex, shockUv);
      nDisp = (s.rg - vec2(128.5 / 255.0)) * 2.0 * s.a * inBounds;
    } else {
      float normR = length(d) / max(0.001, radius);
      float outerCrest = exp(-pow((normR - 0.98) * 14.0, 2.0));
      float innerCrest = exp(-pow((normR - 0.88) * 14.0, 2.0));
      vec2 dir = normalize(d + vec2(1e-4, 0.0));
      nDisp = dir * (outerCrest - 0.7 * innerCrest) * inBounds;
    }

    float mag = length(nDisp);
    float mask = smoothstep(0.03, 0.14, mag);
    return nDisp * mask * amp * vec2(1.0 / uAspect, 1.0);
  }

  vec3 sampleSceneChromatic(vec2 uv, vec2 caOffset) {
    if (dot(caOffset, caOffset) <= 1e-8) {
      return texture2D(tDiffuse, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
    }
    vec2 uvR = clamp(uv + caOffset, vec2(0.001), vec2(0.999));
    vec2 uvG = clamp(uv, vec2(0.001), vec2(0.999));
    vec2 uvB = clamp(uv - caOffset, vec2(0.001), vec2(0.999));
    return vec3(
      texture2D(tDiffuse, uvR).r,
      texture2D(tDiffuse, uvG).g,
      texture2D(tDiffuse, uvB).b
    );
  }

  void main() {
    vec2 uv = vUv;
    vec2 delta = (uv - uCenter) * vec2(uAspect, 1.0);
    float dist = length(delta);

    // 1. Gravitational Swirl & Inward Radial Warp around projected Nexus core
    vec2 warpedUv = uv;
    if (uSwirlPull > 0.0004 || abs(uSwirlTwist) > 0.0004) {
      float rSwirl = 0.64;
      float w = pow(clamp(1.0 - dist / rSwirl, 0.0, 1.0), 1.65) * smoothstep(0.0, 0.035, dist);
      float angle = w * uSwirlTwist;
      float ca = cos(angle);
      float sa = sin(angle);
      vec2 rotDelta = vec2(delta.x * ca - delta.y * sa, delta.x * sa + delta.y * ca);
      // Sampling at slightly larger radius pulls outer canyon imagery smoothly inward into the singularity
      vec2 pulledDelta = rotDelta * (1.0 + 0.22 * uSwirlPull * w);
      warpedUv = uCenter + pulledDelta * vec2(1.0 / uAspect, 1.0);
    }

    // 2. Dual Fullscreen Refraction Shockwaves (primary + 0.22s aftershock)
    vec2 shock1 = sampleShockwave(warpedUv, uCenter, uShockRadius, uShockAmp);
    vec2 shock2 = sampleShockwave(warpedUv, uCenter, uShock2Radius, uShock2Amp);
    vec2 totalShock = shock1 + shock2;
    float shockStrength = length(totalShock * vec2(uAspect, 1.0));

    vec2 baseUv = clamp(warpedUv + totalShock, vec2(0.001), vec2(0.999));

    // 3. Radial RGB Chromatic Aberration (amplified along active shockwave rim)
    vec2 radialDir = dist > 0.001 ? (delta / dist) * vec2(1.0 / uAspect, 1.0) : vec2(0.0);
    float caAmount = uChromatic * (0.35 + 0.65 * clamp(dist * 1.45, 0.0, 1.0)) + shockStrength * 0.55;
    vec2 caOffset = radialDir * caAmount;

    // 4. Golden-Angle Disc Bokeh Depth of Field (razor-sharp at uCenter, cinema blur at periphery)
    vec3 color;
    float coc = smoothstep(0.13, 0.56, dist) * uDofBlur * 0.0175;
    if (coc > 0.0004) {
      vec3 acc = sampleSceneChromatic(baseUv, caOffset);
      float wSum = 1.0;
      float tapCount = max(1.0, uDofTaps);
      vec2 aspectInv = vec2(1.0 / uAspect, 1.0);

      for (int i = 0; i < 12; i++) {
        if (float(i) >= tapCount) break;
        float fi = float(i);
        float r = sqrt((fi + 0.5) / tapCount);
        float theta = fi * GOLDEN_ANGLE;
        vec2 offset = vec2(cos(theta), sin(theta)) * (r * coc) * aspectInv;
        vec3 tapCol = sampleSceneChromatic(baseUv + offset, caOffset * 0.65);
        float luma = dot(tapCol, vec3(0.299, 0.587, 0.114));
        float weight = 1.0 + clamp(luma, 0.0, 2.5) * 0.35;
        acc += tapCol * weight;
        wSum += weight;
      }
      color = acc / wSum;
    } else {
      color = sampleSceneChromatic(baseUv, caOffset);
    }

    // Shimmering team-energy refraction rim along the expanding shockwave front
    float rimShimmer = clamp(shockStrength * 14.5, 0.0, 1.0);
    color += mix(uTeamColor, vec3(1.0), 0.45) * rimShimmer * 0.42;

    // Subtle dark gravitational singularity core pull during intense Stage 0 swirl buildup
    if (uSwirlPull > 0.05) {
      float coreHalo = exp(-pow((dist - 0.14) * 11.0, 2.0)) * uSwirlPull;
      color += uTeamColor * coreHalo * 0.24;
    }

    // Team-tinted cinema vignette
    if (uVignette > 0.0005) {
      float vig = smoothstep(0.30, 0.94, dist) * uVignette;
      vec3 vigTint = vec3(0.24) + uTeamColor * 0.26;
      color = mix(color, color * vigTint, clamp(vig, 0.0, 0.85));
    }

    // Supernova white-hot flash bloom
    if (uFlash > 0.0005) {
      vec3 flashTint = mix(uTeamColor * 1.35, vec3(1.95), 0.72);
      float radialCore = 0.65 + 0.58 * exp(-dist * 2.4);
      color += flashTint * uFlash * radialCore;
    }

    gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * On-demand WebGL fullscreen post-processing pass for the official 4.5s Nexus Explosion Cinematic.
 * - Zero overhead during normal 5v5 gameplay: active === false, renderTarget === null.
 * - Lazily allocates WebGLRenderTarget sized to renderer.getDrawingBufferSize() only while active,
 *   and immediately disposes it in deactivateAndDispose().
 * - Operates in Three.js r170 linear space and finishes with tonemapping_fragment + colorspace_fragment
 *   for exact ACESFilmic + SRGB parity with direct rendering (zero brightness pop on entry/exit).
 */
export class NexusPostFXPass {
  private active = false;
  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private rtWidth = 0;
  private rtHeight = 0;
  private dofTaps = 12;

  private readonly postScene: THREE.Scene;
  private readonly postCamera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly postMat: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;
  private readonly bufSize = new THREE.Vector2();

  private shockTex: THREE.Texture | null = null;
  private shockTexLoaded = false;
  private shockTexLoadStarted = false;
  private disposed = false;
  private readonly dummyTex: THREE.DataTexture;

  constructor(quality: QualityLevel = 'high') {
    this.dofTaps = quality === 'low' ? 6 : 12;

    // 1x1 neutral normal fallback texture so sampler2D is always valid even before image finishes loading
    this.dummyTex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 0]), 1, 1, THREE.RGBAFormat);
    this.dummyTex.colorSpace = THREE.NoColorSpace;
    this.dummyTex.needsUpdate = true;

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.postMat = new THREE.ShaderMaterial({
      vertexShader: POST_VERTEX_SHADER,
      fragmentShader: POST_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      transparent: false,
      toneMapped: true,
      uniforms: {
        tDiffuse: { value: null },
        uShockTex: { value: this.dummyTex },
        uHasShockTex: { value: 0.0 },
        uCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uAspect: { value: 16 / 9 },
        uSwirlPull: { value: 0.0 },
        uSwirlTwist: { value: 0.0 },
        uDofBlur: { value: 0.0 },
        uDofTaps: { value: this.dofTaps },
        uShockRadius: { value: 0.0 },
        uShockAmp: { value: 0.0 },
        uShock2Radius: { value: 0.0 },
        uShock2Amp: { value: 0.0 },
        uChromatic: { value: 0.0 },
        uFlash: { value: 0.0 },
        uVignette: { value: 0.0 },
        uTeamColor: { value: new THREE.Color(0x38bdf8) },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.postMat);
    this.quadMesh.frustumCulled = false;
    this.postScene.add(this.quadMesh);

    // Preload the tiny 21KB linear tangent-space shockwave normal map (no RenderTarget allocated yet!)
    this.ensureShockwaveTexture();
  }

  private ensureShockwaveTexture(): void {
    if (this.disposed || this.shockTexLoadStarted) return;
    if ((window as unknown as { __INLINE_ASSETS__?: unknown }).__INLINE_ASSETS__) return;
    this.shockTexLoadStarted = true;
    const loader = new THREE.TextureLoader();
    loader.load(
      './assets/vfx/nexus/distort_shockwave.png',
      (tex) => {
        if (this.disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.NoColorSpace; // CRITICAL: linear tangent-space normal map!
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        this.shockTex = tex;
        this.shockTexLoaded = true;
        this.postMat.uniforms.uShockTex.value = tex;
        this.postMat.uniforms.uHasShockTex.value = 1.0;
      },
      undefined,
      () => {
        // Fallback procedural shockwave normal stays active seamlessly
        this.shockTexLoaded = false;
      },
    );
  }

  public isActive(): boolean {
    return this.active;
  }

  public setQualityTier(tier: QualityLevel): void {
    this.dofTaps = tier === 'low' ? 6 : 12;
    this.postMat.uniforms.uDofTaps.value = this.dofTaps;
  }

  public setParams(params: NexusPostFXParams | null): void {
    if (!params) {
      this.deactivateAndDispose();
      return;
    }
    this.ensureShockwaveTexture();
    this.active = true;
    const u = this.postMat.uniforms;
    (u.uCenter.value as THREE.Vector2).set(
      Math.max(0.05, Math.min(0.95, params.centerX)),
      Math.max(0.05, Math.min(0.95, params.centerY)),
    );
    u.uSwirlPull.value = Math.max(0, params.swirlPull);
    u.uSwirlTwist.value = params.swirlTwist;
    u.uDofBlur.value = Math.max(0, params.dofBlur);
    u.uShockRadius.value = Math.max(0, params.shockRadius);
    u.uShockAmp.value = Math.max(0, params.shockAmp);
    u.uShock2Radius.value = Math.max(0, params.shock2Radius);
    u.uShock2Amp.value = Math.max(0, params.shock2Amp);
    u.uChromatic.value = Math.max(0, params.chromatic);
    u.uFlash.value = Math.max(0, params.flash);
    u.uVignette.value = Math.max(0, params.vignette);
    const tc = u.uTeamColor.value as THREE.Color;
    if (params.teamColor instanceof THREE.Color) {
      tc.copy(params.teamColor);
    } else {
      tc.setHex(params.teamColor);
    }
  }

  private ensureRenderTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    renderer.getDrawingBufferSize(this.bufSize);
    const bufW = Math.max(1, Math.round(this.bufSize.x));
    const bufH = Math.max(1, Math.round(this.bufSize.y));

    if (this.renderTarget && (this.rtWidth !== bufW || this.rtHeight !== bufH)) {
      this.renderTarget.setSize(bufW, bufH);
      this.rtWidth = bufW;
      this.rtHeight = bufH;
    } else if (!this.renderTarget) {
      const gl = renderer.getContext();
      const supportsHalfFloat = renderer.capabilities.isWebGL2
        ? Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
        : Boolean(gl.getExtension('OES_texture_half_float') && gl.getExtension('EXT_color_buffer_half_float'));

      this.renderTarget = new THREE.WebGLRenderTarget(bufW, bufH, {
        type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
      });
      this.renderTarget.texture.colorSpace = THREE.NoColorSpace;
      this.rtWidth = bufW;
      this.rtHeight = bufH;
    }

    this.postMat.uniforms.uAspect.value = bufW / Math.max(1, bufH);
    return this.renderTarget;
  }

  public render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.active) {
      renderer.render(scene, camera);
      return;
    }

    const rt = this.ensureRenderTarget(renderer);
    const prevTarget = renderer.getRenderTarget();

    renderer.setRenderTarget(rt);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    this.postMat.uniforms.tDiffuse.value = rt.texture;
    renderer.setRenderTarget(prevTarget);
    renderer.render(this.postScene, this.postCamera);
  }

  /** Immediately deactivates post-FX and releases GPU WebGLRenderTarget VRAM */
  public deactivateAndDispose(): void {
    this.active = false;
    const u = this.postMat.uniforms;
    u.tDiffuse.value = null;
    u.uSwirlPull.value = 0;
    u.uSwirlTwist.value = 0;
    u.uDofBlur.value = 0;
    u.uShockRadius.value = 0;
    u.uShockAmp.value = 0;
    u.uShock2Radius.value = 0;
    u.uShock2Amp.value = 0;
    u.uChromatic.value = 0;
    u.uFlash.value = 0;
    u.uVignette.value = 0;

    if (this.renderTarget) {
      this.renderTarget.dispose();
      this.renderTarget = null;
    }
    this.rtWidth = 0;
    this.rtHeight = 0;
  }

  public getDiagnostics(): NexusPostFXDiagnostics {
    const u = this.postMat.uniforms;
    const center = u.uCenter.value as THREE.Vector2;
    return {
      active: this.active,
      hasRenderTarget: this.renderTarget !== null,
      rtWidth: this.rtWidth,
      rtHeight: this.rtHeight,
      dofTaps: this.dofTaps,
      shockTexLoaded: this.shockTexLoaded,
      uniforms: {
        uCenter: [Number(center.x.toFixed(4)), Number(center.y.toFixed(4))],
        uSwirlPull: Number((u.uSwirlPull.value as number).toFixed(4)),
        uSwirlTwist: Number((u.uSwirlTwist.value as number).toFixed(4)),
        uDofBlur: Number((u.uDofBlur.value as number).toFixed(4)),
        uShockRadius: Number((u.uShockRadius.value as number).toFixed(4)),
        uShockAmp: Number((u.uShockAmp.value as number).toFixed(4)),
        uShock2Radius: Number((u.uShock2Radius.value as number).toFixed(4)),
        uShock2Amp: Number((u.uShock2Amp.value as number).toFixed(4)),
        uChromatic: Number((u.uChromatic.value as number).toFixed(4)),
        uFlash: Number((u.uFlash.value as number).toFixed(4)),
        uVignette: Number((u.uVignette.value as number).toFixed(4)),
        uAspect: Number((u.uAspect.value as number).toFixed(4)),
      },
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.deactivateAndDispose();
    this.quadGeo.dispose();
    this.postMat.dispose();
    this.dummyTex.dispose();
    if (this.shockTex) {
      this.shockTex.dispose();
      this.shockTex = null;
      this.shockTexLoaded = false;
    }
  }
}
