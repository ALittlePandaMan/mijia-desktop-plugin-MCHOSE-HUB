/**
 * G7 MAX USB & 2.4G mouse protocol (Feature Report ID 3, 64 bytes).
 * 1:1 port of `g7_max.rs`.
 */
import { Outcome } from '../hid.mjs';

const REPORT_ID = 3;
const LENGTH = 64;
const MODEL_UUID = 9895604650004n;
const UUID_CMD = [0x50, 0, 2, 0x4f, 0x80];
const BASICS_CMD = [0x50, 0, 2, 0x4f, 0x81];
const WIRELESS_ONLINE_CMD = [0x50, 0, 1, 0x47];

const USB = 'g7-max-usb';
const RECEIVER = 'g7-max-24g';
const USB_PROBE = 'g7-max-usb-identify';
const RECEIVER_PROBE = 'g7-max-24g-identify';

export function supports(id) {
  return id === USB || id === RECEIVER || id === USB_PROBE || id === RECEIVER_PROBE;
}

function decodeUuid(reply) {
  let id = 0n;
  for (let i = 8; i < 14; i++) {
    id = (id << 8n) | BigInt(reply[i]);
  }
  return id;
}

async function query(ch, command, isStale) {
  const report = new Uint8Array(LENGTH);
  report[0] = REPORT_ID;
  let sum = 0;
  for (let i = 0; i < command.length; i++) {
    sum = (sum + command[i]) & 0xff;
    report[2 + i] = command[i];
  }
  report[1] = sum;
  await ch.sendFeature(report);
  for (let attempt = 0; attempt <= 6; attempt++) {
    const reply = await ch.getFeature(REPORT_ID, LENGTH);
    if (!reply) return null;
    if (reply[4] === command[2] && !isStale(reply)) {
      return reply;
    }
  }
  return null;
}

export async function run(ch, req) {
  if (req.operation !== 'read') return Outcome.unavailable();
  let model = null;
  if (req.controlId === 'identify' && req.modelId === USB_PROBE) model = USB;
  else if (req.controlId === 'identify' && req.modelId === RECEIVER_PROBE) model = RECEIVER;
  else if ((req.controlId === 'connection' || req.controlId === 'battery') && (req.modelId === USB || req.modelId === RECEIVER)) {
    model = req.modelId;
  } else {
    return Outcome.unavailable();
  }

  const uuidReply = await query(ch, UUID_CMD, () => false);
  if (!uuidReply) return Outcome.unavailable();
  const identified = decodeUuid(uuidReply) === MODEL_UUID;
  if (req.controlId === 'identify') {
    return Outcome.value(identified ? model : 'unknown');
  }
  if (!identified) return Outcome.unavailable();

  let online = true;
  if (model === RECEIVER) {
    const statusReply = await query(ch, WIRELESS_ONLINE_CMD, () => false);
    if (!statusReply) return Outcome.unavailable();
    if (statusReply[6] === 0) online = false;
    else if (statusReply[6] === 1) online = true;
    else return Outcome.unavailable();
  }
  if (req.controlId === 'connection') {
    return Outcome.value(online ? '在线' : '离线');
  }
  if (!online) return Outcome.unavailable();

  const reply = await query(ch, BASICS_CMD, (r) => decodeUuid(r) === MODEL_UUID);
  if (!reply) return Outcome.unavailable();
  const battery = reply[6] & 0x7f;
  return battery <= 100 ? Outcome.value(battery) : Outcome.unavailable();
}
