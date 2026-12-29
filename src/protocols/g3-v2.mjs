/**
 * G3 A / G3 V2 / G3 V2 Pro / G7 / G7 Pro / A7e / A7e Pro USB & 2.4G protocol (55/AA, 65 bytes).
 * 1:1 port of `g3_v2.rs`.
 */
import { Outcome, readU16LE, writeU16LE } from '../hid.mjs';

const LENGTH = 65;
const RATES = [125, 250, 500, 1000];
const STATUS = [0x55, 0xed];
const VERSION = [0x55, 0x03];
const BATTERY = [0x55, 0x30, 0xa5, 0x0b, 0x2e, 1, 1, 1];
const PROFILE = [0x55, 0x0e, 0xa5, 0x0b, 0x30, 1, 1, 1];
const SUBMIT = [0x55, 0x0f, 0xae, 0x0a, 0x30, 1, 1, 1];

function parseModel(id) {
  let wireless = false;
  let family = null;
  if (id.endsWith('-usb')) {
    family = id.slice(0, -4);
  } else if (id.endsWith('-24g')) {
    family = id.slice(0, -4);
    wireless = true;
  } else {
    return null;
  }
  let maxDpi;
  if (family === 'g3-a' || family === 'g3-v2' || family === 'g7' || family === 'a7e' || family === 'a7e-pro') {
    maxDpi = 12000;
  } else if (family === 'g3-v2-pro' || family === 'g7-pro') {
    maxDpi = 26000;
  } else {
    return null;
  }
  return {
    wireless,
    maxDpi,
    sensorTuning: family !== 'g3-v2',
    rotation: family === 'g3-v2-pro' || family === 'g7-pro',
  };
}

export function supports(id) {
  return parseModel(id) !== null;
}

async function exchange(ch, data) {
  const frame = new Uint8Array(LENGTH);
  for (let i = 0; i < data.length; i++) frame[1 + i] = data[i];
  await ch.sendOutput(frame);
  for (let attempt = 0; attempt <= 6; attempt++) {
    const reply = await ch.receiveInput(0, LENGTH);
    if (!reply) return null;
    if (reply[1] === 0xaa && reply[2] === data[1]) {
      return reply.subarray(1);
    }
  }
  return null;
}

function dpiOffset(stage) {
  return 13 + (stage - 1) * 2;
}

function dpiSetting(data, stage, maxDpi, target, write) {
  const offset = dpiOffset(stage);
  const current = readU16LE(data, offset);
  if (current < 200 || current > maxDpi) return null;
  if (write) {
    if (!Number.isInteger(target) || target < 200 || target > maxDpi) return null;
    writeU16LE(data, offset, target);
  }
  return Outcome.value(current);
}

function settingByte(data, idx, target, min, max, write) {
  const current = data[idx];
  if (current < min || current > max) return null;
  if (write) {
    if (!Number.isInteger(target) || target < min || target > max) return null;
    data[idx] = target;
  }
  return Outcome.value(data[idx]);
}

function toggleBit(data, idx, mask, target, write) {
  if (write) {
    if (typeof target !== 'boolean') return null;
    data[idx] = (data[idx] & ~mask) | (target ? mask : 0);
  }
  return Outcome.value((data[idx] & mask) !== 0);
}

