/**
 * QHW Keyboard protocol (Report ID 77 / 0x4D, 32-byte XOR-framed reports).
 * 1:1 port of `qhw_keyboard.rs`.
 */
import { Outcome, readU16LE } from '../hid.mjs';
import {
  adjustableSpeed,
  effectFromWire,
  effectToWire,
  Family,
  rateCode,
  rateFromCode,
  STANDARD_RATES,
} from './cz-keyboard.mjs';

const REPORT_LENGTH = 32;
const DEVICE_INFO = 0x0900;
const BATTERY = 0x0904;
const GET_PROFILE = 0x0205;
const SET_PROFILE = 0x030b;
const GET_LIGHT = 0x0200;
const SET_LIGHT = 0x0303;

const MODELS = [
  [0x2023, ['k87-v3-usb', 'k87-v3-24g']],
  [0x2025, ['g98-v3-usb', 'g98-v3-24g']],
  [0x2029, ['g87-v3-usb', 'g87-v3-24g']],
];

export function supports(model) {
  return MODELS.some(([, ids]) => ids.includes(model));
}

function xorRange(bytes, start, end) {
  let sum = 0;
  for (let i = start; i < end; i++) sum ^= bytes[i];
  return sum;
}

function createChannel(ch, seed = 0) {
  let seq = seed & 0xff;
  return {
    async exchange(command, payload = []) {
      const sequence = seq;
      seq = (seq + 1) & 0xff;
      const low = command & 0xff;
      const high = (command >>> 8) & 0xff;
      const flags = command === DEVICE_INFO ? 1 : 3;
      const frame = new Uint8Array(REPORT_LENGTH);
      frame.set([77, 1, flags, payload.length, low, high, 0, sequence], 0);
      const end = 8 + payload.length;
      for (let i = 0; i < payload.length; i++) frame[8 + i] = payload[i];
      frame[end] = xorRange(frame, 2, end);
      await ch.sendOutput(frame);
      for (let attempt = 0; attempt <= 4; attempt++) {
        const reply = await ch.receiveInput(77, REPORT_LENGTH);
        if (!reply) return null;
        if (reply[4] !== low || reply[5] !== high || reply[6] !== 0 || reply[7] !== sequence) {
          continue;
        }
        const repEnd = 8 + reply[3];
        if (
          repEnd >= reply.length ||
          reply[1] !== 1 ||
          reply[2] !== flags ||
          xorRange(reply, 2, repEnd + 1) !== 0
        ) {
          return null;
        }
        return reply.subarray(8, repEnd);
      }
      return null;
    },
    async submit(command, payload) {
      const rep = await this.exchange(command, payload);
      return rep && rep.length > 0 && rep[0] === 0 ? Outcome.submitted() : Outcome.unavailable();
    },
  };
}

function decodeIdentity(info) {
  if (!info || info.length < 16 || info[0] !== 0x37 || info[1] !== 0x38) return null;
  const pid = readU16LE(info, 2);
  const transport = info[10] - 1;
  if (transport < 0 || transport > 1) return null;
  const hit = MODELS.find(([id]) => id === pid);
  return hit ? hit[1][transport] : null;
}

export async function probe(ch, req) {
  const io = createChannel(ch, req.sequenceSeed || 0);
  const info = await io.exchange(DEVICE_INFO);
  if (!info || (info.length === 1 && info[0] === 0xff)) return Outcome.unavailable();
  return Outcome.value(decodeIdentity(info) || 'unknown');
}

