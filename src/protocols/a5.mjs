/**
 * Legacy A5 / A5 PRO 4K / A5 PRO MAX 4K USB & 2.4G mouse protocol (Report ID 8, 17 bytes).
 * 1:1 port of `a5.rs`.
 */
import { bytesEqual, Outcome } from '../hid.mjs';

const REPORT = 8;
const LENGTH = 17;
const RATES = [
  [125, 8],
  [250, 4],
  [500, 2],
  [1000, 1],
  [2000, 16],
  [4000, 32],
];

const MAX_DPI_STAGES = 6;
const DPI_STAGE_COUNT = 0x02;
const DPI_STAGE = 0x04;
const DPI_LIGHT_MODE = 0x4c;
const DPI_LIGHT_BRIGHTNESS = 0x4e;
const DPI_LIGHT_SPEED = 0x50;
const DPI_LIGHT_ENABLED = 0x52;
const SENSOR_SLEEP_ENABLED = 0xb5;
const SENSOR_SLEEP_TIME = 0xb7;
const SENSOR_MODE = 0xb9;
const READ_BATTERY = 0x04;
const SET_LONG_RANGE = 0x16;
const GET_LONG_RANGE = 0x17;
const SLEEP_TICKS = [3, 6, 30, 60, 90, 120, 150, 180, 210, 240];
const DPI_BRIGHTNESS_VALUES = [16, 30, 60, 90, 128, 150, 180, 210, 230, 255];

const WIRELESS_MODELS = ['a5-24g', 'a5-pro-24g', 'a5-pro-max-24g'];
const WIRED_MODELS = ['a5-usb', 'a5-pro-usb', 'a5-pro-max-usb'];

function checksum(bytes, len = bytes.length) {
  let sum = 0x55;
  for (let i = 0; i < len; i++) {
    sum = (sum - bytes[i]) & 0xff;
  }
  return sum;
}

function makeFrame(command, address, count, payload = []) {
  const frame = new Uint8Array(LENGTH);
  frame[0] = REPORT;
  frame[1] = command;
  frame[2] = 0;
  frame[3] = (address >>> 8) & 0xff;
  frame[4] = address & 0xff;
  frame[5] = count;
  for (let i = 0; i < payload.length; i++) frame[6 + i] = payload[i];
  frame[16] = checksum(frame, 16);
  return frame;
}

async function exchange(ch, request) {
  const command = request[1];
  const exactEcho = command === 7 ? request : null;
  await ch.sendOutput(request);
  for (let attempt = 0; attempt <= 8; attempt++) {
    const reply = await ch.receiveInput(REPORT, LENGTH);
    if (!reply) return null;
    if (checksum(reply, LENGTH) !== 0) return null;
    if (reply[1] === 0x0a) continue;
    if (reply[1] !== command) return null;
    if (exactEcho && !bytesEqual(reply, exactEcho)) return null;
    return reply;
  }
  return null;
}

async function readMem(ch, address, count) {
  const reply = await exchange(ch, makeFrame(8, address, count));
  if (!reply) return null;
  if (reply[5] !== count || reply[3] !== ((address >>> 8) & 0xff) || reply[4] !== (address & 0xff)) {
    return null;
  }
  return reply.subarray(6, 6 + count);
}

async function writeMem(ch, address, bytes) {
  const reply = await exchange(ch, makeFrame(7, address, bytes.length, bytes));
  return reply !== null;
}

async function commandReply(ch, command, outgoing, count) {
  const reply = await exchange(ch, makeFrame(command, 0, outgoing.length, outgoing));
  if (!reply) return null;
  if (reply[2] !== 0 || reply[3] !== 0 || reply[4] !== 0 || reply[5] !== count) return null;
  return reply.subarray(6, 6 + count);
}

async function readByte(ch, address) {
  const bytes = await readMem(ch, address, 2);
  if (!bytes || checksum(bytes, 2) !== 0) return null;
  return bytes[0];
}

