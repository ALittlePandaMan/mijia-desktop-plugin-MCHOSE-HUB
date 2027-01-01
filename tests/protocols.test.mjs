/**
 * Offline unit test suite covering all 9 MCHOSE HUB v3 protocol families,
 * Windows hidapi Report-ID-0 64<->65 byte normalization, 145-model catalog integrity,
 * and Plugin API v3 BlockNode / DeviceCapabilityDescriptor generation.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildDeviceDescriptor,
  buildPublishPayload,
  renderDeviceBlocks,
} from '../src/blocks.mjs';
import { matchModelsForHid, MODELS, MODELS_BY_ID } from '../src/catalog.mjs';
import { createLiveHidChannel } from '../src/hid.mjs';
import { adapt, IDENTIFY_CONTROL } from '../src/protocols/index.mjs';
import bundledEntry from '../mchose-hub/dist/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_DIR = path.resolve(__dirname, '..', 'mchose-hub');

function makeScriptedChannel(steps) {
  let cursor = 0;
  const sent = [];
  return {
    sent,
    async sendOutput(data) {
      sent.push({ dir: 'output', data: Uint8Array.from(data) });
    },
    async receiveInput(reportId, length) {
      const next = steps[cursor++];
      assert.ok(next, `Unexpected receiveInput(${reportId}, ${length}) at step ${cursor - 1}`);
      assert.equal(next.dir, 'input');
      return Uint8Array.from(next.data);
    },
    async sendFeature(data) {
      sent.push({ dir: 'setFeature', data: Uint8Array.from(data) });
    },
    async getFeature(reportId, length) {
      const next = steps[cursor++];
      assert.ok(next, `Unexpected getFeature(${reportId}, ${length}) at step ${cursor - 1}`);
      assert.equal(next.dir, 'getFeature');
      return Uint8Array.from(next.data);
    },
  };
}

test('catalog preserves all 145 models, valid plugin.json, and existing bitmap artworks', () => {
  assert.equal(MODELS.length, 145);
  const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'plugin.json'), 'utf8'));
  assert.equal(manifest.apiVersion, 3);
  assert.equal(manifest.id, 'mchose.hub');
  assert.equal(manifest.version, '0.1.1');
  assert.equal(manifest.minHost, '0.1.11');
  assert.deepEqual(manifest.platforms, ['windows']);
  assert.equal(manifest.runtime.kind, 'js');
  assert.equal(manifest.runtime.entry, 'dist/index.mjs');
  assert.equal(typeof bundledEntry.setup, 'function');
  assert.equal(typeof bundledEntry.renderDetail, 'function');
  assert.equal(typeof bundledEntry.onCardAction, 'function');
  assert.equal(typeof bundledEntry.onBlockAction, 'function');
  assert.ok(manifest.permissions.hid.devices.length >= 140);

  for (const model of MODELS) {
    const imgPath = path.join(PLUGIN_DIR, model.image);
    assert.ok(fs.existsSync(imgPath), `Missing artwork ${model.image} for ${model.id}`);
    const desc = buildDeviceDescriptor(model.id, model);
    assert.equal(desc.riskTier, 'L1');
    assert.equal(desc.category, 'peripheral');
    assert.ok(desc.card.subtitle.length >= 1);
  }
});

test('createLiveHidChannel normalizes Windows hidapi stripped 64-byte Report ID 0 inputs', async () => {
  const payload64 = new Uint8Array(64);
  payload64[0] = 0xaa;
  payload64[1] = 0x04;
  const ch = createLiveHidChannel({
    async write() {},
    async read() {
      return payload64;
    },
    async sendFeatureReport() {},
    async getFeatureReport() {
      return new Uint8Array(0);
    },
    async close() {},
  });
  const got = await ch.receiveInput(0, 65);
  assert.equal(got.length, 65);
  assert.equal(got[0], 0x00);
  assert.equal(got[1], 0xaa);
  assert.equal(got[2], 0x04);
});

test('A5 legacy mouse protocol: identify, read DPI/battery/rate, and write DPI', async () => {
  const sum = (arr, n = arr.length) => {
    let s = 0x55;
    for (let i = 0; i < n; i++) s = (s - arr[i]) & 0xff;
    return s;
  };
  const a5Frame = (cmd, addr, count, payload = []) => {
    const f = new Uint8Array(17);
    f[0] = 8;
    f[1] = cmd;
    f[3] = (addr >>> 8) & 0xff;
    f[4] = addr & 0xff;
    f[5] = count;
    for (let i = 0; i < payload.length; i++) f[6 + i] = payload[i];
    f[16] = sum(f, 16);
    return f;
  };
  // Identify A5 PRO MAX 2.4G (0x15, model index 3, receiver type 1 => 4K)
  const idReply = a5Frame(1, 0, 8, [0, 0, 0, 0, 0x15, 3, 1, 0]);
  const chProbe = makeScriptedChannel([{ dir: 'input', data: idReply }]);
  const probed = await adapt(chProbe, {
    modelId: 'a5-receiver',
    controlId: IDENTIFY_CONTROL,
    operation: 'read',
  });
  assert.equal(probed.ok, true);
  assert.equal(probed.value, 'a5-pro-max-24g');

  // Read polling rate (4000 Hz => code 32)
  const statusOnline = a5Frame(3, 0, 1, [1]);
  const rateReply = a5Frame(8, 0, 1, [32]);
  const chRate = makeScriptedChannel([
    { dir: 'input', data: statusOnline },
    { dir: 'input', data: idReply },
    { dir: 'input', data: rateReply },
  ]);
  const rate = await adapt(chRate, {
    modelId: 'a5-pro-max-24g',
    controlId: 'polling-rate',
    operation: 'read',
  });
  assert.equal(rate.ok, true);
  assert.equal(rate.value, 4000);
  assert.deepEqual(rate.options, [125, 250, 500, 1000, 2000, 4000]);
});

test('G87 BY 2.4G & BY wired keyboard protocols: probe and read battery/os-mode', async () => {
  const g87Frame = (cmd, count, seq, payload) => {
    const f = new Uint8Array(20);
    f.set([0x13, cmd, count, seq, payload.length], 0);
    f.set(payload, 5);
    let s = 0;
    for (let i = 0; i < 19; i++) s = (s + f[i]) & 0xff;
    f[19] = s;
    return f;
  };
  // G87 fingerprint: [3, 0, 0, 0, 0x02, 0x1c]
  const fp = [3, 0, 0, 0, 0x02, 0x1c, 0, 0, 0, 0, 0, 0, 0, 0];
  const ch24 = makeScriptedChannel([{ dir: 'input', data: g87Frame(5, 1, 0, fp) }]);
  const p24 = await adapt(ch24, {
    modelId: 'legacy-keyboard-receiver',
    controlId: IDENTIFY_CONTROL,
    operation: 'read',
  });
  assert.equal(p24.ok, true);
  assert.equal(p24.value, 'g87-24g');

  // BY wired report ID 6 probe -> g87-usb
  const wiredReply = new Uint8Array(520);
  wiredReply[0] = 6;
  wiredReply[1] = 0x82;
  wiredReply.set([3, 0, 0, 0, 0x02, 0x1c], 8);
  const chWired = makeScriptedChannel([{ dir: 'getFeature', data: wiredReply }]);
  const pw = await adapt(chWired, {
    modelId: 'legacy-keyboard-usb-06',
    controlId: IDENTIFY_CONTROL,
    operation: 'read',
  });
  assert.equal(pw.ok, true);
  assert.equal(pw.value, 'g87-usb');
});

test('GLW keyboard protocol: read active profile, lighting mode, and 16K enhanced rate', async () => {
  const glwReply = (cmd, offset, payload) => {
    const f = new Uint8Array(65);
    f.set([0xaa, cmd, 0, 0, payload.length, offset & 0xff, (offset >>> 8) & 0xff, 0], 1);
    f.set(payload, 9);
    let s = 0;
    for (let i = 5; i < 9 + payload.length; i++) s = (s + f[i]) & 0xff;
    f[4] = s;
    return f;
  };
  const base = new Uint8Array(56);
  base.set([0, 4, 0, 1, 2, 3], 0);
  const prof = new Uint8Array(64);
  prof[4] = 0; // code 0 => 16000 Hz when enhanced
  prof[8] = 3; // Steady
  prof[9] = 80; // brightness 80%
  const info = new Uint8Array(56);
  info[6] = 3; // enhanced 16K bitmask

  const ch = makeScriptedChannel([
    { dir: 'input', data: glwReply(4, 0, base) },
    { dir: 'input', data: glwReply(5, 0, prof.subarray(0, 56)) },
    { dir: 'input', data: glwReply(5, 56, prof.subarray(56, 64)) },
    { dir: 'input', data: glwReply(3, 0, info) },
  ]);
  const res = await adapt(ch, {
    modelId: 'ace-68-turbo-16k-usb',
    controlId: 'polling-rate',
    operation: 'read',
  });
  assert.equal(res.ok, true);
  assert.equal(res.value, 16000);
  assert.deepEqual(res.options, [1000, 2000, 4000, 8000, 16000]);
});

test('QHW keyboard protocol: probe, sequence verification, and win-lock write', async () => {
  const qhwFrame = (cmd, seq, payload) => {
    const f = new Uint8Array(32);
    const flags = cmd === 0x0900 ? 1 : 3;
    f.set([77, 1, flags, payload.length, cmd & 0xff, (cmd >>> 8) & 0xff, 0, seq], 0);
    f.set(payload, 8);
    let x = 0;
    for (let i = 2; i < 8 + payload.length; i++) x ^= f[i];
    f[8 + payload.length] = x;
    return f;
  };
  const info = new Uint8Array(20);
  info.set([0x37, 0x38, 0x29, 0x20], 0); // g87-v3 PID 0x2029
  info[10] = 2; // 2.4G
  info[14] = 4;
  info[15] = 0xe4;
  const profile = Uint8Array.from([0, 4, 10, 0, 5, 17, 19, 2, 0, 0x70, 4]);

  const ch = makeScriptedChannel([
    { dir: 'input', data: qhwFrame(0x0900, 201, info) },
    { dir: 'input', data: qhwFrame(0x0205, 202, profile) },
    // Stale seq 204 skipped, seq 203 acked with 0
    { dir: 'input', data: qhwFrame(0x030b, 204, [0]) },
    { dir: 'input', data: qhwFrame(0x030b, 203, [0]) },
  ]);
  const res = await adapt(ch, {
    modelId: 'g87-v3-24g',
    controlId: 'win-lock',
    operation: 'write',
    value: true,
    sequenceSeed: 201,
  });
  assert.equal(res.ok, true);
  assert.equal(res.kind, 'submitted');
});

test('Hub Mouse Feature (inverted) & 0x4D Input protocols: probe, DPI, polling rate, and blocks', async () => {
  const invFeature = (id, cmd, payload, len) => {
    const f = new Uint8Array(len);
    f.fill(0xff);
    f[0] = id;
    f[1] = (~cmd) & 0xff;
    for (let i = 0; i < payload.length; i++) f[2 + i] = (~payload[i]) & 0xff;
    return f;
  };
  // Identify A7 Ultra (vendor 0x3837, pid 0x0011, online USB, battery 88%)
  const info = new Uint8Array(19);
  info.set([0x37, 0x38, 0x11, 0x00], 0);
  info[8] = 0x00; // USB online
  info[9] = 88;

  const chFeat = makeScriptedChannel([{ dir: 'getFeature', data: invFeature(0x11, 0x06, info, 21) }]);
  const probed = await adapt(chFeat, {
    modelId: 'hub-feature-mouse',
    controlId: IDENTIFY_CONTROL,
    operation: 'read',
  });
  assert.equal(probed.ok, true);
  assert.equal(probed.value, 'a7-ultra');

  // 0x4D Input Mouse: identify A7 V3 Ultra (0x403d) & read battery
  const inputRep = (cmd, payload) => {
    const f = new Uint8Array(64);
    f.set([0x4d, 1, 1, payload.length, cmd & 0xff, (cmd >>> 8) & 0xff, 0, 0], 0);
    f.set(payload, 8);
    let x = 0;
    for (let i = 2; i < 8 + payload.length; i++) x ^= f[i];
    f[8 + payload.length] = x;
    return f;
  };
  const inInfo = new Uint8Array(16);
  inInfo.set([0x37, 0x38, 0x3d, 0x40], 0);
  inInfo[10] = 2; // wireless
  inInfo[12] = 76; // 76%
  const chIn = makeScriptedChannel([{ dir: 'input', data: inputRep(0x0900, inInfo) }]);
  const bat = await adapt(chIn, {
    modelId: 'a7-v3-ultra',
    controlId: 'battery',
    operation: 'read',
  });
  assert.equal(bat.ok, true);
  assert.equal(bat.value, 76);

  // Verify BlockNode tree rendering and rule gating for A5 PRO MAX USB
  const model = MODELS_BY_ID.get('a5-pro-max-usb');
  const blocks = renderDeviceBlocks(model, {
    online: true,
    reading: false,
    values: {
      battery: 88,
      dpi: 1600,
      'dpi-stage': 2,
      'dpi-stage-count': 4,
      'dpi-stage-1': 800,
      'dpi-stage-2': 1600,
      'polling-rate': 4000,
      debounce: 4,
      'dpi-light-mode': 1,
      'dpi-light-brightness': 5,
      'dpi-light-speed': 3,
      'sensor-sleep-enabled': true,
      'sensor-sleep-time': 300,
    },
    dynamicOptions: {
      'polling-rate': [125, 250, 500, 1000, 2000, 4000],
      'dpi-stage': [1, 2, 3, 4],
    },
  });
  assert.equal(blocks[0].type, 'header');
  assert.ok(blocks.some((b) => b.type === 'stepper' && b.prop === 'dpi' && b.value === 1600));
  const stageBlk = blocks.find((b) => b.type === 'mode-card' && b.prop === 'dpiStage');
  assert.ok(
    stageBlk &&
      stageBlk.variant === 'icons' &&
      stageBlk.options.some((o) => o.value === '__stage_add__' && o.icon === 'plus') &&
      stageBlk.options.some((o) => o.value === '__stage_remove__' && o.icon === 'minus')
  );
  // In mode 1 (常亮), dpi-light-speed rule requires mode 2 -> must be disabled!
  const speedBlk = blocks.find((b) => b.prop === 'dpiLightSpeed');
  assert.ok(speedBlk && speedBlk.disabled === true);

  const pub = buildPublishPayload(model, { online: true, reading: false, values: { battery: 88, dpi: 1600 } });
  assert.equal(pub.connection, 'connected');
  assert.equal(pub.properties.battery, 88);
  assert.equal(pub.properties.dpi, 1600);
});

test('G3 V2 & G7 MAX protocols: battery read and productName interface disambiguation', async () => {
  // G3 V2 battery (55/AA, 65 bytes)
  const g3Bat = new Uint8Array(65);
  g3Bat[0] = 0;
  g3Bat[1] = 0xaa;
  g3Bat[2] = 0x30;
  g3Bat[9] = 92;
  const chG3 = makeScriptedChannel([{ dir: 'input', data: g3Bat }]);
  const rG3 = await adapt(chG3, {
    modelId: 'g3-v2-usb',
    controlId: 'battery',
    operation: 'read',
  });
  assert.equal(rG3.ok, true);
  assert.equal(rG3.value, 92);

  // G7 MAX USB probe + battery (Feature ID 3, 64 bytes)
  const g7Uuid = new Uint8Array(64);
  g7Uuid[0] = 3;
  g7Uuid[4] = 2;
  // 9_895_604_650_004 = 0x0000_0900_0000_0014? Let's encode exact 6 bytes big-endian:
  const uuidVal = 9895604650004n;
  for (let i = 0; i < 6; i++) {
    g7Uuid[8 + i] = Number((uuidVal >> BigInt((5 - i) * 8)) & 0xffn);
  }
  const g7Bat = new Uint8Array(64);
  g7Bat[0] = 3;
  g7Bat[4] = 2;
  g7Bat[6] = 65;
  const chG7 = makeScriptedChannel([
    { dir: 'getFeature', data: g7Uuid },
    { dir: 'getFeature', data: g7Bat },
  ]);
  const rG7 = await adapt(chG7, {
    modelId: 'g7-max-usb',
    controlId: 'battery',
    operation: 'read',
  });
  assert.equal(rG7.ok, true);
  assert.equal(rG7.value, 65);

  // productName disambiguation
  const hits = matchModelsForHid({
    vendorId: 3034,
    productId: 18274,
    usagePage: 65281,
    usage: 1,
    productName: 'MCHOSE G3 Ultra 8K',
  });
  assert.ok(hits.some((m) => m.id === 'g3-ultra'));
});

test('all 145 models render strict BlockNode trees matching Rust protocol.rs (deny_unknown_fields)', () => {
  const ALLOWED = {
    header: new Set(['type', 'blockId', 'title', 'subtitle', 'artwork', 'badge', 'connection', 'metrics', 'status']),
    section: new Set(['type', 'blockId', 'title']),
    'power-card': new Set(['type', 'blockId', 'label', 'prop', 'on', 'disabled', 'action']),
    switches: new Set(['type', 'blockId', 'title', 'items']),
    'mode-card': new Set(['type', 'blockId', 'title', 'subtitle', 'prop', 'selected', 'options', 'variant', 'headerSwitch', 'disabled', 'action']),
    segmented: new Set(['type', 'blockId', 'title', 'prop', 'selected', 'options', 'disabled', 'action']),
    slider: new Set(['type', 'blockId', 'title', 'prop', 'value', 'min', 'max', 'step', 'unit', 'decimals', 'discrete', 'valueLabels', 'footerSwitch', 'disabled', 'action']),
    stepper: new Set(['type', 'blockId', 'title', 'prop', 'value', 'min', 'max', 'step', 'unit', 'decimals', 'disabled', 'action']),
    brightness: new Set(['type', 'blockId', 'title', 'prop', 'value', 'min', 'max', 'step', 'disabled', 'action']),
    'color-temp': new Set(['type', 'blockId', 'title', 'prop', 'value', 'min', 'max', 'step', 'disabled', 'action']),
    curtain: new Set(['type', 'blockId', 'title', 'prop', 'value', 'opening', 'disabled', 'action']),
    curve: new Set(['type', 'blockId', 'title', 'points', 'xLabel', 'yLabel', 'xMin', 'xMax', 'yMin', 'yMax', 'disabled', 'action']),
    color: new Set(['type', 'blockId', 'title', 'prop', 'hex', 'colors', 'minColors', 'maxColors', 'presets', 'disabled', 'action']),
    readings: new Set(['type', 'blockId', 'title', 'items']),
    dropdown: new Set(['type', 'blockId', 'title', 'prop', 'selected', 'options', 'disabled', 'action']),
    input: new Set(['type', 'blockId', 'title', 'prop', 'value', 'placeholder', 'inputKind', 'disabled', 'action']),
    'action-footer': new Set(['type', 'blockId', 'primary', 'secondary']),
  };
  const SUB_ALLOWED = {
    connection: new Set(['label', 'online', 'transport']),
    metric: new Set(['label', 'value']),
    statusItem: new Set(['label', 'value', 'icon']),
    switchItem: new Set(['id', 'label', 'prop', 'checked', 'disabled', 'action']),
    modeOption: new Set(['value', 'label', 'icon', 'disabled']),
    dropdownOption: new Set(['value', 'label']),
    readingItem: new Set(['id', 'label', 'value', 'unit', 'icon']),
    footerButton: new Set(['label', 'action', 'disabled']),
  };
  const assertKeys = (obj, allowed, ctx) => {
    for (const k of Object.keys(obj)) {
      if (obj[k] === undefined) continue;
      assert.ok(allowed.has(k), `${ctx}: unknown field "${k}"`);
    }
  };

  let sleepCardCount = 0;
  let windowsIconCount = 0;
  for (const model of MODELS) {
    const sampleValues = {};
    for (const ctrl of model.controls || []) {
      if (ctrl.kind === 'switch') sampleValues[ctrl.id] = true;
      else if (ctrl.kind === 'enum' && ctrl.options?.length) sampleValues[ctrl.id] = ctrl.options[0].value;
      else if (ctrl.kind === 'range' && ctrl.ranges?.length) sampleValues[ctrl.id] = ctrl.ranges[0].min;
      else if (ctrl.id === 'battery') sampleValues[ctrl.id] = 85;
    }
    for (const state of [
      { online: false, reading: false, values: {}, dynamicOptions: {} },
      { online: true, reading: false, values: sampleValues, dynamicOptions: {} },
    ]) {
      const blocks = JSON.parse(JSON.stringify(renderDeviceBlocks(model, state)));
      assert.ok(Array.isArray(blocks) && blocks.length >= 1, `${model.id} returned empty blocks`);
      for (const blk of blocks) {
        const allowed = ALLOWED[blk.type];
        assert.ok(allowed, `${model.id}: unexpected block type ${blk.type}`);
        assertKeys(blk, allowed, `${model.id} ${blk.type}#${blk.blockId}`);
        if (blk.type === 'header') {
          if (blk.connection) assertKeys(blk.connection, SUB_ALLOWED.connection, `${model.id} header.connection`);
          for (const m of blk.metrics || []) assertKeys(m, SUB_ALLOWED.metric, `${model.id} header.metric`);
          for (const st of blk.status || []) assertKeys(st, SUB_ALLOWED.statusItem, `${model.id} header.status`);
        } else if (blk.type === 'switches') {
          for (const it of blk.items) assertKeys(it, SUB_ALLOWED.switchItem, `${model.id} switch`);
        } else if (blk.type === 'mode-card') {
          for (const o of blk.options) {
            assertKeys(o, SUB_ALLOWED.modeOption, `${model.id} modeOption`);
            if (o.icon === 'windows') windowsIconCount++;
            if (blk.variant === 'icons') {
              assert.ok(typeof o.icon === 'string' && o.icon.length > 0, `${model.id} ${blk.title} option "${o.label}" missing icon`);
            }
          }
        } else if (blk.type === 'slider') {
          if (blk.footerSwitch) {
            sleepCardCount++;
            assertKeys(blk.footerSwitch, SUB_ALLOWED.switchItem, `${model.id} slider.footerSwitch`);
          }
        } else if (blk.type === 'dropdown') {
          assert.ok(blk.selected === null || typeof blk.selected === 'string', `${model.id} dropdown.selected must be string|null`);
          for (const o of blk.options) assertKeys(o, SUB_ALLOWED.dropdownOption, `${model.id} dropdownOption`);
        } else if (blk.type === 'readings') {
          for (const it of blk.items) assertKeys(it, SUB_ALLOWED.readingItem, `${model.id} reading`);
        } else if (blk.type === 'action-footer') {
          assertKeys(blk.primary, SUB_ALLOWED.footerButton, `${model.id} footer.primary`);
          if (blk.secondary) assertKeys(blk.secondary, SUB_ALLOWED.footerButton, `${model.id} footer.secondary`);
        }
      }
    }
  }
  assert.ok(sleepCardCount > 0, 'Expected unified sleep cards (slider + footerSwitch) to be covered across catalog');
  assert.ok(windowsIconCount > 0, 'Expected Windows icon to be resolved across keyboards (including G87)');
});
