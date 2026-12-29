/**
 * BY Wired Keyboard protocol (Feature Report ID 6 or 9, 520 bytes).
 * 1:1 port of `by_wired.rs`.
 */
import { Outcome } from '../hid.mjs';
import {
  applyPerformance,
  controlAvailable,
  findKeyboard,
  PERFORMANCE,
  wiredKeyboard,
} from './g87.mjs';

const REPORT_LENGTH = 520;
const DATA_START = 8;
const READ_IDENTITY = 0x82;
const READ_PERFORMANCE = 0x84;
const WRITE_PERFORMANCE = 0x04;
const READ_BATTERY = 0x87;

function makeFrame(id, command, address, length, data = []) {
  const bytes = new Uint8Array(REPORT_LENGTH);
  bytes[0] = id;
  bytes[1] = command;
  bytes[2] = address;
  bytes[3] = 0;
  bytes[4] = 1;
  bytes[5] = 0;
  bytes[6] = length & 0xff;
  bytes[7] = (length >>> 8) & 0xff;
  for (let i = 0; i < data.length; i++) bytes[DATA_START + i] = data[i];
  return bytes;
}

async function readFeature(ch, id, command, address, length) {
  await ch.sendFeature(makeFrame(id, command, address, length));
  const reply = await ch.getFeature(id, REPORT_LENGTH);
  if (!reply || reply[1] !== command) return null;
  return reply.subarray(DATA_START, DATA_START + length);
}

async function identify(ch, reportId) {
  const fp = await readFeature(ch, reportId, READ_IDENTITY, 1, 6);
  const model = findKeyboard(fp);
  return model && model.wireReportId === reportId ? model : null;
}

export function supports(modelId) {
  return wiredKeyboard(modelId) !== null;
}

export async function probe(ch, req) {
  const reportId =
    req.modelId === 'legacy-keyboard-usb-06'
      ? 6
      : req.modelId === 'legacy-keyboard-usb-09'
        ? 9
        : 0;
  if (!reportId) return Outcome.unavailable();
  const fp = await readFeature(ch, reportId, READ_IDENTITY, 1, 6);
  if (!fp) return Outcome.unavailable();
  const model = findKeyboard(fp);
  return Outcome.value(model && model.wireReportId === reportId ? model.wiredId : 'unknown');
}

export async function run(ch, req) {
  const model = wiredKeyboard(req.modelId);
  if (!model || !controlAvailable(req.controlId, model, req.operation)) {
    return Outcome.unavailable();
  }
  const reportId = model.wireReportId;
  const confirmed = await identify(ch, reportId);
  if (!confirmed || confirmed.wiredId !== req.modelId) return Outcome.unavailable();

  if (req.controlId === 'connection') return Outcome.value('在线');
  if (req.controlId === 'polling-rate-reading') return Outcome.value(1000);
  if (req.controlId === 'battery') {
    const bytes = await readFeature(ch, reportId, READ_BATTERY, 0, 2);
    return bytes && bytes[0] <= 100 ? Outcome.value(bytes[0]) : Outcome.unavailable();
  }

  const raw = await readFeature(ch, reportId, READ_PERFORMANCE, 0, PERFORMANCE);
  if (!raw) return Outcome.unavailable();
  const profile = new Uint8Array(raw);
  const res = applyPerformance(req.controlId, req, profile, confirmed);
  if (!res.ok) return Outcome.unavailable();
  if (res.done) return res.outcome;

  await ch.sendFeature(makeFrame(reportId, WRITE_PERFORMANCE, 0, PERFORMANCE, profile));
  return Outcome.submitted();
}
