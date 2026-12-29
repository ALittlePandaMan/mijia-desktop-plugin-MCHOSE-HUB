/**
 * MCHOSE HUB Feature (inverted 0x11/0x12) and 0x4D Input Mouse protocols (47 models).
 * 1:1 port of `hub_mouse.rs`.
 */
import { bytesEqual, Outcome, readU16LE, writeU16LE } from '../hid.mjs';

const FEATURE_PROBE = 'hub-feature-mouse';
const INPUT_PROBE = 'hub-input-mouse';
const RATES = [125, 500, 1000, 2000, 4000, 8000];
const INPUT_LOD_3955 = [7, 9, 12, 14, 17];

const Feature = 'feature';
const Input = 'input';

const MODELS = [
  { id: 'm7', pid: 0x0020, maxDpi: 26000, protocol: Feature },
  { id: 'm7-pro', pid: 0x0030, maxDpi: 26000, protocol: Feature },
  { id: 'm7-ultra', pid: 0x0031, maxDpi: 42000, protocol: Feature },
  { id: 'l7', pid: 0x00c0, maxDpi: 26000, protocol: Feature },
  { id: 'l7-pro', pid: 0x00b0, maxDpi: 26000, protocol: Feature },
  { id: 'l7-pro-plus', pid: 0x4015, maxDpi: 26000, protocol: Feature },
  { id: 'l7-ultra', pid: 0x00b1, maxDpi: 42000, protocol: Feature },
  { id: 'l7-ultra-plus', pid: 0x4016, maxDpi: 42000, protocol: Feature },
  { id: 'a7', pid: 0x0070, maxDpi: 26000, protocol: Feature },
  { id: 'a7-pro', pid: 0x0010, maxDpi: 26000, protocol: Feature },
  { id: 'a7-ultra', pid: 0x0011, maxDpi: 42000, protocol: Feature },
  { id: 'a7-ultra-re', pid: 0x4110, maxDpi: 42000, protocol: Feature },
  { id: 'a7-v2-pro', pid: 0x4018, maxDpi: 26000, protocol: Feature },
  { id: 'a7-v2-pro-plus', pid: 0x4023, maxDpi: 26000, protocol: Feature },
  { id: 'a7-v2-ultra', pid: 0x4019, maxDpi: 42000, protocol: Feature },
  { id: 'a7-v2-ultra-plus', pid: 0x4021, maxDpi: 42000, protocol: Feature },
  { id: 'a7x-ultra', pid: 0x4011, maxDpi: 42000, protocol: Feature },
  { id: 'k7-ultra', pid: 0x4150, maxDpi: 42000, protocol: Feature },
  { id: 'a5-v3', pid: 0x4022, maxDpi: 26000, protocol: Feature },
  { id: 'g3-ultra', pid: 0x4762, maxDpi: 26000, protocol: Feature },
  { id: 'a5-ultra', pid: 0x2b67, maxDpi: 26000, protocol: Feature },
  { id: 'a5-v2-ultra', pid: 0x1101, maxDpi: 26000, protocol: Feature },
  { id: 'ax5-v2-old', pid: 0x00a1, maxDpi: 42000, protocol: Feature },
  { id: 'ax5-v2-new', pid: 0x4010, maxDpi: 42000, protocol: Feature },
  { id: 'a5-v3-pro', pid: 0x4035, maxDpi: 26000, protocol: Input },
  { id: 'a5-v3-ultra', pid: 0x4042, maxDpi: 50000, protocol: Input },
  { id: 'a5-v3-ultra-plus', pid: 0x4026, maxDpi: 42000, protocol: Input },
  { id: 'a5-v3-ultra-plus-3955', pid: 0x4034, maxDpi: 50000, protocol: Input },
  { id: 'a7-v3', pid: 0x4030, maxDpi: 26000, protocol: Input },
  { id: 'a7-v3-pro', pid: 0x4031, maxDpi: 42000, protocol: Input },
  { id: 'a7-v3-pro-plus', pid: 0x4032, maxDpi: 42000, protocol: Input },
  { id: 'a7-v3-ultra', pid: 0x403d, maxDpi: 50000, protocol: Input },
  { id: 'a7-v3-ultra-plus', pid: 0x4033, maxDpi: 50000, protocol: Input },
  { id: 'a7-v3-x', pid: 0x403a, maxDpi: 50000, protocol: Input },
  { id: 'a7-magnetic', pid: 0x403f, maxDpi: 50000, protocol: Input },
  { id: 'k7-v2-pro', pid: 0x403b, maxDpi: 26000, protocol: Input },
  { id: 'k7-v2-pro-plus', pid: 0x4027, maxDpi: 42000, protocol: Input },
  { id: 'k7-v2-ultra', pid: 0x403c, maxDpi: 50000, protocol: Input },
  { id: 'k7-v2-ultra-plus', pid: 0x4028, maxDpi: 50000, protocol: Input },
  { id: 'k5-v2', pid: 0x4040, maxDpi: 42000, protocol: Input },
  { id: 'k5-pro', pid: 0x4037, maxDpi: 26000, protocol: Input },
  { id: 'k5-ultra', pid: 0x4038, maxDpi: 50000, protocol: Input },
  { id: 'r7-ultra', pid: 0x4036, maxDpi: 50000, protocol: Input },
  { id: 'v7', pid: 0x402a, maxDpi: 26000, protocol: Input },
  { id: 'v7-pro', pid: 0x403e, maxDpi: 42000, protocol: Input },
  { id: 'g3-v3', pid: 0x4029, maxDpi: 18000, protocol: Input },
  { id: 'g3-s', pid: 0x4041, maxDpi: 18000, protocol: Input },
];

