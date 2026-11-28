#!/usr/bin/env node
/**
 * Local Admin CLI: Offline Signed Yellow Diamond CDK Generator (v2.6.0)
 *
 * Usage:
 *   node scripts/generate-cdk.mjs --amount 388 --count 10
 *   node scripts/generate-cdk.mjs --amount 188 --count 5
 *   node scripts/generate-cdk.mjs --amount 1888 --count 3
 *   node scripts/generate-cdk.mjs --amount 5000 --count 2
 *
 * Supported Yellow Diamond tiers:
 *   100 (A1) | 188 (B2) | 388 (C3) | 688 (D5) | 1888 (E8) | 5000 (F9)
 */

import crypto from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SIGN_SALT = 'LOLMM_SIGN_V260_KEY#9f4a:';

const AMOUNT_TO_TIER = {
  100: { code: 'A1', label: '体验黄钻礼盒 (100黄钻)' },
  188: { code: 'B2', label: '炫彩专属黄钻包 (188黄钻)' },
  388: { code: 'C3', label: '史诗3D皮肤黄钻包 (388黄钻)' },
  688: { code: 'D5', label: '豪华黄钻礼包 (688黄钻)' },
  1888: { code: 'E8', label: '至尊炫彩大礼包 (1888黄钻)' },
  5000: { code: 'F9', label: '全皮肤典藏黄钻盒 (5000黄钻)' },
};

function randomBase32(len) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += ALPHABET[bytes[i] & 31];
  }
  return out;
}

function computeSign4(body) {
  const digest = crypto.createHash('sha256').update(SIGN_SALT + body).digest();
  // Take first 20 bits -> 4 Base32 chars
  const bits = ((digest[0] << 12) | (digest[1] << 4) | (digest[2] >> 4)) & 0xfffff;
  return (
    ALPHABET[(bits >> 15) & 31] +
    ALPHABET[(bits >> 10) & 31] +
    ALPHABET[(bits >> 5) & 31] +
    ALPHABET[bits & 31]
  );
}

export function mintSignedCdk(amount) {
  const tier = AMOUNT_TO_TIER[amount];
  if (!tier) {
    throw new Error(`Unsupported amount ${amount}. Supported: ${Object.keys(AMOUNT_TO_TIER).join(', ')}`);
  }
  const seg1 = tier.code + randomBase32(2);
  const seg2 = randomBase32(4);
  const body = `WR26-${seg1}-${seg2}`;
  const sign = computeSign4(body);
  return `${body}-${sign}`;
}

const args = process.argv.slice(2);
let amount = 388;
let count = 5;
for (let i = 0; i < args.length; i++) {
  if ((args[i] === '--amount' || args[i] === '-a') && args[i + 1]) {
    amount = Number(args[++i]);
  } else if ((args[i] === '--count' || args[i] === '-n') && args[i + 1]) {
    count = Math.max(1, Math.min(200, Number(args[++i])));
  }
}

if (!AMOUNT_TO_TIER[amount]) {
  console.error(`Unsupported --amount ${amount}. Choose one of: ${Object.keys(AMOUNT_TO_TIER).join(', ')}`);
  process.exit(1);
}

const tierInfo = AMOUNT_TO_TIER[amount];
console.log(`=== LoL Mid Mobile 黄钻 CDK 离线签发 (${tierInfo.label}) ===`);
for (let i = 0; i < count; i++) {
  console.log(mintSignedCdk(amount));
}
