import type { HeroConfig, SkillSlot } from '../types/hero';

const cache = new Map<string, string>();

function toDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

/** Generate a crisp Hextech-styled SVG fallback portrait for any hero */
export function getProceduralHeroIcon(hero: HeroConfig): string {
  const key = `hero_${hero.id}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const initials = hero.name.slice(0, 2);
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
    <defs>
      <radialGradient id="g_${hero.id}" cx="50%" cy="35%" r="70%">
        <stop offset="0%" stop-color="${hero.accentColor}" stop-opacity="0.9"/>
        <stop offset="55%" stop-color="${hero.secondaryColor}" stop-opacity="0.85"/>
        <stop offset="100%" stop-color="#091428"/>
      </radialGradient>
    </defs>
    <rect width="120" height="120" fill="url(#g_${hero.id})"/>
    <polygon points="60,8 108,34 108,86 60,112 12,86 12,34" fill="none" stroke="#C8AA6E" stroke-width="3" opacity="0.7"/>
    <circle cx="60" cy="46" r="22" fill="#091428" fill-opacity="0.45" stroke="#F0E6D2" stroke-width="2" opacity="0.85"/>
    <text x="60" y="54" text-anchor="middle" fill="#F0E6D2" font-family="sans-serif" font-weight="800" font-size="22">${initials}</text>
    <rect x="14" y="84" width="92" height="22" rx="4" fill="#091428" fill-opacity="0.78" stroke="#C8AA6E" stroke-width="1.2"/>
    <text x="60" y="99" text-anchor="middle" fill="#C8AA6E" font-family="sans-serif" font-weight="700" font-size="12">${hero.role}</text>
  </svg>`;

  const uri = toDataUri(svg);
  cache.set(key, uri);
  return uri;
}

/** Generate a crisp Hextech-styled SVG fallback icon for any Q/W/E/R skill */
export function getProceduralSkillIcon(hero: HeroConfig, slot: SkillSlot): string {
  const key = `skill_${hero.id}_${slot}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const skill = hero.skills[slot];
  const color = `#${skill.vfxColor.toString(16).padStart(6, '0')}`;
  let emblem = '';

  switch (skill.indicatorType) {
    case 'line':
      emblem = `<path d="M18 68 L62 24 M62 24 L42 24 M62 24 L62 44" stroke="#F0E6D2" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
      break;
    case 'cone':
      emblem = `<path d="M22 66 L36 18 A48 48 0 0 1 70 52 Z" fill="#F0E6D2" fill-opacity="0.28" stroke="#F0E6D2" stroke-width="4"/>`;
      break;
    case 'circle':
      emblem = `<circle cx="44" cy="44" r="22" fill="none" stroke="#F0E6D2" stroke-width="4" stroke-dasharray="7 4"/><circle cx="44" cy="44" r="9" fill="#F0E6D2"/>`;
      break;
    default:
      emblem = `<polygon points="44,16 68,44 44,72 20,44" fill="#F0E6D2" fill-opacity="0.22" stroke="#F0E6D2" stroke-width="4"/>`;
      break;
  }

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88">
    <defs>
      <radialGradient id="s_${key}" cx="50%" cy="40%" r="68%">
        <stop offset="0%" stop-color="${color}" stop-opacity="0.95"/>
        <stop offset="100%" stop-color="#0A1428"/>
      </radialGradient>
    </defs>
    <rect width="88" height="88" rx="12" fill="url(#s_${key})"/>
    <rect x="3" y="3" width="82" height="82" rx="10" fill="none" stroke="#C8AA6E" stroke-width="2.5"/>
    ${emblem}
    <rect x="58" y="58" width="24" height="22" rx="5" fill="#091428" fill-opacity="0.88" stroke="#C8AA6E" stroke-width="1.5"/>
    <text x="70" y="74" text-anchor="middle" fill="#F0E6D2" font-family="sans-serif" font-weight="800" font-size="14">${slot}</text>
  </svg>`;

  const uri = toDataUri(svg);
  cache.set(key, uri);
  return uri;
}

/** Generate a Hextech-styled SVG fallback icon for shop items */
export function getProceduralItemIcon(itemId: string, label: string): string {
  const key = `item_${itemId}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const ch = label.slice(0, 2);
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="i_${itemId}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1E3A5F"/>
        <stop offset="100%" stop-color="#091428"/>
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="8" fill="url(#i_${itemId})"/>
    <rect x="2" y="2" width="60" height="60" rx="7" fill="none" stroke="#C8AA6E" stroke-width="2.5"/>
    <polygon points="32,10 52,32 32,54 12,32" fill="#C8AA6E" fill-opacity="0.18" stroke="#C8AA6E" stroke-width="1.5"/>
    <text x="32" y="37" text-anchor="middle" fill="#F0E6D2" font-family="sans-serif" font-weight="800" font-size="14">${ch}</text>
  </svg>`;

  const uri = toDataUri(svg);
  cache.set(key, uri);
  return uri;
}