const MODELS_BY_ID = new Map(MODELS.map((m) => [m.id, m]));

const LOD_3955_SET = new Set([
  'a5-v3-ultra',
  'a5-v3-ultra-plus-3955',
  'a7-v3-ultra',
  'a7-v3-ultra-plus',
  'a7-v3-x',
  'a7-magnetic',
  'k7-v2-ultra',
  'k7-v2-ultra-plus',
  'k5-ultra',
  'r7-ultra',
]);
const LOD_2_SET = new Set([
  'a5-v3-pro',
  'a7-v3',
  'k7-v2-pro',
  'k5-pro',
  'v7',
  'g3-v3',
  'g3-s',
]);
const LOD_3_SET = new Set([
  'a5-v3-ultra-plus',
  'a7-v3-pro',
  'a7-v3-pro-plus',
  'k7-v2-pro-plus',
  'k5-v2',
  'v7-pro',
]);

async function featureQuery(ch, id, command, length) {
  const report = new Uint8Array(length);
  report.fill(0xff);
  report[0] = id;
  report[1] = (~command) & 0xff;
  await ch.sendFeature(report);
  const invCmd = (~command) & 0xff;
  for (let attempt = 0; attempt <= 6; attempt++) {
    const reply = await ch.getFeature(id, length);
    if (!reply) return null;
    if (reply[1] === invCmd) {
      const out = new Uint8Array(length - 2);
      for (let i = 2; i < length; i++) out[i - 2] = (~reply[i]) & 0xff;
      return out;
    }
  }
  return null;
}

function makeInputFrame(command, data = []) {
  const report = new Uint8Array(64);
  report.set([0x4d, 1, 1, data.length, command & 0xff, (command >>> 8) & 0xff, 0, 0], 0);
  const end = 8 + data.length;
  for (let i = 0; i < data.length; i++) report[8 + i] = data[i];
  let xor = 0;
  for (let i = 2; i < end; i++) xor ^= report[i];
  report[end] = xor;
  return report;
}

async function inputQuery(ch, command, data = []) {
  await ch.sendOutput(makeInputFrame(command, data));
  const lo = command & 0xff;
  const hi = (command >>> 8) & 0xff;
  for (let attempt = 0; attempt <= 6; attempt++) {
    const reply = await ch.receiveInput(0x4d, 64);
    if (!reply) return null;
    if (reply[4] !== lo || reply[5] !== hi) continue;
    const end = 8 + reply[3];
    if (end >= reply.length || reply[1] !== 1 || reply[2] !== 1 || reply[6] !== 0 || reply[7] !== 0) {
      return null;
    }
    let xor = 0;
    for (let i = 2; i <= end; i++) xor ^= reply[i];
    if (xor !== 0) return null;
    return reply.subarray(8, end);
  }
  return null;
}

