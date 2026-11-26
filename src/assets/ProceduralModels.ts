import * as THREE from 'three';
import {
  BLUE_FOUNTAIN_POS,
  LANE_DIR,
  LANE_HALF_LENGTH,
  LANE_HALF_WIDTH,
  LANE_PERP,
  RED_FOUNTAIN_POS,
  laneToWorld,
} from '../config/constants';
import type { HeroConfig } from '../types/hero';
import type { Team } from '../types/combat';
import type { MapTheme } from '../types/game';

export interface ProceduralRigRefs {
  root: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  weapon?: THREE.Object3D;
  extraGlow?: THREE.Object3D;
}

function makeMat(
  color: THREE.ColorRepresentation,
  opts?: { roughness?: number; metalness?: number; emissive?: THREE.ColorRepresentation; emissiveIntensity?: number; transparent?: boolean; opacity?: number },
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts?.roughness ?? 0.65,
    metalness: opts?.metalness ?? 0.22,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
  });
}

function enableShadows(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

/**
 * Generates an articulated, unmistakably recognizable procedural 3D champion rig
 * with hero-specific silhouette, armor, cape, and weapon when .glb/.lmesh is absent.
 */
export function createProceduralHeroRig(hero: HeroConfig): ProceduralRigRefs {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const primary = new THREE.Color(hero.accentColor);
  const secondary = new THREE.Color(hero.secondaryColor);
  const skinMat = makeMat(0xe7c2a3, { roughness: 0.78, metalness: 0.04 });
  const armorMat = makeMat(primary, { roughness: 0.45, metalness: 0.45 });
  const clothMat = makeMat(secondary, { roughness: 0.72, metalness: 0.12 });
  const darkMetal = makeMat(0x1f2937, { roughness: 0.4, metalness: 0.68 });
  const goldTrim = makeMat(0xc8aa6e, { roughness: 0.32, metalness: 0.78 });

  const hScale = hero.targetHeight / 1.95;

  // Legs
  const legGeo = new THREE.CapsuleGeometry(0.11, 0.42, 4, 8);
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.16, 0.56, 0);
  const leftLegMesh = new THREE.Mesh(legGeo, darkMetal);
  leftLegMesh.position.y = -0.25;
  leftLeg.add(leftLegMesh);
  body.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.16, 0.56, 0);
  const rightLegMesh = new THREE.Mesh(legGeo, darkMetal);
  rightLegMesh.position.y = -0.25;
  rightLeg.add(rightLegMesh);
  body.add(rightLeg);

  // Torso
  const torsoRadius = hero.id === 'garen' || hero.id === 'darius' ? 0.34 : 0.25;
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(torsoRadius, torsoRadius * 0.78, 0.72, 10),
    armorMat,
  );
  torso.position.y = 0.96;
  body.add(torso);

  // Belt / waist trim
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(torsoRadius * 0.84, torsoRadius * 0.84, 0.12, 10),
    goldTrim,
  );
  belt.position.y = 0.64;
  body.add(belt);

  // Pauldrons for heavy fighters
  if (hero.id === 'garen' || hero.id === 'darius' || hero.id === 'zed' || hero.id === 'riven') {
    const pauldronGeo = new THREE.SphereGeometry(hero.id === 'garen' ? 0.24 : 0.17, 10, 8);
    const pL = new THREE.Mesh(pauldronGeo, hero.id === 'garen' ? goldTrim : armorMat);
    pL.position.set(-torsoRadius - 0.08, 1.24, 0);
    const pR = new THREE.Mesh(pauldronGeo, hero.id === 'garen' ? goldTrim : armorMat);
    pR.position.set(torsoRadius + 0.08, 1.24, 0);
    body.add(pL, pR);
  }

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), skinMat);
  head.position.y = 1.54;
  body.add(head);

  // Hero-specific headgear / hair / cape
  if (hero.id === 'yasuo') {
    const ponytail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.58, 7), darkMetal);
    ponytail.position.set(0, 1.55, -0.24);
    ponytail.rotation.x = -0.9;
    body.add(ponytail);
    const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.62, 0.07), clothMat);
    scarf.position.set(0, 1.0, -0.28);
    scarf.rotation.x = 0.25;
    body.add(scarf);
  } else if (hero.id === 'lee_sin') {
    const blindfold = new THREE.Mesh(
      new THREE.CylinderGeometry(0.225, 0.225, 0.09, 12),
      makeMat(0xdc2626),
    );
    blindfold.position.y = 1.56;
    body.add(blindfold);
  } else if (hero.id === 'zed') {
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.23, 10, 8), darkMetal);
    helm.position.y = 1.56;
    const eyeGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.05, 0.08),
      makeMat(0xef4444, { emissive: 0xef4444, emissiveIntensity: 1.5 }),
    );
    eyeGlow.position.set(0, 1.56, 0.2);
    body.add(helm, eyeGlow);
  } else if (hero.id === 'vayne') {
    const cape = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.05, 8, 1, true), makeMat(0x7f1d1d));
    cape.position.set(0, 0.84, -0.18);
    cape.rotation.x = 0.16;
    body.add(cape);
    const shades = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.06, 0.06),
      makeMat(0xdc2626, { emissive: 0x991b1b, emissiveIntensity: 0.8 }),
    );
    shades.position.set(0, 1.56, 0.2);
    body.add(shades);
  } else if (hero.id === 'lux' || hero.id === 'ezreal' || hero.id === 'riven') {
    const hairColor = hero.id === 'riven' ? 0xe2e8f0 : 0xfde047;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.225, 10, 8), makeMat(hairColor));
    hair.position.set(0, 1.6, -0.04);
    body.add(hair);
  } else if (hero.id === 'annie') {
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.23, 10, 8), makeMat(0xe11d48));
    hood.position.set(0, 1.58, -0.03);
    const earL = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 6), makeMat(0xf43f5e));
    earL.position.set(-0.15, 1.8, 0);
    const earR = earL.clone();
    earR.position.x = 0.15;
    body.add(hood, earL, earR);
  }

  // Arms
  const armGeo = new THREE.CapsuleGeometry(0.09, 0.42, 4, 8);
  const leftArm = new THREE.Group();
  leftArm.position.set(-torsoRadius - 0.1, 1.22, 0);
  const leftArmMesh = new THREE.Mesh(armGeo, clothMat);
  leftArmMesh.position.y = -0.22;
  leftArm.add(leftArmMesh);
  body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(torsoRadius + 0.1, 1.22, 0);
  const rightArmMesh = new THREE.Mesh(armGeo, clothMat);
  rightArmMesh.position.y = -0.22;
  rightArm.add(rightArmMesh);
  body.add(rightArm);

  // Signature hero weapon attached to rightArm (or both arms)
  let weapon: THREE.Object3D | undefined;
  let extraGlow: THREE.Object3D | undefined;

  switch (hero.id) {
    case 'yasuo': {
      const katana = new THREE.Group();
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 1.45, 0.08),
        makeMat(0xe0f2fe, { metalness: 0.9, roughness: 0.18, emissive: 0x38bdf8, emissiveIntensity: 0.25 }),
      );
      blade.position.y = 0.72;
      const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 8), goldTrim);
      katana.add(blade, guard);
      katana.position.set(0, -0.42, 0.18);
      katana.rotation.x = Math.PI * 0.42;
      rightArm.add(katana);
      weapon = katana;
      break;
    }
    case 'garen': {
      const sword = new THREE.Group();
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 1.55, 0.06),
        makeMat(0xdbeafe, { metalness: 0.88, roughness: 0.22 }),
      );
      blade.position.y = 0.8;
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.14), goldTrim);
      sword.add(blade, cross);
      sword.position.set(0, -0.4, 0.2);
      sword.rotation.x = Math.PI * 0.36;
      rightArm.add(sword);
      weapon = sword;
      break;
    }
    case 'darius': {
      const axe = new THREE.Group();
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.85, 8), darkMetal);
      handle.position.y = 0.65;
      const axeHead = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.48, 0.08),
        makeMat(0x991b1b, { metalness: 0.8, roughness: 0.28, emissive: 0x7f1d1d, emissiveIntensity: 0.35 }),
      );
      axeHead.position.set(0, 1.38, 0);
      axe.add(handle, axeHead);
      axe.position.set(0, -0.4, 0.2);
      axe.rotation.x = Math.PI * 0.35;
      rightArm.add(axe);
      weapon = axe;
      break;
    }
    case 'riven': {
      const runeBlade = new THREE.Group();
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 1.25, 0.07),
        makeMat(0x6ee7b7, { metalness: 0.72, roughness: 0.22, emissive: 0x10b981, emissiveIntensity: 0.55 }),
      );
      blade.position.y = 0.65;
      runeBlade.add(blade);
      runeBlade.position.set(0, -0.42, 0.18);
      runeBlade.rotation.x = Math.PI * 0.4;
      rightArm.add(runeBlade);
      weapon = runeBlade;
      extraGlow = blade;
      break;
    }
    case 'lux': {
      const staff = new THREE.Group();
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.75, 8), goldTrim);
      rod.position.y = 0.55;
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18, 0),
        makeMat(0xfef08a, { emissive: 0xfde047, emissiveIntensity: 1.4 }),
      );
      orb.position.y = 1.45;
      staff.add(rod, orb);
      staff.position.set(0, -0.4, 0.16);
      staff.rotation.x = Math.PI * 0.22;
      rightArm.add(staff);
      weapon = staff;
      break;
    }
    case 'annie': {
      const fireOrb = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 10, 10),
        makeMat(0xf97316, { emissive: 0xea580c, emissiveIntensity: 1.5 }),
      );
      fireOrb.position.set(0, -0.45, 0.22);
      rightArm.add(fireOrb);
      weapon = fireOrb;
      break;
    }
    case 'ezreal': {
      const gauntlet = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.34, 0.22),
        makeMat(0xfacc15, { emissive: 0x38bdf8, emissiveIntensity: 1.1, metalness: 0.7 }),
      );
      gauntlet.position.set(0, -0.35, 0.05);
      leftArm.add(gauntlet);
      weapon = gauntlet;
      break;
    }
    case 'zed': {
      const clawGeo = new THREE.BoxGeometry(0.06, 0.68, 0.14);
      const clawMat = makeMat(0xe2e8f0, { metalness: 0.9, roughness: 0.15, emissive: 0xdc2626, emissiveIntensity: 0.35 });
      const cR = new THREE.Mesh(clawGeo, clawMat);
      cR.position.set(0, -0.48, 0.26);
      cR.rotation.x = Math.PI * 0.45;
      const cL = cR.clone();
      rightArm.add(cR);
      leftArm.add(cL);
      weapon = cR;
      break;
    }
    case 'vayne': {
      const bow = new THREE.Group();
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.48), darkMetal);
      const limbs = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.08), goldTrim);
      limbs.position.z = 0.2;
      bow.add(stock, limbs);
      bow.position.set(0, -0.4, 0.24);
      rightArm.add(bow);
      weapon = bow;
      break;
    }
    case 'lee_sin': {
      const fistGlow = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 8, 8),
        makeMat(0xf59e0b, { emissive: 0xd97706, emissiveIntensity: 0.9 }),
      );
      fistGlow.position.set(0, -0.44, 0.06);
      const fistL = fistGlow.clone();
      rightArm.add(fistGlow);
      leftArm.add(fistL);
      weapon = fistGlow;
      break;
    }
  }

  // Ground team/hero aura disc
  const baseDisc = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.72, 24),
    new THREE.MeshBasicMaterial({
      color: primary,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
    }),
  );
  baseDisc.rotation.x = -Math.PI / 2;
  baseDisc.position.y = 0.04;
  root.add(baseDisc);

  body.scale.setScalar(hScale);
  enableShadows(root);

  return { root, body, leftArm, rightArm, leftLeg, rightLeg, weapon, extraGlow };
}

