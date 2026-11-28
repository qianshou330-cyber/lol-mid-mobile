import type { HeroConfig, HeroId, SkinOption } from '../types/hero';
import {
  loadPlayerProfile,
  recordRedeemedCdk,
  spendYellowDiamondsAndUnlockSkin,
  type PlayerProfile,
} from './playerProfile';

export const CHROMA_SKIN_DIAMOND_COST = 188;
export const EPIC_3D_SKIN_DIAMOND_COST = 388;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const STARTER_SALT = 'LOLMM_STARTER_CDK_V260#7c3e:';
const SIGN_SALT = 'LOLMM_SIGN_V260_KEY#9f4a:';

const TIER_BY_CODE: Record<string, { diamonds: number; label: string }> = {
  A1: { diamonds: 100, label: '体验精粹礼盒' },
  B2: { diamonds: 188, label: '炫彩专属精粹包' },
  C3: { diamonds: 388, label: '史诗3D皮肤精粹包' },
  D5: { diamonds: 688, label: '豪华精粹礼包' },
  E8: { diamonds: 1888, label: '至尊炫彩大礼包' },
  F9: { diamonds: 5000, label: '全皮肤典藏精粹盒' },
};

/** Salted SHA-256 hashes of official starter gift CDKs (never store plaintext codes in client bundle) */
const STARTER_CDK_HASHES: Record<string, { diamonds: number; label: string }> = {
  '524d2b56083074e6addb92da98a22a93dfb3dca6eb76541d6585e5336235f024': { diamonds: 188, label: '新手炫彩精粹礼包' },
  '125484774e270868ee128b40771cb0e579651ca31f41d89a3d4adcd71796b646': { diamonds: 188, label: '炫彩体验精粹礼包' },
  '622cb052255f4610eddf06b2c58252606121e5ee5911ac805b69192d6ac2958f': { diamonds: 388, label: '史诗皮肤精粹礼包' },
  'fa6eba7836d3bd83c3934e4f8d56fcb79edad1c3604948604a41ba077c236a86': { diamonds: 388, label: '3D皮肤专属精粹包' },
  'b192cb04c04fec9606fe5ef20eff98fb71e2a809d18e925220de8d7b37521a8e': { diamonds: 688, label: '豪华精粹福利包' },
  '5675fa314ac033f1b0f2ba1436b79e1b5015a28465ab7beac034c42e709828ef': { diamonds: 888, label: '峡谷霸主精粹包' },
  '1c71b5fd67c2028c6a5877c60461459a7c71181aa3f5ecf2439356e60190152d': { diamonds: 1888, label: '至尊炫彩大礼包' },
  '4ccaa5c716dffc4068169646f4ab33eb7589d73e45904530fad3c2bc45eb2f0e': { diamonds: 5000, label: '全皮肤典藏精粹盒' },
};

// Pure synchronous SHA-256 (works reliably in all browsers, WebViews, HTTPS & local HTTP without crypto.subtle)
const SHA_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(asciiStr: string): Uint8Array {
  const bytes = new TextEncoder().encode(asciiStr);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, h0, false);
  ov.setUint32(4, h1, false);
  ov.setUint32(8, h2, false);
  ov.setUint32(12, h3, false);
  ov.setUint32(16, h4, false);
  ov.setUint32(20, h5, false);
  ov.setUint32(24, h6, false);
  ov.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, '0');
  }
  return s;
}

function computeSignedCdkTag(body: string): string {
  const d = sha256Bytes(SIGN_SALT + body);
  const bits = ((d[0] << 12) | (d[1] << 4) | (d[2] >> 4)) & 0xfffff;
  return (
    ALPHABET[(bits >> 15) & 31] +
    ALPHABET[(bits >> 10) & 31] +
    ALPHABET[(bits >> 5) & 31] +
    ALPHABET[bits & 31]
  );
}

export function makeSkinUnlockKey(heroId: HeroId, skinId: string): string {
  return `${heroId}:${skinId}`;
}

export function getSkinDiamondCost(skin: SkinOption): number {
  if (skin.id === 'classic') return 0;
  return (skin.lolSkinIndex ?? 0) > 0 ? EPIC_3D_SKIN_DIAMOND_COST : CHROMA_SKIN_DIAMOND_COST;
}

export function getSkinTierLabel(skin: SkinOption): string {
  if (skin.id === 'classic') return '原始经典';
  return (skin.lolSkinIndex ?? 0) > 0 ? '3D史诗皮肤' : '官方炫彩';
}

export function isSkinUnlocked(
  heroId: HeroId,
  skinId: string | undefined,
  profile: PlayerProfile = loadPlayerProfile(),
): boolean {
  if (!skinId || skinId === 'classic') return true;
  return profile.unlockedSkins.includes(makeSkinUnlockKey(heroId, skinId));
}

