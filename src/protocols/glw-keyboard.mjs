/**
 * GLW Keyboard protocol (Report ID 0, 65 bytes, 55/AA framed profile read/write).
 * 1:1 port of `glw_keyboard.rs`.
 */
import { bytesEqual, Outcome } from '../hid.mjs';
import {
  adjustableSpeed,
  effectFromWire,
  effectToWire,
  Family,
  rateCode,
  rateFromCode,
  STANDARD_RATES,
} from './cz-keyboard.mjs';

const LENGTH = 65;
const PROFILE_SIZE = 64;
const CHUNK_SIZE = 56;
const READ_INFO = 3;
const READ_BASE = 4;
const READ_PROFILE = 5;
const SET_PROFILE = 6;

const MODELS = new Set([
  'g75-v2-8k-usb',
  'g75-v2-8k-24g',
  'g87-v2-8k-usb',
  'g87-v2-8k-24g',
  'k99-v3-usb',
  'k99-v3-24g',
  'k87s-usb',
  'k87s-24g',
  'ace-60-usb',
  'ace-60-pro-usb',
  'ace-60-pro-iso-fr-usb',
  'ace-60-pro-nordic-usb',
  'ace-60x-usb',
  'ace-60x-esports-usb',
  'ace-68-air-2-usb',
  'ace-68-air-esports-usb',
  'ace-68-air-competitive-usb',
  'ace-68-gt-usb',
  'ace-68-usb',
  'ace-68-competitive-usb',
  'ace-68-pro-usb',
  'ace-68-turbo-16k-usb',
  'ace-68-turbo-8k-usb',
  'ace-68-v2-competitive-usb',
  'ace-75-16k-usb',
  'ace-75-usb',
  'god-60-usb',
  'gt-75-usb',
  'jet-75-usb',
  'jet-75-esports-usb',
  'jet-75-competitive-usb',
  'mix-87-usb',
  'mix-87-competitive-usb',
  'zero-75x-usb',
]);

const ENHANCED_MODELS = new Set([
  'ace-68-air-2-usb',
  'ace-68-gt-usb',
  'ace-68-turbo-16k-usb',
  'ace-75-16k-usb',
]);

export function supports(model) {
  return MODELS.has(model);
}

function checksum(bytes, start, end) {
  let sum = 0;
  for (let i = start; i < end; i++) sum = (sum + bytes[i]) & 0xff;
  return sum;
}

async function exchange(ch, command, offset, size, payload = []) {
  const low = offset & 0xff;
  const high = (offset >>> 8) & 0xff;
  const frame = new Uint8Array(LENGTH);
  frame.set([0x55, command, 0, 0, size, low, high, 0], 1);
  const end = 9 + payload.length;
  for (let i = 0; i < payload.length; i++) frame[9 + i] = payload[i];
  frame[4] = checksum(frame, 5, end);
  await ch.sendOutput(frame);
  for (let attempt = 0; attempt <= 4; attempt++) {
    const reply = await ch.receiveInput(0, LENGTH);
    if (!reply) return null;
    if (reply[1] !== 0xaa || reply[2] !== command || reply[6] !== low || reply[7] !== high) {
      continue;
    }
    const len = reply[5];
    if (reply[3] !== 0 || len > size || checksum(reply, 5, 9 + len) !== reply[4]) {
      return null;
    }
    return reply.subarray(9, 9 + len);
  }
  return null;
}

async function readActiveProfile(ch) {
  const base = await exchange(ch, READ_BASE, 0, CHUNK_SIZE);
  if (!base || base.length < 2) return null;
  const selected = base[0];
  const count = base[1];
  if (selected >= 4) return null;
  if (base.length >= 6) {
    const order = [base[2], base[3], base[4], base[5]];
    const sorted = [...order].sort((a, b) => a - b);
    if (sorted[0] === 0 && sorted[1] === 1 && sorted[2] === 2 && sorted[3] === 3) {
      if (count < 1 || count > 4 || selected >= count) return null;
      return order[selected];
    }
  }
  return selected;
}

async function readProfile(ch, offset) {
  const profile = new Uint8Array(PROFILE_SIZE);
  const chunkSizes = [CHUNK_SIZE, PROFILE_SIZE - CHUNK_SIZE];
  let cursor = 0;
  for (const len of chunkSizes) {
    const rep = await exchange(ch, READ_PROFILE, offset + cursor, len);
    if (!rep || rep.length !== len) return null;
    profile.set(rep, cursor);
    cursor += len;
  }
  return profile;
}

async function writeProfile(ch, offset, profile) {
  for (const start of [0, PROFILE_SIZE - CHUNK_SIZE]) {
    const chunk = profile.subarray(start, start + CHUNK_SIZE);
    const rep = await exchange(ch, SET_PROFILE, offset + start, chunk.length, chunk);
    if (!rep) return false;
    if (rep.length > 0 && !bytesEqual(rep, chunk)) return false;
  }
  return true;
}

function lightingMode(profile) {
  if (profile[8] === 255 || profile[9] === 0) return 0;
  return effectFromWire(Family.Glw, profile[8]);
}

function isMacMode(profile) {
  return (profile[1] & 2) !== 0;
}

