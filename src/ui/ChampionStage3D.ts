import * as THREE from 'three';
import { disposeObject3D, loadHeroModelOnDemand, type LoadedHeroModel } from '../assets/ModelLoader';
import { AnimationController } from '../engine/AnimationController';
import { getHeroConfig } from '../heroes/heroRegistry';
import type { HeroId } from '../types/hero';
import { viewportStage } from './ViewportStage';

/**
 * Lightweight reusable 3D Hextech Champion Showcase Stage for Champion Select & Hero Gallery.
 * Uses the exact same official Riot skeletal models (ModelViewer / CDragon pipeline) with 360deg touch/mouse drag.
 */
export class ChampionStage3D {
  private container: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private pedestal: THREE.Group | null = null;
  private modelPivot: THREE.Group | null = null;
  private loadedModel: LoadedHeroModel | null = null;
  private animator: AnimationController | null = null;

  private rafId: number | null = null;
  private prevTime = 0;
  private yaw = 0.25;
  private dragging = false;
  private lastDragX = 0;
  private currentKey = '';
  private loadSeq = 0;
  private ro: ResizeObserver | null = null;

  public mount(container: HTMLElement, heroId: HeroId, skinId?: string): void {
    const reqKey = `${heroId}:${skinId ?? 'classic'}`;
    if (this.renderer && this.scene && this.camera) {
      if (this.container !== container) {
        this.ro?.disconnect();
        this.container = container;
        container.innerHTML = '';
        container.appendChild(this.renderer.domElement);
        this.ro = new ResizeObserver(() => this.handleResize());
        this.ro.observe(container);
        this.handleResize();
      }
      if (this.rafId === null) {
        this.prevTime = performance.now();
        this.loop(this.prevTime);
      }
      if (this.currentKey !== reqKey) {
        void this.loadChampion(heroId, skinId);
      }
      return;
    }

    this.unmount();
    this.container = container;

    const w = Math.max(container.clientWidth, 240);
    const h = Math.max(container.clientHeight, 220);

    try {
      this.renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'default',
      });
    } catch {
      return;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = 'champ-stage-3d-canvas';
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 40);
    this.camera.position.set(0, 1.65, 4.1);
    this.camera.lookAt(0, 1.02, 0);

    // Three-point Hextech studio lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.35);
    const keyLight = new THREE.DirectionalLight(0xfff4d6, 1.85);
    keyLight.position.set(3.2, 5.4, 4.0);
    const rimCyan = new THREE.DirectionalLight(0x0ac8b9, 1.25);
    rimCyan.position.set(-3.5, 2.8, -3.2);
    const rimGold = new THREE.PointLight(0xc8aa6e, 1.4, 10);
    rimGold.position.set(2.2, 1.2, -2.0);
    this.scene.add(hemi, keyLight, rimCyan, rimGold);

    // Hextech illuminated rotating pedestal
    this.pedestal = new THREE.Group();
    const baseDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.34, 0.14, 32),
      new THREE.MeshStandardMaterial({ color: 0x0b172c, metalness: 0.7, roughness: 0.35 }),
    );
    baseDisc.position.y = -0.07;
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(1.16, 1.27, 48),
      new THREE.MeshBasicMaterial({
        color: 0x0ac8b9,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      }),
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.015;
    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 0.89, 48),
      new THREE.MeshBasicMaterial({
        color: 0xc8aa6e,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      }),
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.018;
    this.pedestal.add(baseDisc, outerRing, innerRing);
    this.scene.add(this.pedestal);

    this.modelPivot = new THREE.Group();
    this.scene.add(this.modelPivot);

    // 360-degree touch & mouse drag rotation
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);

    this.ro = new ResizeObserver(() => this.handleResize());
    this.ro.observe(container);

    this.yaw = 0.25;
    this.prevTime = performance.now();
    this.loop(this.prevTime);
    void this.loadChampion(heroId, skinId);
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.dragging = true;
    this.lastDragX = viewportStage.toStagePoint(e.clientX, e.clientY).x;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    const x = viewportStage.toStagePoint(e.clientX, e.clientY).x;
    const dx = x - this.lastDragX;
    this.lastDragX = x;
    this.yaw += dx * 0.012;
  };

  private onPointerUp = (): void => {
    this.dragging = false;
  };

  private handleResize(): void {
    if (!this.container || !this.renderer || !this.camera) return;
    const w = Math.max(this.container.clientWidth, 160);
    const h = Math.max(this.container.clientHeight, 160);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  public async loadChampion(heroId: HeroId, skinId?: string): Promise<void> {
    const seq = ++this.loadSeq;
    const reqKey = `${heroId}:${skinId ?? 'classic'}`;
    this.currentKey = reqKey;
    const cfg = getHeroConfig(heroId);
    try {
      const model = await loadHeroModelOnDemand(cfg, { skinId });
      if (seq !== this.loadSeq || !this.modelPivot) {
        disposeObject3D(model.root);
        return;
      }
      this.clearCurrentModel();
      this.loadedModel = model;
      this.modelPivot.add(model.root);
      this.animator = new AnimationController(model, cfg.animationMap);
      this.animator.playLoop('idle');
      this.animator.update(0.016);

      // Dynamically fit camera to full head-to-toe champion height so tall models never clip at top
      model.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model.root);
      if (isFinite(box.min.y) && isFinite(box.max.y)) {
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        model.root.position.x -= center.x;
        model.root.position.z -= center.z;
        model.root.position.y -= box.min.y - 0.02;
        const h = Math.max(1.6, size.y);
        const lookY = h * 0.52;
        if (this.camera) {
          const vFovRad = (this.camera.fov * Math.PI) / 180;
          const dist = Math.max(4.4, (h * 0.68) / Math.tan(vFovRad * 0.5));
          this.camera.position.set(0, lookY + h * 0.14, dist);
          this.camera.lookAt(0, lookY, 0);
        }
      }
      this.animator.playOnce('spellQ', 0.85, 1.0);
      this.yaw = 0.25;
    } catch {
      // Non-fatal fallback; splash backdrop remains visible behind stage
    }
  }

  private clearCurrentModel(): void {
    if (this.animator) {
      this.animator.dispose();
      this.animator = null;
    }
    if (this.loadedModel && this.modelPivot) {
      this.modelPivot.remove(this.loadedModel.root);
      disposeObject3D(this.loadedModel.root);
      this.loadedModel = null;
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.prevTime) / 1000));
    this.prevTime = now;

    if (!this.dragging) {
      this.yaw += dt * 0.32;
    }
    if (this.modelPivot) {
      this.modelPivot.rotation.y = this.yaw;
    }
    if (this.pedestal) {
      this.pedestal.rotation.y -= dt * 0.24;
    }
    this.animator?.update(dt);
    if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  };

  public unmount(): void {
    this.loadSeq++;
    this.currentKey = '';
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.ro?.disconnect();
    this.ro = null;
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.clearCurrentModel();
    if (this.scene) {
      disposeObject3D(this.scene);
      this.scene = null;
    }
    if (this.renderer) {
      this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer.domElement.remove();
      this.renderer = null;
    }
    this.camera = null;
    this.pedestal = null;
    this.modelPivot = null;
    this.container = null;
  }
}