export async function run(ch, req) {
  const model = parseModel(req.modelId);
  if (!model) return Outcome.unavailable();
  let wireless = model.wireless;
  if (model.wireless) {
    const status = await exchange(ch, STATUS);
    if (!status) return Outcome.unavailable();
    if (status[8] === 0) {
      // online wireless
    } else if (status[8] === 1 && req.controlId === 'connection' && req.operation === 'read') {
      return Outcome.value('离线');
    } else if (status[8] === 2) {
      wireless = false;
    } else {
      return Outcome.unavailable();
    }
  }

  if (req.controlId === 'connection' && req.operation === 'read') {
    if (!(await exchange(ch, BATTERY))) return Outcome.unavailable();
    return Outcome.value('在线');
  }
  if (req.controlId === 'battery' && req.operation === 'read') {
    const rep = await exchange(ch, BATTERY);
    if (!rep) return Outcome.unavailable();
    const level = rep[8];
    return level <= 100 ? Outcome.value(level) : Outcome.unavailable();
  }

  const control = req.controlId;
  if (control === 'sensor-angle') {
    if (!model.rotation) return Outcome.unavailable();
    const fw = await exchange(ch, VERSION);
    if (!fw) return Outcome.unavailable();
    let verStr = '';
    for (let i = 23; i < 26; i++) {
      if (fw[i] < 0x30 || fw[i] > 0x39) return Outcome.unavailable();
      verStr += String.fromCharCode(fw[i]);
    }
    if (verStr < '235') return Outcome.unavailable();
  }

  const profile = await exchange(ch, PROFILE);
  if (!profile) return Outcome.unavailable();
  const count = profile[11];
  const stage = profile[12];
  if (count < 1 || count > 6 || stage < 1 || stage > count) return Outcome.unavailable();

  const data = new Uint8Array(64);
  data.set(SUBMIT, 0);
  data.set(profile.subarray(10, 25), 10);
  data.set(profile.subarray(48, 54), 48);
  data[55] = profile[55];

  const write = req.operation === 'write';
  const targetNum = typeof req.value === 'number' && Number.isInteger(req.value) ? req.value : null;
  let result = null;

  if (control === 'dpi-stage') {
    if (!write) {
      const opts = [];
      for (let i = 1; i <= count; i++) opts.push(i);
      return Outcome.value(stage, opts);
    }
    result = settingByte(data, 12, targetNum, 1, count, write);
  } else if (control === 'dpi-stage-count') {
    if (write) {
      if (count === 6 || targetNum !== count + 1) return Outcome.unavailable();
      const src = dpiOffset(stage);
      const dst = dpiOffset(count + 1);
      data[dst] = data[src];
      data[dst + 1] = data[src + 1];
      data[11] = count + 1;
    }
    result = Outcome.value(count);
  } else if (control === 'dpi-stage-remove') {
    if (!write || count <= 1 || targetNum !== stage) return Outcome.unavailable();
    if (stage < count) {
      const start = dpiOffset(stage + 1);
      const end = dpiOffset(count) + 2;
      data.copyWithin(dpiOffset(stage), start, end);
    }
    data[11] = count - 1;
    data[12] = Math.min(stage, count - 1);
    result = Outcome.value(stage);
  } else if (control === 'dpi') {
    result = dpiSetting(data, stage, model.maxDpi, targetNum, write);
  } else if (control === 'polling-rate') {
    if (wireless) {
      const idx = data[10] - 1;
      if (idx < 0 || idx >= RATES.length) return Outcome.unavailable();
      const rate = RATES[idx];
      if (write) {
        const nextIdx = RATES.indexOf(targetNum);
        if (nextIdx < 0) return Outcome.unavailable();
        data[10] = nextIdx + 1;
      }
      result = Outcome.value(rate, [...RATES]);
    } else if (!write) {
      result = Outcome.value(1000, [1000]);
    } else {
      return Outcome.unavailable();
    }
  } else if (control === 'debounce') {
    result = settingByte(data, 51, targetNum, 0, 20, write);
  } else if (control === 'sensor-sleep-time') {
    result = settingByte(data, 52, targetNum, 0, 100, write);
  } else if (control === 'scroll-direction') {
    result = settingByte(data, 48, targetNum, 0, 1, write);
  } else if (control === 'lod' && model.sensorTuning) {
    result = settingByte(data, 49, targetNum, 1, 2, write);
  } else if (control === 'angle-snapping' && model.sensorTuning) {
    result = toggleBit(data, 50, 1, req.value, write);
  } else if (control === 'ripple-control' && model.sensorTuning) {
    result = toggleBit(data, 50, 16, req.value, write);
  } else if (control === 'motion-sync' && model.sensorTuning) {
    result = toggleBit(data, 50, 32, req.value, write);
  } else if (control === 'high-speed-mode' && model.sensorTuning) {
    result = toggleBit(data, 53, 1, req.value, write);
  } else if (control === 'sensor-angle') {
    let encoded = data[55] >= 128 ? data[55] - 256 : data[55];
    if (encoded < -30 || encoded > 30) return Outcome.unavailable();
    if (write) {
      if (targetNum === null || targetNum < -30 || targetNum > 30) return Outcome.unavailable();
      encoded = targetNum;
      data[55] = encoded & 0xff;
    }
    result = Outcome.value(encoded);
  } else if (control.startsWith('dpi-stage-')) {
    const slot = Number(control.slice('dpi-stage-'.length));
    if (!Number.isInteger(slot) || slot < 1 || slot > count) return Outcome.unavailable();
    result = dpiSetting(data, slot, model.maxDpi, targetNum, write);
  } else {
    return Outcome.unavailable();
  }

  if (!result) return Outcome.unavailable();
  if (!write) return result;

  const active = data[12];
  if (!dpiSetting(data, active, model.maxDpi, null, false)) return Outcome.unavailable();
  if (!(await exchange(ch, data))) return Outcome.unavailable();
  return Outcome.submitted();
}