/** Creates a 3D Tibbers flaming bear summon for Annie's R */
export function createTibbersModel(): THREE.Group {
  const g = new THREE.Group();
  const fur = makeMat(0x5c2c16, { roughness: 0.85, emissive: 0x7c2d12, emissiveIntensity: 0.45 });
  const flame = makeMat(0xf97316, { emissive: 0xea580c, emissiveIntensity: 1.4 });

  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), fur);
  torso.scale.set(1.05, 1.2, 0.95);
  torso.position.y = 0.95;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.44, 12, 10), fur);
  head.position.set(0, 1.72, 0.14);

  const earL = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), fur);
  earL.position.set(-0.32, 2.08, 0.08);
  const earR = earL.clone();
  earR.position.x = 0.32;

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), flame);
  eyeL.position.set(-0.15, 1.78, 0.5);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.15;

  const armGeo = new THREE.CapsuleGeometry(0.2, 0.55, 4, 8);
  const armL = new THREE.Mesh(armGeo, fur);
  armL.position.set(-0.78, 1.05, 0.18);
  armL.rotation.z = 0.25;
  const armR = new THREE.Mesh(armGeo, fur);
  armR.position.set(0.78, 1.05, 0.18);
  armR.rotation.z = -0.25;

  const aura = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.35, 24),
    new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide, transparent: true, opacity: 0.55 }),
  );
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.05;

  g.add(torso, head, earL, earR, eyeL, eyeR, armL, armR, aura);
  enableShadows(g);
  return g;
}

