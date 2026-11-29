import * as THREE from 'three';
import { QUALITY_PRESETS } from '../config/constants';
import type { MapTheme, QualityLevel } from '../types/game';
import { viewportStage } from '../ui/ViewportStage';
import {
  NexusPostFXPass,
  type NexusPostFXDiagnostics,
  type NexusPostFXParams,
} from './NexusPostFXPass';

export class RenderEngine {
  public readonly container: HTMLElement;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;

  private quality: QualityLevel;
  private cameraTarget = new THREE.Vector3(0, 0.9, 0);
  private readonly cameraOffset = new THREE.Vector3(0, 16.4, 14.0);
  private resizeObserver: ResizeObserver;
  private unsubViewport: (() => void) | null = null;
  private readonly nexusPostFX: NexusPostFXPass;

  // Auto-60fps Frame-Time Governor v2 + Smart Shadow Cadence
  private dynamicDprScale = 1.0;
  private dynamicParticleScale = 1.0;
  private baseShadowStride = 1;
  private shadowStride = 1;
  private shadowFrameCounter = 0;
  private govTimer = 0;
  private govFrames = 0;
  private lastAppliedDpr = 1.0;

  constructor(container: HTMLElement, initialQuality: QualityLevel) {
    this.container = container;
    this.quality = initialQuality;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16292d);
    this.scene.fog = new THREE.FogExp2(0x16292d, 0.0062);