async function writeByte(ch, address, value) {
  return writeMem(ch, address, [value, checksum([value], 1)]);
}

function intVal(req) {
  return typeof req.value === 'number' && Number.isInteger(req.value) ? req.value : null;
}

function intIn(req, min, max) {
  const v = intVal(req);
  return v !== null && v >= min && v <= max ? v : null;
}

async function byteControl(ch, req, address, min, max) {
  const cur = await readByte(ch, address);
  if (cur === null || cur < min || cur > max) return Outcome.unavailable();
  if (req.operation === 'read') return Outcome.value(cur);
  const target = intIn(req, min, max);
  if (target === null) return Outcome.unavailable();
  return (await writeByte(ch, address, target)) ? Outcome.submitted() : Outcome.unavailable();
}

async function switchControl(ch, req, address) {
  const raw = await readByte(ch, address);
  if (raw === null) return Outcome.unavailable();
  if (req.operation === 'read') return Outcome.value(raw !== 0);
  if (typeof req.value !== 'boolean') return Outcome.unavailable();
  return (await writeByte(ch, address, req.value ? 1 : 0)) ? Outcome.submitted() : Outcome.unavailable();
}

function decodeDpi(bytes) {
  if (!bytes || bytes.length < 4) return null;
  const stepFlags = bytes[2] & 0x33;
  if (
    (stepFlags !== 0 && stepFlags !== 0x11) ||
    bytes[0] !== bytes[1] ||
    (bytes[2] >>> 6) !== ((bytes[2] >>> 2) & 3) ||
    checksum(bytes, 4) !== 0
  ) {
    return null;
  }
  const code = bytes[0] | ((bytes[2] >>> 6) << 8);
  return (code + 1) * ((bytes[2] & 0x11) === 0 ? 50 : 100);
}

function encodeDpi(dpi) {
  let step = 0;
  if (dpi >= 50 && dpi <= 26000 && dpi % 50 === 0) step = 50;
  else if (dpi >= 26100 && dpi <= 32000 && dpi % 100 === 0) step = 100;
  else return null;
  const code = dpi / step - 1;
  const lo = code & 0xff;
  const hi = (code >>> 8) & 0xff;
  const ext = (hi << 6) | (hi << 2) | (step === 100 ? 0x11 : 0);
  return [lo, lo, ext, checksum([lo, lo, ext], 3)];
}

function dpiAddress(index) {
  return 12 + index * 4;
}

function dpiColorAddress(index) {
  return 0x2c + index * 4;
}

async function readDpiColor(ch, index) {
  const color = await readMem(ch, dpiColorAddress(index), 4);
  if (!color || checksum(color, 4) !== 0) return null;
  return new Uint8Array(color);
}

async function readStageCount(ch) {
  const count = await readByte(ch, DPI_STAGE_COUNT);
  return count !== null && count >= 1 && count <= MAX_DPI_STAGES ? count : null;
}

async function dpiControl(ch, req, index) {
  const addr = dpiAddress(index);
  const rec = await readMem(ch, addr, 4);
  const cur = decodeDpi(rec);
  if (cur === null) return Outcome.unavailable();
  if (req.operation === 'read') return Outcome.value(cur);
  const target = intVal(req);
  const encoded = target !== null ? encodeDpi(target) : null;
  if (!encoded) return Outcome.unavailable();
  return (await writeMem(ch, addr, encoded)) ? Outcome.submitted() : Outcome.unavailable();
}

async function identify(ch) {
  const rep = await exchange(ch, makeFrame(1, 0, 8, [0x0a, 0x0b, 0x0c, 0x0d]));
  if (!rep) return null;
  const models = rep[12] === 2 || rep[12] === 3 ? WIRED_MODELS : WIRELESS_MODELS;
  let model = 'unknown';
  if (rep[10] === 0x15 && rep[11] >= 1 && rep[11] <= models.length) {
    model = models[rep[11] - 1];
  }
  return { model, receiverType: rep[12] };
}