/** Creates a shadowy silhouette clone for Zed's W / R */
export function createZedShadowModel(): THREE.Group {
  const g = new THREE.Group();
  const shadowMat = makeMat(0x0f172a, {
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.82,
    roughness: 0.4,
  });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.18, 1.15, 10), shadowMat);
  body.position.y = 0.72;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), shadowMat);
  head.position.y = 1.48;
  const eye = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.05, 0.08),
    makeMat(0xef4444, { emissive: 0xef4444, emissiveIntensity: 2.0 }),
  );
  eye.position.set(0, 1.5, 0.2);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.82, 24),
    new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.7 }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;

  g.add(body, head, eye, ring);
  return g;
}

/** Creates ornate Summoner's Rift Order (Blue) or Chaos (Red) Tier-1 Turret */
export function createTurretModel(team: Team): { root: THREE.Group; crystal: THREE.Mesh } {
  const root = new THREE.Group();
  const isBlue = team === 'blue';
  const accent = isBlue ? 0x38bdf8 : 0xef4444;
  const stoneMain = isBlue ? 0x5c6b7a : 0x52393d;
  const stoneDark = isBlue ? 0x364152 : 0x382024;

  const baseStep1 = new THREE.Mesh(
    new THREE.CylinderGeometry(1.75, 2.15, 0.55, 8),
    makeMat(stoneDark, { roughness: 0.85, metalness: 0.15 }),
  );
  baseStep1.position.y = 0.27;

  const baseStep2 = new THREE.Mesh(
    new THREE.CylinderGeometry(1.38, 1.7, 0.65, 8),
    makeMat(stoneMain, { roughness: 0.78, metalness: 0.18 }),
  );
  baseStep2.position.y = 0.82;

  const goldRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.42, 0.09, 8, 24),
    makeMat(0xc8aa6e, { roughness: 0.35, metalness: 0.78 }),
  );
  goldRing.rotation.x = Math.PI / 2;
  goldRing.position.y = 1.15;

  const pillar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.86, 1.24, 2.75, 8),
    makeMat(stoneMain, { roughness: 0.74, metalness: 0.22 }),
  );
  pillar.position.y = 2.48;

  // 4 vertical golden ribs along the turret shaft
  const ribMat = makeMat(0xc8aa6e, { roughness: 0.38, metalness: 0.72 });
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.55, 0.24), ribMat);
    rib.position.set(Math.cos(ang) * 0.96, 2.45, Math.sin(ang) * 0.96);
    rib.rotation.y = -ang;
    root.add(rib);
  }

  const crown = new THREE.Mesh(
    new THREE.CylinderGeometry(1.36, 0.88, 0.7, 8),
    makeMat(0x8c7040, { roughness: 0.42, metalness: 0.65 }),
  );
  crown.position.y = 4.05;

  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.76, 0),
    makeMat(accent, { emissive: accent, emissiveIntensity: 1.65, roughness: 0.12, metalness: 0.25 }),
  );
  crystal.position.y = 5.25;

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.06, 8, 24),
    makeMat(accent, { emissive: accent, emissiveIntensity: 1.3 }),
  );
  halo.rotation.x = Math.PI * 0.42;
  halo.position.y = 5.2;

  root.add(baseStep1, baseStep2, goldRing, pillar, crown, crystal, halo);
  enableShadows(root);
  return { root, crystal };
}