function mouseByIdentity(protocol, data) {
  if (!data || data.length < 4) return null;
  const vendor = readU16LE(data, 0);
  const pid = readU16LE(data, 2);
  let knownVendor = false;
  if (protocol === Feature) {
    knownVendor = pid === 0x4762 ? vendor === 0x0bda : vendor === 0x3837 || vendor === 0x5253 || vendor === 0x41e4;
  } else {
    knownVendor = vendor === 0x3837;
  }
  if (!knownVendor) return null;
  return MODELS.find((m) => m.protocol === protocol && m.pid === pid) || null;
}

async function readIdentity(ch, protocol) {
  if (protocol === Feature) {
    const info = await featureQuery(ch, 0x11, 0x06, 21);
    if (!info || info.length < 10) return null;
    const mode = info[8] >>> 5;
    const online = mode === 0 || (mode === 1 && (info[8] & 0x10) !== 0);
    let mouse = mouseByIdentity(Feature, info);
    if (!mouse && mode === 1) {
      const paired = await featureQuery(ch, 0x11, 0x03, 21);
      if (!paired) return null;
      if (paired[0] !== 0) {
        mouse = mouseByIdentity(Feature, paired.subarray(1));
      }
    }
    return { mouse, online, battery: info[9], wireless: mode === 1 };
  }
  const info = await inputQuery(ch, 0x0900, []);
  if (!info || info.length < 14) return null;
  return {
    mouse: mouseByIdentity(Input, info),
    online: info[10] === 1 || info[10] === 2,
    battery: info[12],
    wireless: info[10] === 2,
  };
}

function featureRates(model, productId) {
  let count = 3;
  if (
    ((model.id === 'a5-ultra' || model.id === 'a5-v2-ultra' || model.id === 'g3-ultra') &&
      productId === 0x100c) ||
    (model.id === 'a5-v2-ultra' && productId === 0x1102)
  ) {
    count = 5;
  } else if (productId === 0x100a || productId === 0x1021) {
    count = 3;
  } else if (
    (model.id === 'a5-v3' && productId === 0x100b) ||
    ((model.id === 'a7-v2-pro' ||
      model.id === 'a7-v2-pro-plus' ||
      model.id === 'a7-v2-ultra' ||
      model.id === 'a7-v2-ultra-plus') &&
      productId === 0x100b) ||
    (model.id === 'a7x-ultra' && productId === 0x1009) ||
    (model.id === 'k7-ultra' && productId === 0x1001) ||
    productId === 0x1020
  ) {
    count = 6;
  } else if (model.id === 'm7' || model.id === 'l7' || model.id === 'a7') {
    count = 3;
  } else if (productId === model.pid) {
    count = 6;
  } else {
    count = 3;
  }
  return RATES.slice(0, count);
}

function inputDpiSlot(control) {
  if (!control.startsWith('dpi-stage-')) return null;
  const n = Number(control.slice('dpi-stage-'.length));
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n - 1 : null;
}

function dpiValue(bytes, offset, model) {
  if (offset + 2 > bytes.length) return null;
  const dpi = readU16LE(bytes, offset);
  return dpi >= 50 && dpi <= model.maxDpi ? dpi : null;
}

function inputRates(model) {
  if (model.id === 'v7' || model.id === 'v7-pro' || model.id === 'g3-v3' || model.id === 'g3-s') {
    return RATES.slice(0, 3);
  }
  return RATES;
}

function rateIndex(code) {
  if (code === 0) return 0;
  if (code === 1) return 1;
  if (code >= 2 && code <= 6) return code - 1;
  return null;
}

function inputLodOptions(model) {
  if (LOD_3955_SET.has(model.id)) return INPUT_LOD_3955;
  if (LOD_2_SET.has(model.id)) return [10, 20];
  if (LOD_3_SET.has(model.id)) return [7, 10, 20];
  return null;
}

function withScope(outcome, scope) {
  if (!outcome.ok) return outcome;
  return { ...outcome, scope };
}