export async function run(ch, req) {
  if (!supports(req.modelId)) return Outcome.unavailable();
  const active = await readActiveProfile(ch);
  if (active === null) return Outcome.unavailable();
  const offset = active * PROFILE_SIZE;
  const profile = await readProfile(ch, offset);
  if (!profile) return Outcome.unavailable();
  const control = req.controlId;

  if (control === 'polling-rate-reading' && req.operation === 'read' && req.modelId === 'ace-60-usb') {
    const hz = rateFromCode(profile[4] & 15, [1000]);
    return hz !== null ? Outcome.value(hz) : Outcome.unavailable();
  }

  if (control === 'polling-rate' && req.modelId !== 'ace-60-usb') {
    let enhanced = false;
    if (ENHANCED_MODELS.has(req.modelId)) {
      const info = await exchange(ch, READ_INFO, 0, CHUNK_SIZE);
      if (!info) return Outcome.unavailable();
      enhanced = info.length > 6 && (info[6] & 3) === 3;
    }
    const options = enhanced ? [1000, 2000, 4000, 8000, 16000] : STANDARD_RATES;
    const cur = rateFromCode(profile[4] & 15, options);
    if (cur === null) return Outcome.unavailable();
    const scope = `profile-${active}`;
    if (req.operation === 'read') {
      return Outcome.value(cur, [...options], scope);
    }
    const code = rateCode(req.value, options);
    if (code === null) return Outcome.unavailable();
    profile[4] = (profile[4] & 0xf0) | code;
    if (!(await writeProfile(ch, offset, profile))) return Outcome.unavailable();
    return Outcome.submitted(scope);
  }

  if (req.operation === 'read') {
    const battery = profile[32] & 0x7f;
    switch (control) {
      case 'connection':
        return Outcome.value('在线');
      case 'battery':
        return battery <= 100 ? Outcome.value(battery) : Outcome.unavailable();
      case 'lighting-mode': {
        const m = lightingMode(profile);
        return m !== null ? Outcome.value(m) : Outcome.unavailable();
      }
      case 'backlight-brightness':
        return profile[9] <= 100 ? Outcome.value(profile[9]) : Outcome.unavailable();
      case 'lighting-speed':
        return profile[10] <= 4 ? Outcome.value(5 - profile[10]) : Outcome.unavailable();
      case 'sleep-time':
        if (profile[36] === 1) return Outcome.value(0);
        if (profile[36] === 0 && profile[35] >= 1 && profile[35] <= 120) return Outcome.value(profile[35]);
        return Outcome.unavailable();
      case 'os-mode':
        return Outcome.value(isMacMode(profile) ? 2 : 0);
      case 'win-lock':
        return Outcome.value(!isMacMode(profile) && (profile[6] & 1) !== 0);
      case 'key-chatter-optimization':
        return Outcome.value((profile[7] >>> 5) !== 0);
      case 'rt-stability':
        return Outcome.value((profile[7] & 2) !== 0);
      case 'dynamic-calibration':
        return Outcome.value((profile[7] & 4) !== 0);
      default:
        return Outcome.unavailable();
    }
  }

  // Write
  const num = typeof req.value === 'number' && Number.isInteger(req.value) ? req.value : null;
  const bool = typeof req.value === 'boolean' ? req.value : null;
  switch (control) {
    case 'lighting-mode': {
      if (num === null) return Outcome.unavailable();
      if (num === 0) {
        profile[9] = 0;
      } else {
        const wire = effectToWire(Family.Glw, num);
        if (wire === null) return Outcome.unavailable();
        profile[8] = wire;
        if (profile[9] === 0) profile[9] = 100;
      }
      break;
    }
    case 'backlight-brightness': {
      const m = lightingMode(profile);
      if (m === null || m === 0 || num === null || num < 1 || num > 100) return Outcome.unavailable();
      profile[9] = num;
      break;
    }
    case 'lighting-speed': {
      const m = lightingMode(profile);
      if (m === null || m === 0 || !adjustableSpeed(m) || num === null || num < 1 || num > 5) {
        return Outcome.unavailable();
      }
      profile[10] = 5 - num;
      break;
    }
    case 'sleep-time': {
      if (num === 0) {
        profile[36] = 1;
      } else if (num !== null && num >= 2 && num <= 120 && num % 2 === 0) {
        profile[35] = num;
        profile[36] = 0;
      } else {
        return Outcome.unavailable();
      }
      break;
    }
    case 'os-mode': {
      if (num !== 0 && num !== 2) return Outcome.unavailable();
      profile[1] = (profile[1] & 0xf0) | (active * 4 + num);
      if (num === 2) profile[6] &= ~1;
      break;
    }
    case 'win-lock': {
      if (isMacMode(profile) || bool === null) return Outcome.unavailable();
      profile[6] = (profile[6] & ~1) | (bool ? 1 : 0);
      break;
    }
    case 'key-chatter-optimization': {
      if (bool === null) return Outcome.unavailable();
      profile[7] = (profile[7] & 0x1f) | (bool ? 0xe0 : 0);
      break;
    }
    case 'rt-stability': {
      if (bool === null) return Outcome.unavailable();
      profile[7] = (profile[7] & ~2) | (bool ? 2 : 0);
      break;
    }
    case 'dynamic-calibration': {
      if (bool === null) return Outcome.unavailable();
      profile[7] = (profile[7] & ~4) | (bool ? 4 : 0);
      break;
    }
    default:
      return Outcome.unavailable();
  }

  return (await writeProfile(ch, offset, profile)) ? Outcome.submitted() : Outcome.unavailable();
}
