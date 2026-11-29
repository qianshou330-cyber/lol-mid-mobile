import type { RoleSlotId } from '../types/game';

export type RoleEmblemVariant = 'white' | 'gold' | 'bronze' | 'muted' | 'active';

interface RoleEmblemGeometry {
  /** Primary solid silhouette paths (rendered inside viewBox 0 0 40 40) */
  paths: Array<{ d: string; fillRule?: 'evenodd'; clipRule?: 'evenodd' }>;
  /** Secondary upper-bevel facet paths used by 3D-shaded bronze/gold/active variants */
  highlights: string[];
}

const ROLE_EMBLEM_GEOM: Record<RoleSlotId, RoleEmblemGeometry> = {
  // Baron Lane (Top): Horned Baron crest with wide sweeping upper horns, inner cutouts & pointed lower spire (IMG_9443 / IMG_9453)
  top: {
    paths: [
      {
        d: 'M20 7.2L23.2 13.8L29.6 6.8C32.4 10.6 34.2 15.2 33.4 20.4C32.8 23.6 31.1 26.2 28.4 28.0L29.8 21.8L25.5 23.8L23.8 27.6L20 34.6L16.2 27.6L14.5 23.8L10.2 21.8L11.6 28.0C8.9 26.2 7.2 23.6 6.6 20.4C5.8 15.2 7.6 10.6 10.4 6.8L16.8 13.8L20 7.2ZM13.6 17.8L17.4 19.6L15.4 22.0L12.6 20.4L13.6 17.8ZM26.4 17.8L27.4 20.4L24.6 22.0L22.6 19.6L26.4 17.8Z',
        fillRule: 'evenodd',
        clipRule: 'evenodd',
      },
    ],
    highlights: [
      'M20 7.8L22.5 13.6L20 19.2L17.5 13.6L20 7.8Z',
      'M10.4 7.6L16.2 14.0L13.0 16.4C10.2 14.2 9.4 10.8 10.4 7.6Z',
      'M29.6 7.6C30.6 10.8 29.8 14.2 27.0 16.4L23.8 14.0L29.6 7.6Z',
    ],
  },
  // Jungle (Roam): Three sweeping curved wild-grass / claw blades rising upward-right (IMG_9443 / IMG_9453)
  roam: {
    paths: [
      { d: 'M18.6 32.8C15.6 24.4 17.0 13.8 21.8 6.4C22.3 13.2 22.8 22.4 21.8 32.8H18.6Z' },
      { d: 'M15.8 32.2C11.4 26.2 8.2 19.8 8.8 12.6C12.8 16.6 15.4 23.4 17.8 32.2H15.8Z' },
      { d: 'M24.2 32.2C26.4 23.4 28.4 16.8 32.0 12.2C32.4 19.4 29.2 26.2 25.4 32.2H24.2Z' },
    ],
    highlights: [
      'M21.6 7.4C20.2 13.8 19.2 22.0 20.1 30.8C18.2 23.8 18.0 14.6 21.6 7.4Z',
      'M9.4 13.8C12.2 17.4 14.2 22.6 16.0 29.4C12.8 24.4 10.0 19.4 9.4 13.8Z',
    ],
  },
  // Mid Lane: Tall faceted central diamond spear flanked by swept wing shards (IMG_9443 / IMG_9453)
  mid: {
    paths: [
      { d: 'M20 5.5L25.4 20.0L20 34.5L14.6 20.0L20 5.5Z' },
      { d: 'M7.6 14.4L13.2 18.6L12.8 25.8L8.4 21.6L7.6 14.4Z' },
      { d: 'M32.4 14.4L31.6 21.6L27.2 25.8L26.8 18.6L32.4 14.4Z' },
    ],
    highlights: [
      'M20 6.2L20 33.8L15.1 20.0L20 6.2Z',
      'M8.1 15.1L12.7 18.7L12.4 24.4L9.0 21.1L8.1 15.1Z',
    ],
  },
  // Dragon / Duo Lane (bot_adc): Twin jagged upright dragon wings + central pointed fang spire (IMG_9443 / IMG_9453)
  bot_adc: {
    paths: [
      { d: 'M9.4 9.2L16.2 14.8L14.4 18.4L10.4 15.8L12.6 20.2L16.6 21.8L16.4 28.4L11.0 24.4L8.4 16.4L9.4 9.2Z' },
      { d: 'M30.6 9.2L31.6 16.4L29.0 24.4L23.6 28.4L23.4 21.8L27.4 20.2L29.6 15.8L25.6 18.4L23.8 14.8L30.6 9.2Z' },
      { d: 'M20 11.4L22.6 19.4L20 34.4L17.4 19.4L20 11.4Z' },
    ],
    highlights: [
      'M9.8 10.1L15.6 14.9L14.2 17.6L9.4 14.4L9.8 10.1Z',
      'M30.2 10.1L30.6 14.4L25.8 17.6L24.4 14.9L30.2 10.1Z',
      'M20 12.2L20 33.4L17.9 19.4L20 12.2Z',
    ],
  },
  // Support (bot_sup): Radiant crown diamond, outstretched twin angel wings & central goblet pillar (IMG_9443 / IMG_9453)
  bot_sup: {
    paths: [
      { d: 'M20 7.2L23.2 11.4L20 14.8L16.8 11.4L20 7.2Z' },
      { d: 'M6.4 13.8L16.8 16.8L15.6 20.2L8.8 18.4L6.4 13.8Z' },
      { d: 'M9.6 19.8L16.4 21.6L15.6 24.4L11.6 23.4L9.6 19.8Z' },
      { d: 'M33.6 13.8L31.2 18.4L24.4 20.2L23.2 16.8L33.6 13.8Z' },
      { d: 'M30.4 19.8L28.4 23.4L24.4 24.4L23.6 21.6L30.4 19.8Z' },
      { d: 'M17.2 16.8H22.8L22.2 27.6L20 33.8L17.8 27.6L17.2 16.8Z' },
    ],
    highlights: [
      'M20 7.6L20 14.3L17.2 11.4L20 7.6Z',
      'M7.2 14.3L16.4 17.0L15.6 19.2L9.2 17.5L7.2 14.3Z',
      'M17.6 17.2H20V32.8L18.1 27.4L17.6 17.2Z',
    ],
  },
};