async function featurePowerSetting(ch, req, profile) {
  const read = req.operation === 'read';
  const num = typeof req.value === 'number' && Number.isInteger(req.value) ? req.value : null;
  let payload = null;
  if (req.controlId === 'debounce' && profile[18] <= 20) {
    if (read) return Outcome.value(profile[18]);
    if (num === null || num < 0 || num > 20) return Outcome.unavailable();
    payload = [0x43, num];
  } else if (
    (req.controlId === 'sensor-sleep-time' || req.controlId === 'sensor-sleep-enabled') &&
    profile[19] <= 20
  ) {
    if (read) {
      return Outcome.value(req.controlId === 'sensor-sleep-time' ? profile[19] : profile[19] !== 0);
    }
    let time = 0;
    if (req.controlId === 'sensor-sleep-time') {
      if (num === null || num < 1 || num > 20) return Outcome.unavailable();
      time = num;
    } else if (typeof req.value === 'boolean') {
      time = req.value ? (profile[19] === 0 ? 3 : profile[19]) : 0;
    } else {
      return Outcome.unavailable();
    }
    payload = [0x0a, time !== 0 ? 1 : 0, time];
  } else {
    return Outcome.unavailable();
  }
  const report = new Uint8Array(21);
  report.fill(0xff);
  report[0] = 0x11;
  for (let i = 0; i < payload.length; i++) report[i + 1] = (~payload[i]) & 0xff;
  await ch.sendFeature(report);
  return Outcome.submitted();
}

async function featureDpi(ch, req, model, profile, stage, slot) {
  const count = profile[16];
  const x = profile.subarray(4, 16);
  const y = profile.subarray(51, 63);
  const usbStage = profile[1] & 15;
  const radioStage = profile[2] & 15;
  if (usbStage >= count || radioStage >= count) return Outcome.unavailable();

  const data = new Uint8Array(30);
  data.set([0x40, usbStage, radioStage, profile[3]], 0);
  data.set(x, 4);
  data.set([profile[16], 255], 16);
  data.set(y, 18);

  const read = req.operation === 'read';
  const target = typeof req.value === 'number' && Number.isInteger(req.value) ? req.value : null;
  const c = req.controlId;

  if (c === 'dpi-stage' && read) {
    const opts = [];
    for (let i = 1; i <= count; i++) opts.push(i);
    return Outcome.value(stage + 1, opts);
  }
  if (c === 'dpi-stage') {
    if (target === null || target < 1 || target > count) return Outcome.unavailable();
    data[slot] = target - 1;
  } else if (c === 'dpi-stage-count' && read) {
    return Outcome.value(count);
  } else if (c === 'dpi-stage-count') {
    if (count >= 6 || target !== count + 1) return Outcome.unavailable();
    for (const start of [4, 18]) {
      const from = start + stage * 2;
      if (dpiValue(data, from, model) === null) return Outcome.unavailable();
      data[start + count * 2] = data[from];
      data[start + count * 2 + 1] = data[from + 1];
    }
    data[16] += 1;
  } else if (c === 'dpi-stage-remove') {
    if (read || count <= 1 || target !== stage + 1) return Outcome.unavailable();
    for (const start of [4, 18]) {
      const from = start + (stage + 1) * 2;
      data.copyWithin(from - 2, from, start + count * 2);
    }
    for (let idx = 1; idx <= 2; idx++) {
      if (data[idx] > stage) data[idx] -= 1;
      else data[idx] = Math.min(data[idx], count - 2);
    }
    data[16] -= 1;
  } else {
    const slotOverride = inputDpiSlot(c);
    if (c.startsWith('dpi-stage-') && slotOverride === null) return Outcome.unavailable();
    const targetStage = slotOverride !== null ? slotOverride : stage;
    if (targetStage >= count) return Outcome.unavailable();
    const off = targetStage * 2;
    const cur = dpiValue(x, off, model);
    if (cur === null || x[off] !== y[off] || x[off + 1] !== y[off + 1]) {
      return Outcome.unavailable();
    }
    if (read) return Outcome.value(cur);
    if (target === null || target < 200 || target > model.maxDpi) return Outcome.unavailable();
    for (const start of [4, 18]) {
      writeU16LE(data, start + off, target);
    }
  }

  const report = new Uint8Array(65);
  report.fill(0xff);
  report[0] = 0x12;
  for (let i = 0; i < data.length; i++) report[i + 1] = (~data[i]) & 0xff;
  await ch.sendFeature(report);
  return Outcome.submitted();
}