/** Creates Melee or Caster Minion */
export function createMinionModel(team: Team, isCaster: boolean): THREE.Group {
  const g = new THREE.Group();
  const isBlue = team === 'blue';
  const cloakColor = isBlue ? 0x2563eb : 0xdc2626;
  const trimColor = isBlue ? 0x93c5fd : 0xfca5a5;

  const cloak = new THREE.Mesh(
    new THREE.ConeGeometry(isCaster ? 0.36 : 0.42, isCaster ? 1.05 : 0.95, 8),
    makeMat(cloakColor, { roughness: 0.7 }),
  );
  cloak.position.y = 0.52;

  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), makeMat(0x1e293b));
  hood.position.y = 1.02;

  const eyes = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.06, 0.08),
    makeMat(0xfef08a, { emissive: 0xfde047, emissiveIntensity: 1.5 }),
  );
  eyes.position.set(0, 1.02, 0.2);

  if (isCaster) {
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), makeMat(0x785a28));
    staff.position.set(0.32, 0.7, 0.12);
    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 6, 6),
      makeMat(trimColor, { emissive: cloakColor, emissiveIntensity: 1.4 }),
    );
    tip.position.set(0.32, 1.32, 0.12);
    g.add(staff, tip);
  } else {
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.55, 0.44), makeMat(trimColor, { metalness: 0.6 }));
    shield.position.set(-0.38, 0.62, 0.15);
    const axe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.22), makeMat(0xe2e8f0, { metalness: 0.8 }));
    axe.position.set(0.38, 0.65, 0.2);
    g.add(shield, axe);
  }

  g.add(cloak, hood, eyes);
  enableShadows(g);
  return g;
}