export async function run(ch, req) {
  const io = createChannel(ch, req.sequenceSeed || 0);
  const info = await io.exchange(DEVICE_INFO);
  if (!info) return Outcome.unavailable();
  const control = req.controlId;

  if (control === 'connection' && req.operation === 'read') {
    if (decodeIdentity(info) === req.modelId) return Outcome.value('在线');
    if ((info.length === 1 && info[0] === 0xff) || (info.length > 10 && info[10] === 0)) {
      return Outcome.value('离线');
    }
    return Outcome.unavailable();
  }
  if (decodeIdentity(info) !== req.modelId) return Outcome.unavailable();

  if (control === 'battery' && req.operation === 'read') {
    const rep = await io.exchange(BATTERY);
    if (!rep || rep.length < 2 || rep[1] > 100) return Outcome.unavailable();
    return Outcome.value(rep[1]);
  }

  const index = info[14] & 3;
  const count = (info[14] >>> 2) & 7;
  if (count < 1 || count > 4 || index >= count) return Outcome.unavailable();
  const profileId = (info[15] >>> (2 * index)) & 3;
  const rep = await io.exchange(GET_PROFILE, [profileId]);
  if (!rep || rep.length !== 11 || rep[0] !== profileId) return Outcome.unavailable();
  const profile = new Uint8Array(rep);

  const write = req.operation === 'write';
  const num =
    typeof req.value === 'number' && Number.isInteger(req.value) && req.value >= 0 && req.value <= 255
      ? req.value
      : null;
  const rateScope = `profile-${profileId}`;
  const mac = profile[3] === 1;
  const lit = (profile[9] & 0x10) !== 0;

  if (control === 'polling-rate' && !write) {
    const hz = rateFromCode(profile[10], STANDARD_RATES);
    return hz !== null ? Outcome.value(hz, [...STANDARD_RATES], rateScope) : Outcome.unavailable();
  }
  if (control === 'polling-rate' && write) {
    if (rateFromCode(profile[10], STANDARD_RATES) === null) return Outcome.unavailable();
    const code = rateCode(req.value, STANDARD_RATES);
    if (code === null) return Outcome.unavailable();
    profile[10] = code;
  } else if (control === 'os-mode' && !write) {
    if (profile[3] > 1) return Outcome.unavailable();
    return Outcome.value(mac ? 2 : 0);
  } else if (control === 'os-mode' && write) {
    if (num !== 0 && num !== 2) return Outcome.unavailable();
    profile[3] = num === 2 ? 1 : 0;
    if (profile[3] === 1) profile[8] = 0;
  } else if (control === 'win-lock' && !write) {
    if (profile[8] > 1) return Outcome.unavailable();
    return Outcome.value(!mac && profile[8] === 1);
  } else if (control === 'win-lock' && write) {
    if (mac || typeof req.value !== 'boolean') return Outcome.unavailable();
    profile[8] = req.value ? 1 : 0;
  } else if (control === 'sleep-time' && !write) {
    if (profile[2] > 120) return Outcome.unavailable();
    return Outcome.value((profile[1] & 2) !== 0 ? 0 : profile[2]);
  } else if (control === 'sleep-time' && write) {
    if (num === 0) {
      profile[1] |= 2;
    } else if (num !== null && num >= 2 && num <= 120 && num % 2 === 0) {
      profile[1] &= ~2;
      profile[2] = num;
    } else {
      return Outcome.unavailable();
    }
  } else if (control === 'lighting-mode' && !write) {
    if (!lit) return Outcome.value(0);
    const m = effectFromWire(Family.Qhw, profile[4]);
    return m !== null ? Outcome.value(m) : Outcome.unavailable();
  } else if (control === 'lighting-mode' && write) {
    if (num === null) return Outcome.unavailable();
    if (num === 0) {
      profile[9] &= ~0x10;
    } else {
      const wire = effectToWire(Family.Qhw, num);
      if (wire === null) return Outcome.unavailable();
      profile[4] = wire;
      profile[9] |= 0x10;
    }
  } else if ((control === 'backlight-brightness' || control === 'lighting-speed') && lit) {
    const mode = effectFromWire(Family.Qhw, profile[4]);
    if (mode === null) return Outcome.unavailable();
    const isBright = control === 'backlight-brightness';
    const field = isBright ? 1 : 2;
    const maxVal = isBright ? 100 : 4;
    if (!isBright && !adjustableSpeed(mode)) return Outcome.unavailable();
    const band = 32 | profileId;
    const lightRep = await io.exchange(GET_LIGHT, [band, profile[4], 1]);
    if (!lightRep || lightRep.length !== 8) return Outcome.unavailable();
    const light = new Uint8Array(lightRep);
    if (!write) {
      const val = light[field];
      if (val > maxVal) return Outcome.unavailable();
      return Outcome.value(isBright ? val : 5 - val);
    }
    if (isBright) {
      if (num === null || num > 100) return Outcome.unavailable();
      light[field] = num;
    } else {
      if (num === null || num < 1 || num > 5) return Outcome.unavailable();
      light[field] = 5 - num;
    }
    const payload = new Uint8Array(10);
    payload[0] = band;
    payload[1] = profile[4];
    payload.set(light, 2);
    return io.submit(SET_LIGHT, payload);
  } else {
    return Outcome.unavailable();
  }

  const submitted = await io.submit(SET_PROFILE, profile);
  if (submitted.ok && control === 'polling-rate') {
    return Outcome.submitted(rateScope);
  }
  return submitted;
}