async function featureControl(ch, req, model, wireless) {
  const profile = await featureQuery(ch, 0x12, 0x67, 65);
  if (!profile) return Outcome.unavailable();
  const slot = wireless ? 2 : 1;
  const active = profile[slot];
  const stage = active & 15;
  if (profile[16] < 1 || profile[16] > 6 || stage >= profile[16]) return Outcome.unavailable();

  const c = req.controlId;
  const scope = `${model.id}-${wireless ? 'radio' : 'usb'}-${profile[0]}`;
  if (
    c === 'dpi-stage' ||
    c === 'dpi-stage-count' ||
    c === 'dpi-stage-remove' ||
    inputDpiSlot(c) !== null
  ) {
    return withScope(await featureDpi(ch, req, model, profile, stage, slot), scope);
  }
  if (c === 'dpi') {
    return featureDpi(ch, req, model, profile, stage, slot);
  }
  if (c === 'debounce' || c === 'sensor-sleep-time' || c === 'sensor-sleep-enabled') {
    return withScope(await featurePowerSetting(ch, req, profile), scope);
  }
  if (c === 'polling-rate') {
    const rate = RATES[active >>> 4];
    if (rate === undefined) return Outcome.unavailable();
    const available = featureRates(model, req.hidProductId);
    if (req.operation === 'read') {
      return Outcome.value(rate, [...available], scope);
    }
    const idx = available.indexOf(req.value);
    if (idx < 0) return Outcome.unavailable();
    const usb = wireless ? 0 : idx;
    const radio = wireless ? idx : 0;
    const report = new Uint8Array(21);
    report.fill(0xff);
    report[0] = 0x11;
    report[1] = (~0x41) & 0xff;
    report[2] = (~usb) & 0xff;
    report[3] = (~radio) & 0xff;
    await ch.sendFeature(report);
    return Outcome.submitted(scope);
  }
  return Outcome.unavailable();
}

async function checkInputBaseline(ch, model, wireless, baseline) {
  const active = await inputQuery(ch, 0x0002, []);
  if (!active || !bytesEqual(active, baseline)) return false;
  const dev = await readIdentity(ch, Input);
  return Boolean(
    dev && dev.wireless === wireless && dev.online && dev.mouse && dev.mouse.id === model.id
  );
}

async function inputStageTable(ch, profile) {
  const dpi = await inputQuery(ch, 0x0003, [profile[0], 0]);
  const stage = profile[1] & 15;
  if (
    !dpi ||
    dpi.length < 17 ||
    dpi[0] !== profile[0] ||
    dpi[1] !== 0 ||
    dpi[2] < 1 ||
    dpi[2] > 6 ||
    dpi[3] !== stage ||
    stage >= dpi[2] ||
    dpi[4] > 1
  ) {
    return null;
  }
  return { dpi: new Uint8Array(dpi), stage };
}

async function submitInput(ch, command, data) {
  return (await inputQuery(ch, command, data)) !== null ? Outcome.submitted() : Outcome.unavailable();
}

async function inputDpiControl(ch, req, model, wireless, profile, slot) {
  const table = await inputStageTable(ch, profile);
  if (!table) return Outcome.unavailable();
  const count = table.dpi[2];
  const stage = slot !== null ? slot : table.stage;
  if (stage >= count || table.dpi[4] !== 0) return Outcome.unavailable();
  const cur = dpiValue(table.dpi, 5 + stage * 2, model);
  if (cur === null) return Outcome.unavailable();
  if (!(await checkInputBaseline(ch, model, wireless, profile))) return Outcome.unavailable();
  if (req.operation === 'read') return Outcome.value(cur);
  const target = typeof req.value === 'number' && Number.isInteger(req.value) ? req.value : null;
  if (target === null || target < 200 || target > model.maxDpi || target % 50 !== 0) {
    return Outcome.unavailable();
  }
  return submitInput(ch, 0x0104, [profile[0], stage, 0, target & 0xff, (target >>> 8) & 0xff]);
}