export function resolveOwnedSkinId(
  heroId: HeroId,
  requestedSkinId: string | undefined,
  profile: PlayerProfile = loadPlayerProfile(),
): string {
  if (!requestedSkinId || requestedSkinId === 'classic') return 'classic';
  return isSkinUnlocked(heroId, requestedSkinId, profile) ? requestedSkinId : 'classic';
}

export function purchaseSkinWithDiamonds(
  hero: HeroConfig,
  skinId: string,
): { ok: boolean; cost: number; message: string; profile: PlayerProfile } {
  const skin = hero.skins?.find((s) => s.id === skinId);
  const prof = loadPlayerProfile();
  if (!skin) {
    return { ok: false, cost: 0, message: '未找到该皮肤配置', profile: prof };
  }
  if (skin.id === 'classic' || isSkinUnlocked(hero.id, skin.id, prof)) {
    return { ok: true, cost: 0, message: `${hero.name} · ${skin.name} 已解锁`, profile: prof };
  }
  const cost = getSkinDiamondCost(skin);
  const res = spendYellowDiamondsAndUnlockSkin(makeSkinUnlockKey(hero.id, skin.id), cost);
  if (!res.ok) {
    return {
      ok: false,
      cost,
      message: `黄色精粹不足（需要 ${cost} 黄色精粹，当前 ${res.profile.yellowDiamonds}），请前往 CDK 兑换获取黄色精粹！`,
      profile: res.profile,
    };
  }
  return {
    ok: true,
    cost,
    message: `解锁成功！已消耗 ${cost} 黄色精粹永久获得【${hero.name} · ${skin.name}】`,
    profile: res.profile,
  };
}

export interface CdkRedeemResult {
  ok: boolean;
  diamonds: number;
  label?: string;
  message: string;
  profile: PlayerProfile;
}

export function normalizeCdkInput(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

/**
 * Redeems a Yellow Essence CDK offline (verifies both SHA-256 hashed starter gift CDKs
 * and WR26-XXXX-XXXX-XXXX admin-signed CDKs) with strict single-use duplicate protection!
 */
export function redeemYellowDiamondCdk(rawInput: string): CdkRedeemResult {
  const prof = loadPlayerProfile();
  const cleanDash = normalizeCdkInput(rawInput);
  const compact = cleanDash.replace(/-/g, '');
  if (compact.length < 8) {
    return { ok: false, diamonds: 0, message: '请输入完整的 CDK 兑换码（如 WR26-XXXX-XXXX-XXXX）', profile: prof };
  }

  if (prof.redeemedCdks.some((r) => r.code === compact)) {
    return { ok: false, diamonds: 0, message: '该 CDK 兑换码已被当前账号领取过，不可重复使用！', profile: prof };
  }

  // Track A: Salted SHA-256 starter gift CDK table
  const starterHash = bytesToHex(sha256Bytes(STARTER_SALT + compact));
  const starterHit = STARTER_CDK_HASHES[starterHash];
  if (starterHit) {
    const updated = recordRedeemedCdk({
      code: compact,
      diamonds: starterHit.diamonds,
      label: starterHit.label,
      redeemedAt: Date.now(),
    });
    return {
      ok: true,
      diamonds: starterHit.diamonds,
      label: starterHit.label,
      message: `兑换成功！获得【${starterHit.label}】+${starterHit.diamonds} 黄色精粹`,
      profile: updated,
    };
  }

  // Track B: Offline signed admin CDK format WR26-<TIER2><R2>-<R4>-<SIGN4> (16 compact chars)
  if (compact.length === 16 && compact.startsWith('WR26')) {
    const seg1 = compact.slice(4, 8);
    const seg2 = compact.slice(8, 12);
    const sign = compact.slice(12, 16);
    const tierCode = seg1.slice(0, 2);
    const tier = TIER_BY_CODE[tierCode];
    if (tier) {
      const body = `WR26-${seg1}-${seg2}`;
      const expected = computeSignedCdkTag(body);
      if (sign === expected) {
        const updated = recordRedeemedCdk({
          code: compact,
          diamonds: tier.diamonds,
          label: tier.label,
          redeemedAt: Date.now(),
        });
        return {
          ok: true,
          diamonds: tier.diamonds,
          label: tier.label,
          message: `兑换成功！获得【${tier.label}】+${tier.diamonds} 黄色精粹`,
          profile: updated,
        };
      }
    }
  }

  return {
    ok: false,
    diamonds: 0,
    message: '无效的 CDK 兑换码，请检查拼写或联系房主获取有效黄色精粹 CDK',
    profile: prof,
  };
}