/** Creates rich painterly Summoner's Rift grass / ARAM frost stone texture */
function createRiftGroundTexture(theme: MapTheme): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  if (theme === 'aram') {
    ctx.fillStyle = '#1b2d42';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 64) {
      for (let x = 0; x < size; x += 64) {
        const v = ((x * 13 + y * 29) % 18) - 9;
        ctx.fillStyle = `rgb(${32 + v}, ${54 + v}, ${76 + v})`;
        ctx.fillRect(x + 2, y + 2, 60, 60);
      }
    }
  } else {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#2a4431');
    grad.addColorStop(0.5, '#243a2b');
    grad.addColorStop(1, '#2d4935');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    // Painterly Rift grass brush strokes
    for (let i = 0; i < 1600; i++) {
      const x = (i * 97) % size;
      const y = (i * 151) % size;
      const w = 10 + (i % 24);
      const h = 4 + (i % 10);
      ctx.fillStyle =
        i % 3 === 0
          ? 'rgba(72, 114, 76, 0.28)'
          : i % 3 === 1
            ? 'rgba(30, 52, 36, 0.34)'
            : 'rgba(98, 128, 82, 0.18)';
      ctx.fillRect(x, y, w, h);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Painterly Summoner's Rift worn sandstone/cobble Mid-Lane road texture */
function createMidRoadTexture(theme: MapTheme): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const isAram = theme === 'aram';
  ctx.fillStyle = isAram ? '#344e69' : '#6c6554';
  ctx.fillRect(0, 0, w, h);

  // Subtle dirt/moss vignette along road borders
  const borderGrad = ctx.createLinearGradient(0, 0, w, 0);
  borderGrad.addColorStop(0, isAram ? 'rgba(20,38,56,0.8)' : 'rgba(42,64,45,0.85)');
  borderGrad.addColorStop(0.12, 'rgba(0,0,0,0)');
  borderGrad.addColorStop(0.88, 'rgba(0,0,0,0)');
  borderGrad.addColorStop(1, isAram ? 'rgba(20,38,56,0.8)' : 'rgba(42,64,45,0.85)');
  ctx.fillStyle = borderGrad;
  ctx.fillRect(0, 0, w, h);

  // Carved stone slabs
  for (let row = 0; row < 20; row++) {
    const y = row * 52;
    const cols = 4;
    const offset = (row % 2) * 32;
    for (let col = -1; col <= cols; col++) {
      const x = col * 124 + offset;
      const shade = ((row * 17 + col * 31) % 16) - 8;
      ctx.fillStyle = isAram
        ? `rgba(${68 + shade}, ${96 + shade}, ${124 + shade}, 0.55)`
        : `rgba(${124 + shade}, ${114 + shade}, ${94 + shade}, 0.58)`;
      ctx.fillRect(x + 4, y + 4, 116, 44);
      ctx.strokeStyle = 'rgba(28, 25, 20, 0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 4, y + 4, 116, 44);
    }
  }

  // Classic golden Rift stone trim lines
  ctx.strokeStyle = isAram ? 'rgba(125,211,252,0.45)' : 'rgba(200,170,110,0.45)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(58, 0);
  ctx.lineTo(58, h);
  ctx.moveTo(w - 58, 0);
  ctx.lineTo(w - 58, h);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a richly sculpted Summoner's Rift Mid Lane (or Howling Abyss ARAM bridge theme)
 * aligned with our diagonal 45° LANE_DIR / LANE_PERP arena constants.
 */
export function createProceduralMidMap(theme: MapTheme = 'mid'): THREE.Group {
  const group = new THREE.Group();
  const isAram = theme === 'aram';

  // Wide outer forest/chasm floor
  const groundTex = createRiftGroundTexture(theme);
  const outerGround = new THREE.Mesh(
    new THREE.PlaneGeometry(150, 150),
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.receiveShadow = true;
  group.add(outerGround);

  // Diagonal Mid Lane paved stone road with painterly stone slab texture
  const laneYaw = Math.atan2(LANE_DIR.x, LANE_DIR.z);
  const laneGroup = new THREE.Group();
  laneGroup.rotation.y = laneYaw;
  group.add(laneGroup);

  const roadTex = createMidRoadTexture(theme);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(LANE_HALF_WIDTH * 1.98, LANE_HALF_LENGTH * 2.15),
    new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.86,
      metalness: 0.08,
    }),
  );
  road.rotation.x = -Math.PI / 2;
  road.position.y = 0.02;
  road.receiveShadow = true;
  laneGroup.add(road);

  // River crossing with sandy banks + translucent glowing blue water
  const bankMat = makeMat(isAram ? 0x334e68 : 0x5f5a47, { roughness: 0.9 });
  const bank = new THREE.Mesh(new THREE.PlaneGeometry(92, 8.2), bankMat);
  bank.rotation.x = -Math.PI / 2;
  bank.position.set(0, 0.012, 0);
  laneGroup.add(bank);

  const river = new THREE.Mesh(
    new THREE.PlaneGeometry(92, 5.8),
    makeMat(isAram ? 0x0c4a6e : 0x155e75, {
      roughness: 0.16,
      metalness: 0.35,
      emissive: isAram ? 0x0369a1 : 0x0e7490,
      emissiveIntensity: 0.32,
      transparent: true,
      opacity: 0.88,
    }),
  );
  river.rotation.x = -Math.PI / 2;
  river.position.set(0, 0.026, 0);
  laneGroup.add(river);

  // Carved Summoner's Rift center rune medallion
  const crestOuter = new THREE.Mesh(
    new THREE.RingGeometry(2.6, 3.1, 36),
    new THREE.MeshBasicMaterial({
      color: isAram ? 0x7dd3fc : 0xc8aa6e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.5,
    }),
  );
  crestOuter.rotation.x = -Math.PI / 2;
  crestOuter.position.set(0, 0.055, 0);
  const crestInner = new THREE.Mesh(
    new THREE.RingGeometry(1.1, 1.4, 6),
    new THREE.MeshBasicMaterial({
      color: isAram ? 0xbae6fd : 0xf0e6d2,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
    }),
  );
  crestInner.rotation.x = -Math.PI / 2;
  crestInner.position.set(0, 0.056, 0);
  laneGroup.add(crestOuter, crestInner);

  // Sculpted natural Summoner's Rift rocky cliffs + trees + river brush along +/- LANE_HALF_WIDTH
  const rockMat = makeMat(isAram ? 0x2b435c : 0x4b504c, { roughness: 0.92, metalness: 0.08 });
  const mossCapMat = makeMat(isAram ? 0x486581 : 0x2d4d32, { roughness: 0.88, metalness: 0.04 });
  const trimMat = makeMat(isAram ? 0x627d98 : 0x856a38, { roughness: 0.45, metalness: 0.52 });
  const bushMat = makeMat(isAram ? 0x1d4ed8 : 0x1e6b38, { roughness: 0.88, metalness: 0.02 });
  const treeMat = makeMat(isAram ? 0x1e3a5f : 0x1a4d2c, { roughness: 0.9 });
  const trunkMat = makeMat(0x4a3525, { roughness: 0.92 });

  for (const side of [-1, 1]) {
    // Organic overlapping rock cliff segments flanking mid lane (matches Vayne E wall-stun!)
    for (const segZ of [-29, -23, -17, -11.5, -7, 7, 11.5, 17, 23, 29]) {
      const h = 2.0 + ((Math.abs(segZ) * 7) % 14) * 0.1;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(2.6, 0), rockMat);
      rock.scale.set(0.85, h / 2.2, 1.55);
      rock.position.set(side * (LANE_HALF_WIDTH + 1.55), h * 0.45, segZ);
      rock.rotation.y = (segZ * 0.37) % Math.PI;
      rock.castShadow = true;
      rock.receiveShadow = true;
      laneGroup.add(rock);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, 0.45, 7), mossCapMat);
      cap.scale.set(0.85, 1, 1.5);
      cap.position.set(side * (LANE_HALF_WIDTH + 1.65), h * 0.92, segZ);
      laneGroup.add(cap);
    }

    // Lush Rift pine trees perched outside the cliff walls
    for (const tz of [-26, -19, -13, 13, 19, 26]) {
      const tx = side * (LANE_HALF_WIDTH + 4.4);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.5, 6), trunkMat);
      trunk.position.set(tx, 0.75, tz);
      const foliage1 = new THREE.Mesh(new THREE.ConeGeometry(1.6, 2.8, 7), treeMat);
      foliage1.position.set(tx, 2.5, tz);
      const foliage2 = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.2, 7), bushMat);
      foliage2.position.set(tx, 3.8, tz);
      foliage1.castShadow = true;
      laneGroup.add(trunk, foliage1, foliage2);
    }

    // River-side mid-lane brush clusters (classic LoL curved mid bushes!)
    for (let k = -2; k <= 2; k++) {
      const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), bushMat);
      bush.position.set(side * (LANE_HALF_WIDTH - 0.55), 0.52, k * 1.05);
      bush.scale.set(1.05, 0.9, 1.15);
      bush.castShadow = true;
      laneGroup.add(bush);
    }

    // Ornate glowing Rift rune torches along the lane
    for (const pz of [-24, -10.5, 10.5, 24]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.52, 3.1, 8), rockMat);
      col.position.set(side * (LANE_HALF_WIDTH + 0.45), 1.55, pz);
      col.castShadow = true;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 6, 12), trimMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(side * (LANE_HALF_WIDTH + 0.45), 3.0, pz);
      const gemColor = pz < 0 ? 0x38bdf8 : 0xef4444;
      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        makeMat(gemColor, { emissive: gemColor, emissiveIntensity: 1.5 }),
      );
      gem.position.set(side * (LANE_HALF_WIDTH + 0.45), 3.55, pz);
      laneGroup.add(col, ring, gem);
    }
  }

  // Blue & Red Fountain Heal Platforms
  const makeFountain = (pos: THREE.Vector3, color: number) => {
    const pad = new THREE.Group();
    pad.position.copy(pos);
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 4.7, 0.25, 24),
      makeMat(0x283546, { roughness: 0.65, metalness: 0.35 }),
    );
    disc.position.y = 0.12;
    const glowRing = new THREE.Mesh(
      new THREE.RingGeometry(3.2, 3.85, 32),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.78 }),
    );
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = 0.28;
    const obelisk = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.15, 0),
      makeMat(color, { emissive: color, emissiveIntensity: 1.25, roughness: 0.2 }),
    );
    const backOffset = LANE_DIR.clone().multiplyScalar(color === 0x38bdf8 ? -3.4 : 3.4);
    obelisk.position.set(backOffset.x, 2.4, backOffset.z);
    pad.add(disc, glowRing, obelisk);
    return pad;
  };

  group.add(makeFountain(BLUE_FOUNTAIN_POS, 0x38bdf8));
  group.add(makeFountain(RED_FOUNTAIN_POS, 0xef4444));

  void LANE_PERP;
  void laneToWorld;

  return group;
}