export function supports(model) {
  return WIRELESS_MODELS.includes(model) || WIRED_MODELS.includes(model);
}

export async function probe(ch) {
  const id = await identify(ch);
  return id ? Outcome.value(id.model) : Outcome.unavailable();
}

async function requireLampMode(ch, mode) {
  const enabled = await readByte(ch, DPI_LIGHT_ENABLED);
  if (enabled === null || enabled === 0) return false;
  const cur = await readByte(ch, DPI_LIGHT_MODE);
  return cur === mode;
}

export async function run(ch, req) {
  const status = await exchange(ch, makeFrame(3, 0, 0));
  if (!status || status[5] !== 1) return Outcome.unavailable();
  const online = status[6] !== 0;
  const id = await identify(ch);
  if (!id || id.model !== req.modelId) return Outcome.unavailable();

  let rateCount = 0;
  if (id.receiverType === 0 || id.receiverType === 2) rateCount = 4;
  else if (id.receiverType === 4) rateCount = 5;
  else if (id.receiverType === 1 || id.receiverType === 3) rateCount = 6;
  else return Outcome.unavailable();
  if (id.model === 'a5-24g' || id.model === 'a5-usb') {
    rateCount = Math.min(rateCount, 4);
  }

  if (req.controlId === 'connection' && req.operation === 'read') {
    return Outcome.value(online ? '在线' : '离线');
  }
  if (!online) return Outcome.unavailable();

  const c = req.controlId;
  if (c === 'polling-rate') {
    const rates = RATES.slice(0, rateCount);
    if (req.operation === 'read') {
      const rep = await readMem(ch, 0, 1);
      if (!rep) return Outcome.unavailable();
      const found = rates.find(([, code]) => code === rep[0]);
      if (!found) return Outcome.unavailable();
      return Outcome.value(found[0], rates.map(([hz]) => hz));
    }
    const target = intVal(req);
    const found = rates.find(([hz]) => hz === target);
    if (!found) return Outcome.unavailable();
    return (await writeMem(ch, 0, [found[1], checksum([found[1]], 1)]))
      ? Outcome.submitted()
      : Outcome.unavailable();
  }
  if (c === 'dpi') {
    const rep = await readMem(ch, DPI_STAGE, 1);
    if (!rep || rep[0] >= MAX_DPI_STAGES) return Outcome.unavailable();
    return dpiControl(ch, req, rep[0]);
  }
  if (c === 'dpi-stage-count') {
    const count = await readStageCount(ch);
    if (count === null) return Outcome.unavailable();
    if (req.operation === 'read') return Outcome.value(count);
    const target = intIn(req, 1, MAX_DPI_STAGES);
    const cur = await readByte(ch, DPI_STAGE);
    if (target === null || cur === null || Math.abs(count - target) !== 1 || cur >= count) {
      return Outcome.unavailable();
    }
    if (target > count) {
      const rec = await readMem(ch, dpiAddress(cur), 4);
      if (decodeDpi(rec) === null) return Outcome.unavailable();
      const recCopy = new Uint8Array(rec);
      const color = await readDpiColor(ch, cur);
      if (!color) return Outcome.unavailable();
      if (!(await writeMem(ch, dpiAddress(count), recCopy))) return Outcome.unavailable();
      if (!(await writeMem(ch, dpiColorAddress(count), color))) return Outcome.unavailable();
    } else if (cur >= target) {
      const fb = target - 1;
      if (decodeDpi(await readMem(ch, dpiAddress(fb), 4)) === null) return Outcome.unavailable();
      if (!(await readDpiColor(ch, fb))) return Outcome.unavailable();
      if (!(await writeByte(ch, DPI_STAGE, fb))) return Outcome.unavailable();
    }
    return (await writeByte(ch, DPI_STAGE_COUNT, target)) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c === 'dpi-stage-remove' && req.operation === 'write') {
    const count = await readStageCount(ch);
    const selected = await readByte(ch, DPI_STAGE);
    if (count === null || selected === null || count < 2) return Outcome.unavailable();
    const targetOne = intIn(req, 1, count);
    if (targetOne === null || selected !== targetOne - 1) return Outcome.unavailable();
    const target = targetOne - 1;
    const remaining = count - 1;
    const shift = [];
    for (let idx = target + 1; idx < count; idx++) {
      const rec = await readMem(ch, dpiAddress(idx), 4);
      if (decodeDpi(rec) === null) return Outcome.unavailable();
      const recCopy = new Uint8Array(rec);
      const color = await readDpiColor(ch, idx);
      if (!color) return Outcome.unavailable();
      shift.push([idx - 1, recCopy, color]);
    }
    if (target === remaining) {
      const fb = remaining - 1;
      if (decodeDpi(await readMem(ch, dpiAddress(fb), 4)) === null) return Outcome.unavailable();
      if (!(await readDpiColor(ch, fb))) return Outcome.unavailable();
      if (!(await writeByte(ch, DPI_STAGE, fb))) return Outcome.unavailable();
    }
    for (const [idx, recCopy, color] of shift) {
      if (!(await writeMem(ch, dpiAddress(idx), recCopy))) return Outcome.unavailable();
      if (!(await writeMem(ch, dpiColorAddress(idx), color))) return Outcome.unavailable();
    }
    return (await writeByte(ch, DPI_STAGE_COUNT, remaining)) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c === 'battery' && req.operation === 'read') {
    const rep = await exchange(ch, makeFrame(READ_BATTERY, 0, 0));
    if (!rep || rep[2] !== 0 || rep[3] !== 0 || rep[4] !== 0 || (rep[5] !== 2 && rep[5] !== 4)) {
      return Outcome.unavailable();
    }
    return rep[6] <= 100 ? Outcome.value(rep[6]) : Outcome.unavailable();
  }
  if (c === 'long-range') {
    const rep = await commandReply(ch, GET_LONG_RANGE, [], 10);
    if (!rep || rep[0] > 1) return Outcome.unavailable();
    if (req.operation === 'read') return Outcome.value(rep[0] === 1);
    if (typeof req.value !== 'boolean') return Outcome.unavailable();
    const out = new Uint8Array(10);
    out[0] = req.value ? 1 : 0;
    const ack = await exchange(ch, makeFrame(SET_LONG_RANGE, 0, 10, out));
    if (!ack || ack[2] !== 0 || ack[3] !== 0 || ack[4] !== 0 || ack[5] < 1 || ack[5] > 10 || ack[6] !== out[0]) {
      return Outcome.unavailable();
    }
    return Outcome.submitted();
  }
  if (c === 'dpi-stage') {
    const count = await readStageCount(ch);
    const cur = await readByte(ch, DPI_STAGE);
    if (count === null || cur === null || cur >= count) return Outcome.unavailable();
    if (req.operation === 'read') {
      const opts = [];
      for (let i = 1; i <= count; i++) opts.push(i);
      return Outcome.value(cur + 1, opts);
    }
    const targetOne = intIn(req, 1, count);
    if (targetOne === null) return Outcome.unavailable();
    const target = targetOne - 1;
    if (decodeDpi(await readMem(ch, dpiAddress(target), 4)) === null) return Outcome.unavailable();
    return (await writeByte(ch, DPI_STAGE, target)) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c.startsWith('dpi-stage-')) {
    const idx = ['1', '2', '3', '4', '5', '6'].indexOf(c.slice('dpi-stage-'.length));
    if (idx < 0) return Outcome.unavailable();
    const count = await readStageCount(ch);
    if (count === null || idx >= count) return Outcome.unavailable();
    return dpiControl(ch, req, idx);
  }
  if (c === 'debounce') return byteControl(ch, req, 0xa9, 0, 20);
  if (c === 'lod') return byteControl(ch, req, 0x0a, 1, 2);
  if (c === 'motion-sync') return switchControl(ch, req, 0xab);
  if (c === 'angle-snapping') return switchControl(ch, req, 0xaf);
  if (c === 'ripple-control') return switchControl(ch, req, 0xb1);
  if (c === 'sensor-sleep-enabled') return switchControl(ch, req, SENSOR_SLEEP_ENABLED);
  if (c === 'sensor-sleep-time') {
    const cur = await readByte(ch, SENSOR_SLEEP_TIME);
    if (cur === null || !SLEEP_TICKS.includes(cur)) return Outcome.unavailable();
    if (req.operation === 'read') return Outcome.value(cur * 10);
    const targetSec = intVal(req);
    const tick = SLEEP_TICKS.find((t) => t * 10 === targetSec);
    if (tick === undefined) return Outcome.unavailable();
    const sleepEn = await readByte(ch, SENSOR_SLEEP_ENABLED);
    if (sleepEn === null || sleepEn === 0) return Outcome.unavailable();
    return (await writeByte(ch, SENSOR_SLEEP_TIME, tick)) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c === 'sensor-mode') {
    if (req.operation === 'write') {
      const rateCode = await readByte(ch, 0);
      if (rateCode !== 1 && rateCode !== 2 && rateCode !== 4 && rateCode !== 8) {
        return Outcome.unavailable();
      }
    }
    return byteControl(ch, req, SENSOR_MODE, 0, 1);
  }
  if (c === 'dpi-light-mode') {
    const enabledRaw = await readByte(ch, DPI_LIGHT_ENABLED);
    if (enabledRaw === null) return Outcome.unavailable();
    const enabled = enabledRaw !== 0;
    if (req.operation === 'read' && !enabled) return Outcome.value(0);
    if (req.operation === 'write' && intVal(req) === 0) {
      return (await writeByte(ch, DPI_LIGHT_ENABLED, 0)) ? Outcome.submitted() : Outcome.unavailable();
    }
    const cur = await readByte(ch, DPI_LIGHT_MODE);
    if (cur === null) return Outcome.unavailable();
    if (req.operation === 'read') {
      return cur === 1 || cur === 2 ? Outcome.value(cur) : Outcome.unavailable();
    }
    const target = intIn(req, 1, 2);
    if (target === null) return Outcome.unavailable();
    if (enabled || cur !== target) {
      if (!(await writeByte(ch, DPI_LIGHT_MODE, target))) return Outcome.unavailable();
    }
    if (!enabled) {
      if (!(await writeByte(ch, DPI_LIGHT_ENABLED, 1))) return Outcome.unavailable();
    }
    return Outcome.submitted();
  }
  if (c === 'dpi-light-brightness') {
    const raw = await readByte(ch, DPI_LIGHT_BRIGHTNESS);
    if (raw === null) return Outcome.unavailable();
    const norm = raw === 120 ? 128 : raw;
    const pos = DPI_BRIGHTNESS_VALUES.indexOf(norm);
    if (pos < 0) return Outcome.unavailable();
    if (req.operation === 'read') return Outcome.value(pos + 1);
    const target = intIn(req, 1, 10);
    if (target === null) return Outcome.unavailable();
    if (!(await requireLampMode(ch, 1))) return Outcome.unavailable();
    return (await writeByte(ch, DPI_LIGHT_BRIGHTNESS, DPI_BRIGHTNESS_VALUES[target - 1]))
      ? Outcome.submitted()
      : Outcome.unavailable();
  }
  if (c === 'dpi-light-speed') {
    if (req.operation === 'write' && !(await requireLampMode(ch, 2))) {
      return Outcome.unavailable();
    }
    return byteControl(ch, req, DPI_LIGHT_SPEED, 1, 5);
  }
  return Outcome.unavailable();
}
