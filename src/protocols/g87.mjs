/**
 * BY 2.4G Keyboard protocol (Report ID 0x13, 20-byte fragmented reports) + shared BY performance table.
 * 1:1 port of `g87.rs`.
 */
import { Outcome } from '../hid.mjs';

const REPORT = 0x13;
const LENGTH = 20;
const FRAGMENT = 14;
const MAX_UNRELATED_REPORTS = 8;
export const PERFORMANCE = 128;
const RATES = [250, 500, 1000];
const RATE = 1;
const LATENCY_SWITCH = 3;
const LIGHT_TYPE = 9;
const WIN_LOCK = 15;
const SLEEP_TIME = 24;
const OS_MODE = 27;
const FIRST_BRIGHTNESS = 58;
const REGULAR_MODES = [0, 1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 15, 16, 17];
const CUSTOM_MODE = 21;

const Layout = Object.freeze({
  Standard: 'standard',
  MacFirst: 'macFirst',
  Extended: 'extended',
});

function kb(id, family, fp, layout) {
  return {
    id,
    fingerprint: [family, 0, 0, 0, (fp >>> 8) & 0xff, fp & 0xff],
    layout,
    extended: layout === Layout.Extended,
    wireReportId: layout === Layout.Extended ? 9 : 6,
    wiredId: `${id.replace(/-24g$/, '')}-usb`,
  };
}

export const KEYBOARDS = [
  kb('g87-24g', 3, 0x021c, Layout.Standard),
  kb('g87-v2-24g', 10, 0x0034, Layout.Extended),
  kb('k99-24g', 3, 0x0077, Layout.MacFirst),
  kb('k99-v2-24g', 3, 0x01df, Layout.Standard),
  kb('g98-24g', 3, 0x0132, Layout.Standard),
  kb('g98-pro-24g', 10, 0x0003, Layout.Extended),
  kb('g98-v2-24g', 10, 0x0018, Layout.Extended),
  kb('ut98-24g', 10, 0x002b, Layout.Extended),
  kb('x75-24g', 3, 0x00d6, Layout.Standard),
  kb('x75-v2-24g', 3, 0x01c6, Layout.MacFirst),
  kb('g75-pro-24g', 3, 0x0115, Layout.Standard),
  kb('g75-v2-24g', 3, 0x0335, Layout.Standard),
  kb('z75-24g', 10, 0x0001, Layout.Extended),
  kb('z75s-24g', 10, 0x0009, Layout.Extended),
  kb('kx75-24g', 3, 0x01c7, Layout.Standard),
  kb('gx87-24g', 3, 0x0174, Layout.Standard),
  kb('gx87-v2-24g', 3, 0x01ed, Layout.Standard),
  kb('k87-24g', 3, 0x0135, Layout.MacFirst),
];

function lightTypeIdx(model) {
  return model.extended ? 32 : LIGHT_TYPE;
}
function lightModeIdx(model) {
  return lightTypeIdx(model) + 1;
}
function winLockIdx(model) {
  return model.extended ? 11 : WIN_LOCK;
}
function sleepIdx(model) {
  return model.extended ? 9 : SLEEP_TIME;
}
function osModeIdx(model) {
  if (model.layout === Layout.Standard) return OS_MODE;
  if (model.layout === Layout.MacFirst) return 0;
  return 4;
}
function macCode(model) {
  if (
    model.extended ||
    model.id === 'k99-24g' ||
    model.id === 'k99-v2-24g' ||
    model.id === 'x75-v2-24g' ||
    model.id === 'k87-24g'
  ) {
    return 1;
  }
  return 2;
}
function regularMode(model, mode) {
  if (mode === 6) return model.id === 'g75-v2-24g';
  if (mode === 13) return !model.extended;
  if (mode === 14) return model.extended;
  return REGULAR_MODES.includes(mode);
}
function customMode(model) {
  return model.extended ? 19 : CUSTOM_MODE;
}
function speedBounds(model) {
  return model.extended ? [0, 5] : [1, 4];
}
function latencyOffset(model) {
  return model.extended ? 2 : LATENCY_SWITCH;
}

export function supports(modelId) {
  return KEYBOARDS.some((k) => k.id === modelId);
}