    const stage = viewportStage.getSize();
    const w = Math.max(stage.width > 0 ? stage.width : container.clientWidth || window.innerWidth, 1);
    const h = Math.max(stage.height > 0 ? stage.height : container.clientHeight || window.innerHeight, 1);
    this.baseFov = w / h < 1.3 ? 48 : 41;
    this.lastAppliedFov = this.baseFov;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, w / h, 0.8, 160);
    this.camera.position.copy(this.cameraTarget).add(this.cameraOffset);
    this.camera.lookAt(this.cameraTarget);

    const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.renderer = new THREE.WebGLRenderer({
      antialias: QUALITY_PRESETS[initialQuality].antialias && !(isTouchDevice && (window.devicePixelRatio || 1) >= 2),
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    // Fast PCFShadowMap + explicit cadence control (eliminates redundant static shadow-pass rasterization)
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setSize(w, h, false);

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    // On-demand WebGL post-processing pass (0 overhead during normal 5v5 gameplay)
    this.nexusPostFX = new NexusPostFXPass(initialQuality);

    // Wild Rift warm-sunlight + cool sky-shadow daylight rig for crisp readability on phone screens
    this.hemiLight = new THREE.HemisphereLight(0xd0edff, 0x5d8242, 1.66);
    this.scene.add(this.hemiLight);

    // Tight shadow frustum (d = 21) delivers sharper texel density at 512/1024 than 2048 over d = 32!
    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 2.68);
    this.sunLight.position.set(22, 36, 20);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 85;
    const d = 21;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.045;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool-sky rim fill light for hero silhouette separation on mobile screens
    const rimLight = new THREE.DirectionalLight(0x9be2ff, 0.72);
    rimLight.position.set(-20, 14, -18);
    this.scene.add(rimLight);

    this.applyQuality(initialQuality);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.unsubViewport = viewportStage.onChange(() => this.handleResize());
    window.addEventListener('resize', this.handleResize, { passive: true });
    window.addEventListener('orientationchange', this.onOrientationChange, { passive: true });
    window.visualViewport?.addEventListener('resize', this.handleResize, { passive: true });
  }

  public setThemeAtmosphere(theme: MapTheme): void {
    if (theme === 'aram') {
      this.scene.background = new THREE.Color(0x0b192c);
      this.scene.fog = new THREE.FogExp2(0x0b192c, 0.010);
      this.hemiLight.color.setHex(0xd8eeff);
      this.hemiLight.groundColor.setHex(0x233b57);
      this.sunLight.color.setHex(0xe0f2fe);
    } else {
      this.scene.background = new THREE.Color(0x183034);
      this.scene.fog = new THREE.FogExp2(0x183034, 0.0052);
      this.hemiLight.color.setHex(0xd0edff);
      this.hemiLight.groundColor.setHex(0x5d8242);
      this.sunLight.color.setHex(0xfff4d6);
    }
  }

  public getQuality(): QualityLevel {
    return this.quality;
  }

  public getParticleBudget(): number {
    return Math.max(32, Math.round(QUALITY_PRESETS[this.quality].particleBudget * this.dynamicParticleScale));
  }

  private applyEffectivePixelRatio(): void {
    const preset = QUALITY_PRESETS[this.quality];
    const baseDpr = Math.min(window.devicePixelRatio || 1, preset.maxDpr);
    const effective = Math.max(0.72, Math.min(1.5, baseDpr * this.dynamicDprScale));
    if (Math.abs(effective - this.lastAppliedDpr) > 0.03) {
      this.lastAppliedDpr = effective;
      this.renderer.setPixelRatio(effective);
      this.handleResize();
    }
  }

  public applyQuality(level: QualityLevel): void {
    this.quality = level;
    this.dynamicDprScale = 1.0;
    this.dynamicParticleScale = 1.0;
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.baseShadowStride = level === 'high' && !isTouch ? 1 : 2;
    this.shadowStride = this.baseShadowStride;
    this.shadowFrameCounter = 0;
    this.govTimer = 0;
    this.govFrames = 0;
    const preset = QUALITY_PRESETS[level];

    this.lastAppliedDpr = -1;
    this.applyEffectivePixelRatio();

    this.renderer.shadowMap.enabled = preset.shadows;
    this.sunLight.castShadow = preset.shadows;
    if (this.sunLight.shadow.mapSize.width !== preset.shadowMapSize) {
      this.sunLight.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.nexusPostFX.setQualityTier(level);
    this.handleResize();
  }

  /**
   * Frame-Time Governor v2 (60fps+ target = 16.67ms):
   * monitors rolling 1.2s frame rate and progressively adjusts DPR (down to 0.72),
   * shadow update cadence (30Hz), and particle budget to prevent frame drops during 5v5 fights,
   * recovering smoothly once steady >= 59 FPS.
   */
  public tickDynamicGovernor(rawDt: number): void {
    if (rawDt <= 0 || rawDt > 0.5) return;
    this.govTimer += rawDt;
    this.govFrames++;
    if (this.govTimer < 1.2) return;

    const avgFps = this.govFrames / this.govTimer;
    this.govTimer = 0;
    this.govFrames = 0;

    if (avgFps < 54) {
      if (this.dynamicDprScale > 0.72) {
        this.dynamicDprScale = Math.max(0.72, this.dynamicDprScale - 0.07);
        this.applyEffectivePixelRatio();
      }
      if (avgFps < 50 && this.shadowStride < 2) {
        this.shadowStride = 2;
      }
      if (avgFps < 46 && this.dynamicParticleScale > 0.65) {
        this.dynamicParticleScale = 0.65;
      }
    } else if (avgFps >= 59) {
      if (this.dynamicParticleScale < 1.0) {
        this.dynamicParticleScale = Math.min(1.0, this.dynamicParticleScale + 0.15);
      }
      if (this.shadowStride > this.baseShadowStride) {
        this.shadowStride = this.baseShadowStride;
      }
      if (this.dynamicDprScale < 1.0) {
        this.dynamicDprScale = Math.min(1.0, this.dynamicDprScale + 0.05);
        this.applyEffectivePixelRatio();
      }
    }
  }

  /** Pre-compiles scene WebGL shaders during loading screen to eliminate first-fight hitches */
  public prewarmShaders(): void {
    try {
      this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled;
      this.renderer.compile(this.scene, this.camera);
    } catch {
      // Non-fatal on restricted headless drivers
    }
  }

  public getRenderTelemetry(): {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
    shadowStride: number;
    effectiveDpr: number;
    dynamicDprScale: number;
    particleBudget: number;
    shadowAutoUpdate: boolean;
  } {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      shadowStride: this.shadowStride,
      effectiveDpr: Number(this.lastAppliedDpr.toFixed(2)),
      dynamicDprScale: Number(this.dynamicDprScale.toFixed(2)),
      particleBudget: this.getParticleBudget(),
      shadowAutoUpdate: this.renderer.shadowMap.autoUpdate,
    };
  }

  private peekTarget: { x: number; z: number } | null = null;
  private mirroredView = false;
  private cinematicTarget: { x: number; y: number; z: number } | null = null;
  private cinematicZoom = 1.0;
  private currentZoom = 1.0;
  private baseFov = 41;
  private lastAppliedFov = 41;
  private cinematicFovOffset = 0;
  private cinematicOrbitYaw = 0;
  private currentOrbitYaw = 0;
  private shakeIntensity = 0;
  private shakeTimer = 0;
  private shakeDuration = 0.001;

  public getNexusPostFX(): NexusPostFXPass {
    return this.nexusPostFX;
  }

  public setNexusPostFXParams(params: NexusPostFXParams | null): void {
    this.nexusPostFX.setParams(params);
  }

  public disposeNexusPostFX(): void {
    this.nexusPostFX.deactivateAndDispose();
  }

  public getNexusPostFXDiagnostics(): NexusPostFXDiagnostics {
    return this.nexusPostFX.getDiagnostics();
  }

  public setMirroredView(mirrored: boolean): void {
    this.mirroredView = mirrored;
  }

  public isMirroredView(): boolean {
    return this.mirroredView;
  }

  public setCameraPeekTarget(x: number, z: number): void {
    this.peekTarget = { x, z };
  }

  public clearCameraPeek(): void {
    this.peekTarget = null;
  }

  public startCinematicFocus(pos: { x: number; y?: number; z: number }, zoomFactor = 0.72): void {
    this.peekTarget = null;
    this.cinematicTarget = { x: pos.x, y: pos.y ?? 1.8, z: pos.z };
    this.cinematicZoom = zoomFactor;
  }

  public setCinematicCameraState(zoom: number, fovOffsetDeg: number, orbitYawRad: number): void {
    this.cinematicZoom = zoom;
    this.cinematicFovOffset = fovOffsetDeg;
    this.cinematicOrbitYaw = orbitYawRad;
    this.applyCameraFov();
  }

  public getCameraFov(): number {
    return this.camera.fov;
  }

  private applyCameraFov(): void {
    const nextFov = Math.max(30, Math.min(62, this.baseFov + this.cinematicFovOffset));
    if (Math.abs(nextFov - this.lastAppliedFov) > 0.01) {
      this.lastAppliedFov = nextFov;
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public clearCinematicFocus(): void {
    this.cinematicTarget = null;
    this.cinematicZoom = 1.0;
    this.currentZoom = 1.0;
    this.cinematicFovOffset = 0;
    this.cinematicOrbitYaw = 0;
    this.currentOrbitYaw = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.applyCameraFov();
    this.nexusPostFX.deactivateAndDispose();
  }

  public triggerCameraShake(intensity: number, durationSec: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDuration = Math.max(0.05, durationSec);
    this.shakeTimer = Math.max(this.shakeTimer, durationSec);
  }

  public getCameraFocus(): { x: number; z: number } {
    return { x: this.cameraTarget.x, z: this.cameraTarget.z };
  }

  public followTarget(pos: THREE.Vector3, dt: number, instant = false): void {
    const desiredX = this.cinematicTarget ? this.cinematicTarget.x : this.peekTarget ? this.peekTarget.x : pos.x;
    const desiredY = this.cinematicTarget ? this.cinematicTarget.y : 0.8;
    const desiredZ = this.cinematicTarget ? this.cinematicTarget.z : this.peekTarget ? this.peekTarget.z : pos.z;
    const targetZoom = this.cinematicTarget ? this.cinematicZoom : 1.0;
    const targetOrbit = this.cinematicTarget ? this.cinematicOrbitYaw : 0;

    if (instant) {
      this.cameraTarget.set(desiredX, desiredY, desiredZ);
      this.currentZoom = targetZoom;
      this.currentOrbitYaw = targetOrbit;
    } else {
      const rate = this.cinematicTarget ? 7.2 : this.peekTarget ? 14.0 : 8.5;
      const alpha = 1 - Math.exp(-rate * dt);
      this.cameraTarget.x += (desiredX - this.cameraTarget.x) * alpha;
      this.cameraTarget.y += (desiredY - this.cameraTarget.y) * alpha;
      this.cameraTarget.z += (desiredZ - this.cameraTarget.z) * alpha;
      const zoomAlpha = 1 - Math.exp(-5.4 * dt);
      this.currentZoom += (targetZoom - this.currentZoom) * zoomAlpha;
      this.currentOrbitYaw += (targetOrbit - this.currentOrbitYaw) * zoomAlpha;
    }

    this.applyCameraFov();

    let shakeX = 0;
    let shakeY = 0;
    let shakeZ = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeTimer / this.shakeDuration;
      const amp = this.shakeIntensity * decay * decay;
      shakeX = (Math.random() - 0.5) * 2 * amp;
      shakeY = (Math.random() - 0.5) * 1.4 * amp;
      shakeZ = (Math.random() - 0.5) * 2 * amp;
    }

    const baseOffX = this.cameraOffset.x * this.currentZoom;
    const baseOffZ = (this.mirroredView ? -this.cameraOffset.z : this.cameraOffset.z) * this.currentZoom;
    let rotOffX = baseOffX;
    let rotOffZ = baseOffZ;
    if (Math.abs(this.currentOrbitYaw) > 0.0001) {
      const cosY = Math.cos(this.currentOrbitYaw);
      const sinY = Math.sin(this.currentOrbitYaw);
      rotOffX = baseOffX * cosY + baseOffZ * sinY;
      rotOffZ = -baseOffX * sinY + baseOffZ * cosY;
    }

    this.camera.position.set(
      this.cameraTarget.x + rotOffX + shakeX,
      this.cameraOffset.y * this.currentZoom + shakeY,
      this.cameraTarget.z + rotOffZ + shakeZ,
    );
    this.camera.lookAt(this.cameraTarget.x + shakeX * 0.35, this.cameraTarget.y, this.cameraTarget.z + shakeZ * 0.35);

    // Texel-snap shadow frustum so dynamic shadows never shimmer while walking
    if (this.sunLight.castShadow) {
      const snap = 0.5;
      const sx = Math.round(this.cameraTarget.x / snap) * snap;
      const sz = Math.round(this.cameraTarget.z / snap) * snap;
      this.sunLight.position.set(sx + 22, 36, sz + 20);
      this.sunLight.target.position.set(sx, 0, sz);
      this.sunLight.target.updateMatrixWorld();
    }
  }

  public render(): void {
    if (this.renderer.shadowMap.enabled && this.sunLight.castShadow) {
      this.shadowFrameCounter++;
      if (this.shadowFrameCounter >= this.shadowStride) {
        this.shadowFrameCounter = 0;
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    if (this.nexusPostFX.isActive()) {
      this.nexusPostFX.render(this.renderer, this.scene, this.camera);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private orientTimers: number[] = [];
  private readonly onOrientationChange = (): void => {
    this.handleResize();
    for (const t of this.orientTimers) window.clearTimeout(t);
    this.orientTimers = [
      window.setTimeout(this.handleResize, 120),
      window.setTimeout(this.handleResize, 350),
    ];
  };

  public handleResize = (): void => {
    const stage = viewportStage.getSize();
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    const w = Math.max(stage.width > 0 ? stage.width : cw > 0 ? cw : window.innerWidth, 1);
    const h = Math.max(stage.height > 0 ? stage.height : ch > 0 ? ch : window.innerHeight, 1);
    this.baseFov = w / h < 1.3 ? 48 : 41;
    this.camera.aspect = w / h;
    this.camera.fov = Math.max(30, Math.min(62, this.baseFov + this.cinematicFovOffset));
    this.lastAppliedFov = this.camera.fov;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  };

  public dispose(): void {
    this.resizeObserver.disconnect();
    this.unsubViewport?.();
    this.unsubViewport = null;
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    for (const t of this.orientTimers) window.clearTimeout(t);
    this.orientTimers = [];
    this.nexusPostFX.dispose();
    this.renderer.dispose();
  }
}