function renderPathList(
  geom: RoleEmblemGeometry,
  fill: string,
  stroke?: string,
  strokeWidth?: string,
): string {
  return geom.paths
    .map((p) => {
      const ruleAttr = p.fillRule ? ` fill-rule="${p.fillRule}" clip-rule="${p.clipRule ?? p.fillRule}"` : '';
      const strokeAttr = stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth ?? '0.55'}" stroke-linejoin="round"` : '';
      return `<path fill="${fill}"${ruleAttr}${strokeAttr} d="${p.d}"/>`;
    })
    .join('');
}

/**
 * Unified authentic Wild Rift vector role crest generator.
 * Uses unique gradient IDs per (role, variant) to prevent DOM SVG ID collisions across screens.
 */
export function getWildRiftRoleEmblemSvg(
  role: RoleSlotId,
  variant: RoleEmblemVariant = 'white',
): string {
  const safeRole: RoleSlotId = Object.prototype.hasOwnProperty.call(ROLE_EMBLEM_GEOM, role) ? role : 'mid';
  const geom = ROLE_EMBLEM_GEOM[safeRole];
  const gradId = `wr-emblem-grad-${safeRole}-${variant}`;
  const hiId = `wr-emblem-hi-${safeRole}-${variant}`;

  if (variant === 'white') {
    return `<svg class="wr-role-emblem-svg wr-role-emblem-white" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${renderPathList(geom, '#ffffff')}</svg>`;
  }

  if (variant === 'muted') {
    return `<svg class="wr-role-emblem-svg wr-role-emblem-muted" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${gradId}" x1="20" y1="6" x2="20" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#a8b7cc"/>
          <stop offset="100%" stop-color="#64748b"/>
        </linearGradient>
      </defs>
      ${renderPathList(geom, `url(#${gradId})`)}
    </svg>`;
  }

  if (variant === 'gold') {
    return `<svg class="wr-role-emblem-svg wr-role-emblem-gold" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${gradId}" x1="12" y1="5" x2="28" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#fff6d6"/>
          <stop offset="48%" stop-color="#e5c16c"/>
          <stop offset="100%" stop-color="#9e7632"/>
        </linearGradient>
        <linearGradient id="${hiId}" x1="8" y1="6" x2="24" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.48"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      ${renderPathList(geom, `url(#${gradId})`, 'rgba(255,244,206,0.45)', '0.45')}
      ${geom.highlights.map((d) => `<path fill="url(#${hiId})" d="${d}"/>`).join('')}
    </svg>`;
  }

  if (variant === 'active') {
    return `<svg class="wr-role-emblem-svg wr-role-emblem-active" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${gradId}" x1="20" y1="5" x2="20" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="52%" stop-color="#bae6fd"/>
          <stop offset="100%" stop-color="#38bdf8"/>
        </linearGradient>
        <linearGradient id="${hiId}" x1="10" y1="6" x2="22" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.62"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      ${renderPathList(geom, `url(#${gradId})`, 'rgba(224,242,254,0.5)', '0.45')}
      ${geom.highlights.map((d) => `<path fill="url(#${hiId})" d="${d}"/>`).join('')}
    </svg>`;
  }

  // 'bronze': Rich 3D-shaded sculpted copper-bronze Wild Rift emblems matching IMG_9443.PNG Role Preference Modal
  return `<svg class="wr-role-emblem-svg wr-role-emblem-bronze" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="${gradId}" x1="10" y1="5" x2="30" y2="36" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#f5d3ba"/>
        <stop offset="34%" stop-color="#c98e6e"/>
        <stop offset="68%" stop-color="#8b553f"/>
        <stop offset="100%" stop-color="#4e2a1e"/>
      </linearGradient>
      <linearGradient id="${hiId}" x1="8" y1="6" x2="25" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#fff0e3" stop-opacity="0.62"/>
        <stop offset="55%" stop-color="#f2c4a2" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#3b1d14" stop-opacity="0"/>
      </linearGradient>
    </defs>
    ${renderPathList(geom, `url(#${gradId})`, 'rgba(255,224,198,0.42)', '0.55')}
    ${geom.highlights.map((d) => `<path fill="url(#${hiId})" d="${d}"/>`).join('')}
  </svg>`;
}

/** 1:1 Wild Rift pure-white high-contrast vector crests matching IMG_9451.PNG shield medallions */
export const ROLE_CREST_WHITE_SVG: Record<RoleSlotId, string> = {
  top: getWildRiftRoleEmblemSvg('top', 'white'),
  roam: getWildRiftRoleEmblemSvg('roam', 'white'),
  mid: getWildRiftRoleEmblemSvg('mid', 'white'),
  bot_sup: getWildRiftRoleEmblemSvg('bot_sup', 'white'),
  bot_adc: getWildRiftRoleEmblemSvg('bot_adc', 'white'),
};

/** Glowing neon purple Baron Nashor pit holographic crest (IMG_9451.PNG & IMG_9462.PNG) */
export const HOLO_BARON_CREST_SVG = `<svg class="wr27-pit-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="wr-emblem-grad-baron-holo" x1="24" y1="6" x2="24" y2="42" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#fdf4ff"/>
      <stop offset="45%" stop-color="#e879f9"/>
      <stop offset="100%" stop-color="#a21caf"/>
    </linearGradient>
  </defs>
  <path fill="url(#wr-emblem-grad-baron-holo)" fill-rule="evenodd" clip-rule="evenodd" d="M24 9L28 16.5L35.5 8.5C38.8 13.2 40.6 18.6 39.4 24.6C38.5 28.6 36.2 31.8 32.8 34.0L34.4 26.8L29.6 29.2L27.6 33.4L24 41.2L20.4 33.4L18.4 29.2L13.6 26.8L15.2 34.0C11.8 31.8 9.5 28.6 8.6 24.6C7.4 18.6 9.2 13.2 12.5 8.5L20 16.5L24 9ZM16.8 21.2L21.4 23.2L19.0 26.0L15.6 24.0L16.8 21.2ZM31.2 21.2L32.4 24.0L29.0 26.0L26.6 23.2L31.2 21.2Z"/>
</svg>`;

/** Glowing electric-cyan Elemental Dragon pit holographic crest (IMG_9451.PNG & IMG_9462.PNG) */
export const HOLO_DRAGON_CREST_SVG = `<svg class="wr27-pit-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="wr-emblem-grad-dragon-holo" x1="24" y1="6" x2="24" y2="42" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#e0f9ff"/>
      <stop offset="48%" stop-color="#38d9ff"/>
      <stop offset="100%" stop-color="#0284c7"/>
    </linearGradient>
  </defs>
  <path fill="url(#wr-emblem-grad-dragon-holo)" d="M24 9.5L26.6 17.0L31.4 12.2L39.6 11.4L34.4 18.8L41.8 19.6L34.6 25.4L36.8 31.0L29.0 29.2L24 41.2L19.0 29.2L11.2 31.0L13.4 25.4L6.2 19.6L13.6 18.8L8.4 11.4L16.6 12.2L21.4 17.0L24 9.5Z"/>
  <path fill="#f0f9ff" opacity="0.82" d="M24 14.5L26.0 22.0L24 33.4L22.0 22.0L24 14.5Z"/>
</svg>`;
