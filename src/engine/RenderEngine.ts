import * as THREE from 'three';
import { QUALITY_PRESETS } from '../config/constants';
import type { MapTheme, QualityLevel } from '../types/game';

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

  constructor(container: HTMLElement, initialQuality: QualityLevel) {
    this.container = container;
    this.quality = initialQuality;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1624);
    this.scene.fog = new THREE.FogExp2(0x0c1624, 0.011);

    const w = Math.max(container.clientWidth, window.innerWidth, 1);
    const h = Math.max(container.clientHeight, window.innerHeight, 1);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.5, 180);
    this.camera.position.copy(this.cameraTarget).add(this.cameraOffset);
    this.camera.lookAt(this.cameraTarget);

    this.renderer = new THREE.WebGLRenderer({
      antialias: QUALITY_PRESETS[initialQuality].antialias,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(w, h);

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    // Classic Summoner's Rift balanced daylight/twilight rig
    this.hemiLight = new THREE.HemisphereLight(0xb8dcff, 0x26342b, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.85);
    this.sunLight.position.set(22, 36, 20);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 110;
    const d = 32;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle rim fill light for hero readability on phone screens
    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.45);
    rimLight.position.set(-20, 14, -18);
    this.scene.add(rimLight);

    this.applyQuality(initialQuality);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    window.addEventListener('resize', this.handleResize);
  }

  public setThemeAtmosphere(theme: MapTheme): void {
    if (theme === 'aram') {
      this.scene.background = new THREE.Color(0x0b192c);
      this.scene.fog = new THREE.FogExp2(0x0b192c, 0.012);
      this.hemiLight.color.setHex(0xcbe8ff);
      this.hemiLight.groundColor.setHex(0x1b2d44);
      this.sunLight.color.setHex(0xdbeafe);
    } else {
      this.scene.background = new THREE.Color(0x0c1624);
      this.scene.fog = new THREE.FogExp2(0x0c1624, 0.0105);
      this.hemiLight.color.setHex(0xb8dcff);
      this.hemiLight.groundColor.setHex(0x26342b);
      this.sunLight.color.setHex(0xfff1d6);
    }
  }

  public getQuality(): QualityLevel {
    return this.quality;
  }

  public getParticleBudget(): number {
    return QUALITY_PRESETS[this.quality].particleBudget;
  }

  public applyQuality(level: QualityLevel): void {
    this.quality = level;
    const preset = QUALITY_PRESETS[level];
    // Strictly cap DPR <= 2 per mobile performance specification
    const cappedDpr = Math.min(window.devicePixelRatio || 1, Math.min(preset.maxDpr, 2));
    this.renderer.setPixelRatio(cappedDpr);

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
    this.handleResize();
  }

  public followTarget(pos: THREE.Vector3, dt: number, instant = false): void {
    const desiredX = pos.x;
    const desiredZ = pos.z;
    if (instant) {
      this.cameraTarget.set(desiredX, 0.8, desiredZ);
    } else {
      const alpha = 1 - Math.exp(-8.5 * dt);
      this.cameraTarget.x += (desiredX - this.cameraTarget.x) * alpha;
      this.cameraTarget.z += (desiredZ - this.cameraTarget.z) * alpha;
    }

    this.camera.position.set(
      this.cameraTarget.x + this.cameraOffset.x,
      this.cameraOffset.y,
      this.cameraTarget.z + this.cameraOffset.z,
    );
    this.camera.lookAt(this.cameraTarget);

    // Keep shadow frustum centered around active battlefield area
    this.sunLight.position.set(this.cameraTarget.x + 22, 36, this.cameraTarget.z + 20);
    this.sunLight.target.position.set(this.cameraTarget.x, 0, this.cameraTarget.z);
    this.sunLight.target.updateMatrixWorld();
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public handleResize = (): void => {
    const w = Math.max(this.container.clientWidth, window.innerWidth, 1);
    const h = Math.max(this.container.clientHeight, window.innerHeight, 1);
    this.camera.aspect = w / h;
    // Slightly zoom out on ultra-wide or very narrow mobile ratios so lane visibility stays balanced
    this.camera.fov = w / h < 1.3 ? 48 : 41;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  };

  public dispose(): void {
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