async function inputDpiCount(ch, req, model, wireless, profile) {
  const table = await inputStageTable(ch, profile);
  if (!table) return Outcome.unavailable();
  const count = table.dpi[2];
  const active = table.stage;
  if (!(await checkInputBaseline(ch, model, wireless, profile))) return Outcome.unavailable();
  if (req.operation === 'read' && req.controlId === 'dpi-stage-count') return Outcome.value(count);
  if (req.operation !== 'write' || table.dpi[4] !== 0) return Outcome.unavailable();

  const target = typeof req.value === 'number' && Number.isInteger(req.value) ? req.value : null;
  const data = new Uint8Array(17);
  data[0] = profile[0];
  data.set(table.dpi.subarray(5, 17), 5);
  if (req.controlId === 'dpi-stage-count' && count < 6 && target === count + 1) {
    const from = 5 + active * 2;
    const to = 5 + count * 2;
    if (dpiValue(data, from, model) === null) return Outcome.unavailable();
    data[to] = data[from];
    data[to + 1] = data[from + 1];
    data[3] = count + 1;
    data[4] = active;
  } else if (req.controlId === 'dpi-stage-remove' && count > 1 && target === active + 1) {
    const from = 5 + (active + 1) * 2;
    const end = 5 + count * 2;
    data.copyWithin(from - 2, from, end);
    data[3] = count - 1;
    data[4] = Math.min(active, count - 2);
  } else {
    return Outcome.unavailable();
  }
  return submitInput(ch, 0x0103, data);
}

async function inputControl(ch, req, model, wireless) {
  const rawProfile = await inputQuery(ch, 0x0002, []);
  if (!rawProfile || rawProfile.length < 9 || rawProfile[0] > 2) return Outcome.unavailable();
  const profile = new Uint8Array(rawProfile);
  let scope = `${model.id}-${wireless ? 'radio' : 'usb'}-${profile[0]}`;
  const c = req.controlId;
  if (c === 'dpi' || c === 'dpi-reading') scope += `-${profile[1] & 15}`;

  const slot = inputDpiSlot(c);
  if (slot !== null) {
    return withScope(await inputDpiControl(ch, req, model, wireless, profile, slot), scope);
  }

  const write = req.operation === 'write';
  const num = typeof req.value === 'number' && Number.isInteger(req.value) ? req.value : null;
  const data = new Uint8Array(19);
  data.set(profile.subarray(0, Math.min(profile.length, data.length)), 0);

  if (c === 'dpi' || c === 'dpi-reading') {
    if (c === 'dpi-reading' && write) return Outcome.unavailable();
    return withScope(await inputDpiControl(ch, req, model, wireless, profile, null), scope);
  }
  if (c === 'dpi-stage-count' || c === 'dpi-stage-remove') {
    return withScope(await inputDpiCount(ch, req, model, wireless, profile), scope);
  }
  if (c === 'polling-rate' || c === 'polling-rate-reading') {
    const rates = inputRates(model);
    const rSlot = wireless ? 2 : 1;
    const idx = rateIndex(profile[rSlot] >>> 4);
    if (idx === null || idx >= rates.length) return Outcome.unavailable();
    const cur = rates[idx];
    if (!write) {
      return c === 'polling-rate-reading'
        ? Outcome.value(cur, null, scope)
        : Outcome.value(cur, [...rates], scope);
    }
    if (c === 'polling-rate-reading') return Outcome.unavailable();
    const nextIdx = rates.indexOf(num);
    if (nextIdx < 0) return Outcome.unavailable();
    const encoded = nextIdx === 0 ? 0 : nextIdx + 1;
    data[rSlot] = (data[rSlot] & 15) | (encoded << 4);
  } else if (c === 'dpi-stage' || c === 'dpi-stage-reading') {
    const table = await inputStageTable(ch, profile);
    if (!table) return Outcome.unavailable();
    if (!write) {
      if (!(await checkInputBaseline(ch, model, wireless, profile))) return Outcome.unavailable();
      if (c === 'dpi-stage-reading') return Outcome.value(table.stage + 1, null, scope);
      if (table.dpi[4] !== 0) return Outcome.unavailable();
      const opts = [];
      for (let i = 1; i <= table.dpi[2]; i++) opts.push(i);
      return Outcome.value(table.stage + 1, opts, scope);
    }
    if (table.dpi[4] !== 0 || c === 'dpi-stage-reading') return Outcome.unavailable();
    if (num === null || num < 1 || num > table.dpi[2]) return Outcome.unavailable();
    const stage = num - 1;
    data[1] = (data[1] & 0xf0) | stage;
    data[2] = (data[2] & 0xf0) | stage;
  } else if (c === 'lod') {
    const options = inputLodOptions(model);
    if (!options) return Outcome.unavailable();
    const separate = options === INPUT_LOD_3955;
    const start = options.length === 2 ? 1 : 0;
    let index;
    if (separate) {
      const rep = await inputQuery(ch, 0x0009, [profile[0]]);
      if (!rep || rep.length < 1) return Outcome.unavailable();
      index = rep[0];
    } else {
      index = (profile[5] >>> 5) & 3;
    }
    const optIdx = index - start;
    if (optIdx < 0 || optIdx >= options.length) return Outcome.unavailable();
    if (!write) {
      if (!(await checkInputBaseline(ch, model, wireless, profile))) return Outcome.unavailable();
      return Outcome.value(options[optIdx], null, scope);
    }
    const pos = options.indexOf(num);
    if (pos < 0) return Outcome.unavailable();
    const target = pos + start;
    if (separate) {
      if (!(await checkInputBaseline(ch, model, wireless, profile))) return Outcome.unavailable();
      return withScope(await submitInput(ch, 0x0109, [profile[0], target]), scope);
    }
    data[5] = (data[5] & ~0x60) | (target << 5);
  } else if (
    (c === 'sensor-sleep-time' || c === 'sensor-sleep-enabled') &&
    profile[3] <= 20
  ) {
    const enabled = (profile[4] & 1) === 0 && profile[3] !== 0;
    if (!write) {
      return Outcome.value(c === 'sensor-sleep-time' ? profile[3] : enabled, null, scope);
    }
    if (c === 'sensor-sleep-time') {
      if (num === null || num < 1 || num > 20) return Outcome.unavailable();
      data[3] = num;
      data[4] &= ~1;
    } else if (typeof req.value === 'boolean') {
      if (req.value) {
        data[4] &= ~1;
        if (data[3] === 0) data[3] = 3;
      } else {
        data[4] |= 1;
      }
    } else {
      return Outcome.unavailable();
    }
  } else if (c === 'debounce-left' || c === 'debounce-right') {
    const idx = c === 'debounce-left' ? 7 : 8;
    if (!write) {
      return profile[idx] >= 1 && profile[idx] <= 20
        ? Outcome.value(profile[idx], null, scope)
        : Outcome.unavailable();
    }
    if (num === null || num < 1 || num > 20) return Outcome.unavailable();
    data[idx] = num;
  } else if (
    (c === 'motion-sync' || c === 'angle-snapping' || c === 'ripple-control') &&
    model.id !== 'g3-v3' &&
    model.id !== 'g3-s'
  ) {
    const bit = c === 'motion-sync' ? 0x10 : c === 'angle-snapping' ? 8 : 4;
    if (!write) return Outcome.value((profile[5] & bit) !== 0, null, scope);
    if (typeof req.value !== 'boolean') return Outcome.unavailable();
    data[5] = (data[5] & ~bit) | (req.value ? bit : 0);
  } else {
    return Outcome.unavailable();
  }

  if (!(await checkInputBaseline(ch, model, wireless, profile))) return Outcome.unavailable();
  return withScope(await submitInput(ch, 0x0102, data), scope);
}