export function findKeyboard(fingerprint) {
  if (!fingerprint || fingerprint.length < 6) return null;
  for (const model of KEYBOARDS) {
    let ok = true;
    for (let i = 0; i < 6; i++) {
      if (fingerprint[i] !== model.fingerprint[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return model;
  }
  return null;
}

export function wiredKeyboard(id) {
  if (!id.endsWith('-usb')) return null;
  const stem = id.slice(0, -4);
  return KEYBOARDS.find((k) => k.id === `${stem}-24g`) || null;
}

export function controlAvailable(controlId, model, operation) {
  switch (controlId) {
    case 'polling-rate':
      return !model.extended;
    case 'polling-rate-reading':
      return model.extended && operation === 'read';
    case 'battery':
    case 'connection':
      return operation === 'read';
    case 'lighting-multicolor':
      return model.id === 'g87-24g';
    case 'backlight-brightness':
    case 'lighting-speed':
    case 'lighting-mode':
    case 'sleep-time':
    case 'win-lock':
    case 'os-mode':
    case 'top-speed':
      return true;
    default:
      return false;
  }
}

function makeFrame(command, count, sequence, bytes = []) {
  const res = new Uint8Array(LENGTH);
  res[0] = REPORT;
  res[1] = command;
  res[2] = count;
  res[3] = sequence;
  res[4] = bytes.length;
  for (let i = 0; i < bytes.length; i++) res[5 + i] = bytes[i];
  let sum = 0;
  for (let i = 0; i < LENGTH - 1; i++) sum = (sum + res[i]) & 0xff;
  res[LENGTH - 1] = sum;
  return res;
}

async function receive(ch, command, sequence, state) {
  while (true) {
    const reply = await ch.receiveInput(REPORT, LENGTH);
    if (!reply) return null;
    if (reply[1] === command && reply[3] === sequence) return reply;
    state.unrelated += 1;
    if (state.unrelated > MAX_UNRELATED_REPORTS) return null;
  }
}

async function readFragments(ch, command, maxFragments) {
  await ch.sendOutput(makeFrame(command, 1, 0));
  const out = [];
  let total = 0;
  const state = { unrelated: 0 };
  for (let seq = 0; seq < maxFragments; seq++) {
    const reply = await receive(ch, command, seq, state);
    if (!reply) return null;
    if (seq === 0) total = reply[2];
    if (reply[2] !== total || total === 0 || total > maxFragments) return null;
    for (let i = 5; i < LENGTH - 1; i++) out.push(reply[i]);
    if (seq + 1 === total) return Uint8Array.from(out);
  }
  return null;
}

function readEffect(profile, model) {
  const lt = profile[lightTypeIdx(model)];
  const lm = profile[lightModeIdx(model)];
  if (lt === 0 && regularMode(model, lm)) return lm;
  if (lt === 1 && lm === customMode(model)) return lm;
  return null;
}

function lightField(profile, controlId, model) {
  const mode = readEffect(profile, model);
  if (mode === null || mode === customMode(model)) return null;
  let offset = -1;
  if (controlId === 'backlight-brightness' && mode !== 0 && mode !== 15 && mode !== 17) {
    offset = 0;
  } else if (controlId === 'lighting-speed' && mode !== 0 && mode !== 1 && mode !== 15 && mode !== 17) {
    offset = 1;
  } else if (
    controlId === 'lighting-multicolor' &&
    [1, 2, 4, 5, 7, 8, 10, 11, 12, 13].includes(mode)
  ) {
    offset = 1;
  } else {
    return null;
  }
  const start = model.extended ? 85 : FIRST_BRIGHTNESS;
  return start + 2 * (mode - 1) + offset;
}

function readCurrent(controlId, profile, model) {
  switch (controlId) {
    case 'polling-rate': {
      const idx = profile[RATE] - 1;
      if (idx < 0 || idx >= RATES.length) return null;
      return Outcome.value(RATES[idx], [...RATES]);
    }
    case 'backlight-brightness': {
      const idx = lightField(profile, controlId, model);
      if (idx === null) return null;
      const raw = profile[idx];
      if (model.id === 'g75-pro-24g' && raw >= 1 && raw <= 9) return Outcome.value(raw);
      if (model.id !== 'g75-pro-24g' && model.extended) {
        if (raw === 4) return Outcome.value(100);
        if (raw >= 5 && raw <= 20 && raw % 5 === 0) return Outcome.value(raw * 5);
        return null;
      }
      if (model.id !== 'g75-pro-24g' && !model.extended && raw >= 1 && raw <= 4) {
        return Outcome.value(raw * 25);
      }
      return null;
    }
    case 'lighting-speed': {
      const idx = lightField(profile, controlId, model);
      if (idx === null) return null;
      const level = profile[idx] >>> 4;
      const [lo, hi] = speedBounds(model);
      return level >= lo && level <= hi ? Outcome.value(level) : null;
    }
    case 'lighting-multicolor': {
      const idx = lightField(profile, controlId, model);
      if (idx === null) return null;
      const mode = profile[idx] & 0x0f;
      return mode === 0 || mode === 7 ? Outcome.value(mode === 7) : null;
    }
    case 'lighting-mode': {
      const eff = readEffect(profile, model);
      return eff !== null ? Outcome.value(eff) : null;
    }
    case 'sleep-time': {
      const ticks = profile[sleepIdx(model)];
      return ticks <= 40 ? Outcome.value(ticks) : null;
    }
    case 'win-lock': {
      const val = profile[winLockIdx(model)];
      return val <= 1 ? Outcome.value(val === 1) : null;
    }
    case 'os-mode': {
      const raw = profile[osModeIdx(model)];
      if (raw === 0) return Outcome.value(0);
      if (raw === macCode(model)) return Outcome.value(2);
      return null;
    }
    case 'top-speed': {
      const latency = profile[latencyOffset(model)];
      return Outcome.value(model.id === 'z75-24g' ? latency !== 3 : latency === 0);
    }
    default:
      return null;
  }
}

function updateProfile(controlId, req, profile, model) {
  if (controlId === 'win-lock') {
    if (profile[osModeIdx(model)] !== 0 || typeof req.value !== 'boolean') return false;
    profile[winLockIdx(model)] = req.value ? 1 : 0;
    return true;
  }
  if (controlId === 'top-speed' || controlId === 'lighting-multicolor') {
    if (typeof req.value !== 'boolean') return false;
    if (controlId === 'top-speed') {
      if (model.id === 'z75-24g') {
        profile[latencyOffset(model)] = req.value ? 1 : 3;
        profile[3] = req.value ? 3 : 10;
      } else {
        profile[latencyOffset(model)] = req.value ? 0 : 2;
      }
    } else {
      const idx = lightField(profile, controlId, model);
      if (idx === null) return false;
      profile[idx] = (profile[idx] & 0xf0) | (req.value ? 7 : 0);
    }
    return true;
  }
  const target = typeof req.value === 'number' && Number.isInteger(req.value) ? req.value : null;
  if (target === null) return false;

  if (controlId === 'polling-rate') {
    const idx = RATES.indexOf(target);
    if (idx < 0) return false;
    profile[RATE] = idx + 1;
    return true;
  }
  if (controlId === 'backlight-brightness') {
    const idx = lightField(profile, controlId, model);
    if (idx === null) return false;
    if (model.id === 'g75-pro-24g' && target >= 1 && target <= 9) {
      profile[idx] = target;
      return true;
    }
    if (model.id !== 'g75-pro-24g' && target >= 25 && target <= 100 && target % 25 === 0) {
      profile[idx] = target / (model.extended ? 5 : 25);
      return true;
    }
    return false;
  }
  if (controlId === 'lighting-speed') {
    const [lo, hi] = speedBounds(model);
    if (target < lo || target > hi) return false;
    const idx = lightField(profile, controlId, model);
    if (idx === null) return false;
    profile[idx] = (profile[idx] & 0x0f) | (target << 4);
    return true;
  }
  if (controlId === 'lighting-mode') {
    if (target < 0 || target > 255 || !regularMode(model, target)) return false;
    profile[lightTypeIdx(model)] = 0;
    profile[lightModeIdx(model)] = target;
    return true;
  }
  if (controlId === 'sleep-time') {
    if (target < 0 || target > 40) return false;
    profile[sleepIdx(model)] = target;
    return true;
  }
  if (controlId === 'os-mode') {
    if (target !== 0 && target !== 2) return false;
    profile[osModeIdx(model)] = target === 2 ? macCode(model) : 0;
    if (target === 2) profile[winLockIdx(model)] = 0;
    return true;
  }
  return false;
}

export function applyPerformance(controlId, req, profile, model) {
  const reading = readCurrent(controlId, profile, model);
  if (!reading) return { ok: false };
  if (req.operation === 'read') return { ok: true, done: true, outcome: reading };
  if (!updateProfile(controlId, req, profile, model)) return { ok: false };
  return { ok: true, done: false };
}

export async function probe(ch) {
  const fp = await readFragments(ch, 5, 2);
  if (!fp) return Outcome.unavailable();
  const model = findKeyboard(fp);
  return Outcome.value(model ? model.id : 'unknown');
}

export async function run(ch, req) {
  const fp = await readFragments(ch, 5, 2);
  const model = findKeyboard(fp);
  if (!model || model.id !== req.modelId) return Outcome.unavailable();
  if (!controlAvailable(req.controlId, model, req.operation)) return Outcome.unavailable();

  if (req.controlId === 'connection') return Outcome.value('在线');
  if (req.controlId === 'polling-rate-reading') return Outcome.value(1000);
  if (req.controlId === 'battery') {
    const bytes = await readFragments(ch, 0x4a, 1);
    return bytes && bytes[0] <= 100 ? Outcome.value(bytes[0]) : Outcome.unavailable();
  }

  const maxFrags = Math.ceil(PERFORMANCE / FRAGMENT);
  const raw = await readFragments(ch, 0x44, maxFrags);
  if (!raw || raw.length < PERFORMANCE) return Outcome.unavailable();
  const profile = new Uint8Array(raw.subarray(0, PERFORMANCE));

  const res = applyPerformance(req.controlId, req, profile, model);
  if (!res.ok) return Outcome.unavailable();
  if (res.done) return res.outcome;

  const total = Math.ceil(profile.length / FRAGMENT);
  const state = { unrelated: 0 };
  for (let seq = 0; seq < total; seq++) {
    const chunk = profile.subarray(seq * FRAGMENT, Math.min((seq + 1) * FRAGMENT, profile.length));
    await ch.sendOutput(makeFrame(4, total, seq, chunk));
    if (!(await receive(ch, 4, seq, state))) return Outcome.unavailable();
  }
  return Outcome.submitted();
}
