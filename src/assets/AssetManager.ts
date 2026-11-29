import { TENCENT_CDN_BASE } from '../config/constants';
import type { HeroConfig, SkillSlot } from '../types/hero';
import type { ItemConfig } from '../types/game';
import {
  getProceduralHeroIcon,
  getProceduralItemIcon,
  getProceduralSkillIcon,
} from '../ui/ProceduralIcons';
import { dataDragonService } from './DataDragonService';

const DDRAGON_LOADING_BASE = 'https://ddragon.leagueoflegends.com/cdn/img/champion/loading';

interface InlineAssetsBag {
  ui?: Record<string, string>;
  lolModels?: Record<string, { lmeshGzB64: string; lanimB64: string; texDataUrl: string }>;
}

function getInlineUi(relPath: string): string | null {
  const bag = (window as unknown as { __INLINE_ASSETS__?: InlineAssetsBag }).__INLINE_ASSETS__;
  if (!bag?.ui) return null;
  const norm = relPath.replace(/^\.\//, '');
  return bag.ui[relPath] ?? bag.ui[norm] ?? null;
}

let localManifestFiles = new Set<string>();

/** Loads public/assets/local-manifest.json once so local overrides load first without spamming 404s. */
export async function loadLocalAssetManifest(): Promise<void> {
  if ((window as unknown as { __INLINE_ASSETS__?: InlineAssetsBag }).__INLINE_ASSETS__) return;
  try {
    const res = await fetch('./assets/local-manifest.json');
    if (!res.ok) return;
    const json = (await res.json()) as { files?: string[] };
    if (Array.isArray(json.files)) {
      localManifestFiles = new Set(json.files);
    }
  } catch {
    // Ignore when manifest absent
  }
}

export function isLocalManifestLoaded(): boolean {
  return localManifestFiles.size > 0;
}

export function hasLocalAsset(relPath: string): boolean {
  const norm = relPath.replace(/^\.\//, '');
  return localManifestFiles.has(relPath) || localManifestFiles.has(norm);
}

/**
 * Multi-tier zero-error 2D image binder:
 * Inline official asset -> Local override -> Riot Data Dragon CDN -> Tencent CN CDN -> Procedural SVG.
 */
export function bindImageWithFallback(img: HTMLImageElement, candidates: string[]): void {
  img.referrerPolicy = 'no-referrer';
  let idx = 0;
  const list = candidates.filter((u) => u && u.length > 0);
  if (list.length === 0) return;

  const tryNext = () => {
    if (idx >= list.length) {
      img.onerror = null;
      return;
    }
    const url = list[idx++];
    img.src = url;
  };

  img.onerror = () => {
    tryNext();
  };

  tryNext();
}

export function getHeroAvatarCandidates(hero: HeroConfig): string[] {
  const inlined = getInlineUi(hero.avatarPath);
  if (inlined) return [inlined];
  const out: string[] = [];
  if (hasLocalAsset(hero.avatarPath)) out.push(hero.avatarPath);
  out.push(
    dataDragonService.getChampionAvatarUrl(hero.ddragonId),
    `${TENCENT_CDN_BASE}/champion/${hero.ddragonId}.png`,
    getProceduralHeroIcon(hero),
  );
  return out;
}

export function getHeroSplashCandidates(hero: HeroConfig, skinLoadingId?: string): string[] {
  const sid = skinLoadingId ?? hero.skinLoadingId;
  const localSplash = `./assets/ui/splash/${hero.id}.jpg`;
  const inlined = getInlineUi(localSplash);
  if (inlined) return [inlined];
  const out: string[] = [];
  if (hasLocalAsset(localSplash)) out.push(localSplash);
  out.push(
    `${DDRAGON_LOADING_BASE}/${hero.ddragonId}_0.jpg`,
    dataDragonService.getChampionAvatarUrl(hero.ddragonId),
    `${TENCENT_CDN_BASE}/skinloading/${sid}.jpg`,
    getProceduralHeroIcon(hero),
  );
  return out;
}

export function getSkillIconCandidates(hero: HeroConfig, slot: SkillSlot): string[] {
  const skill = hero.skills[slot];
  const inlined = getInlineUi(skill.localIconPath);
  if (inlined) return [inlined];
  const liveFile = dataDragonService.getCachedSpellFilename(hero.ddragonId, slot);
  const urls: string[] = [];
  if (hasLocalAsset(skill.localIconPath)) urls.push(skill.localIconPath);
  if (liveFile) {
    urls.push(dataDragonService.getSpellIconUrl(liveFile));
  }
  if (skill.ddragonSpellImg && skill.ddragonSpellImg !== liveFile) {
    urls.push(dataDragonService.getSpellIconUrl(skill.ddragonSpellImg));
  }
  urls.push(getProceduralSkillIcon(hero, slot));
  return urls;
}

export function getItemIconCandidates(item: ItemConfig): string[] {
  const inlined = getInlineUi(item.localIconPath);
  if (inlined) return [inlined];
  const out: string[] = [];
  if (hasLocalAsset(item.localIconPath)) out.push(item.localIconPath);
  out.push(
    dataDragonService.getItemIconUrl(item.ddragonItemId),
    `${TENCENT_CDN_BASE}/item/${item.ddragonItemId}.png`,
    getProceduralItemIcon(item.id, item.name),
  );
  return out;
}

export function getPassiveIconCandidates(hero: HeroConfig, ready = false): string[] {
  const out: string[] = [];
  if (ready && (hero.id === 'annie' || hero.id === 'darius')) {
    const readyPath = `./assets/ui/passives/${hero.id}_passive_ready.png`;
    if (hasLocalAsset(readyPath)) out.push(readyPath);
  }
  const basePath = `./assets/ui/passives/${hero.id}_passive.png`;
  if (hasLocalAsset(basePath)) out.push(basePath);
  out.push(basePath, getProceduralHeroIcon(hero));
  return out;
}

export function getRecallIconCandidates(): string[] {
  return ['./assets/ui/skills/recall.png'];
}

export function getAttackIconCandidates(): string[] {
  return ['./assets/ui/skills/attack.png'];
}

export function getWardIconCandidates(): string[] {
  return ['./assets/ui/skills/ward.png'];
}

export function getSummonerIconCandidates(id: 'flash' | 'ignite' | 'heal' | 'smite'): string[] {
  const safeId: 'flash' | 'ignite' | 'heal' | 'smite' =
    id === 'flash' || id === 'ignite' || id === 'heal' || id === 'smite' ? id : 'ignite';
  const local = safeId === 'smite' ? './assets/ui/summoners/smite.png' : `./assets/ui/skills/summoner_${safeId}.png`;
  const ddName =
    safeId === 'flash'
      ? 'SummonerFlash'
      : safeId === 'ignite'
        ? 'SummonerDot'
        : safeId === 'smite'
          ? 'SummonerSmite'
          : 'SummonerHeal';
  return [local, `https://ddragon.leagueoflegends.com/cdn/16.23.1/img/spell/${ddName}.png`];
}

export function prefetchChampionMeta(hero: HeroConfig): void {
  void dataDragonService.fetchChampionSpells(hero.ddragonId);
}