export async function dispatch(ch, req) {
  if (
    req.operation === 'write' &&
    (req.controlId === 'connection' ||
      req.controlId === 'battery' ||
      req.controlId === 'identify' ||
      req.controlId.endsWith('-reading'))
  ) {
    return Outcome.unavailable();
  }
  if (req.controlId === 'identify' && req.operation === 'read') {
    const protocol =
      req.modelId === FEATURE_PROBE ? Feature : req.modelId === INPUT_PROBE ? Input : null;
    if (!protocol) return Outcome.unavailable();
    const found = await readIdentity(ch, protocol);
    if (!found) return Outcome.unavailable();
    return Outcome.value(found.mouse ? found.mouse.id : 'unknown');
  }
  const model = MODELS_BY_ID.get(req.modelId);
  if (!model) return Outcome.unavailable();
  const found = await readIdentity(ch, model.protocol);
  if (!found || !found.mouse || found.mouse.id !== model.id) return Outcome.unavailable();
  if (req.controlId === 'connection' && req.operation === 'read') {
    return Outcome.value(found.online ? '在线' : '离线');
  }
  if (!found.online) return Outcome.unavailable();
  if (req.controlId === 'battery' && req.operation === 'read') {
    return found.battery <= 100 ? Outcome.value(found.battery) : Outcome.unavailable();
  }
  return model.protocol === Input
    ? inputControl(ch, req, model, found.wireless)
    : featureControl(ch, req, model, found.wireless);
}
