/**
 * Async HID Channel adapter for Plugin API v3 (`ctx.hid`).
 *
 * Bridges protocol drivers to live `ctx.hid.open()` handles OR offline mock channels,
 * including Windows `hidapi` unnumbered report (Report ID 0) 64 <-> 65 byte normalization.
 */

export const Direction = Object.freeze({
  GetFeature: 'getFeature',
  SetFeature: 'setFeature',
  Input: 'input',
  Output: 'output',
});

export function toU8(input) {
  if (input instanceof Uint8Array) return input;
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return Uint8Array.from(input || []);
}

export function bytesEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function readU16LE(bytes, offset) {
  return (bytes[offset] | (bytes[offset + 1] << 8)) >>> 0;
}

export function writeU16LE(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
}

/**
 * Wraps a live Plugin API v3 `HidHandle` (returned by `ctx.hid.open`) into the
 * normalized report channel expected by every MCHOSE protocol module.
 */
export function createLiveHidChannel(handle, opts = {}) {
  const inputTimeoutMs = Number(opts.inputTimeoutMs || 800);
  return {
    async sendOutput(data) {
      const bytes = toU8(data);
      await handle.write(bytes);
    },
    async receiveInput(reportId, length, timeoutMs) {
      const raw = toU8(await handle.read(timeoutMs ?? inputTimeoutMs));
      if (!raw.length) return null;
      // Windows hidapi strips leading 0x00 on unnumbered (Report ID 0) input reports.
      if (reportId === 0 && raw.length === length - 1) {
        const padded = new Uint8Array(length);
        padded[0] = 0;
        padded.set(raw, 1);
        return padded;
      }
      if (raw.length < length || raw[0] !== reportId) {
        return null;
      }
      return raw.length === length ? raw : raw.subarray(0, length);
    },
    async sendFeature(data) {
      const bytes = toU8(data);
      await handle.sendFeatureReport(bytes);
    },
    async getFeature(reportId, length) {
      const raw = toU8(await handle.getFeatureReport(reportId, length));
      if (raw.length < length) {
        if (reportId === 0 && raw.length === length - 1) {
          const padded = new Uint8Array(length);
          padded[0] = 0;
          padded.set(raw, 1);
          return padded;
        }
        return null;
      }
      if (raw[0] !== reportId) return null;
      return raw.length === length ? raw : raw.subarray(0, length);
    },
    async close() {
      await handle.close();
    },
  };
}

function bytesKey(prefix, bytes) {
  let out = prefix;
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  }
  return out;
}

/**
 * Wraps a `HidChannel` for a single read-only poll batch so repeated identical profile/identity
 * reads across controls reuse the first verified response (or negative miss) within the same
 * poll tick, eliminating redundant USB round-trips and staying well under RPC rate limits.
 * Never used for write operations or post-write verification reads.
 */
export function createCachedReadChannel(inner) {
  const cache = new Map();
  let activeList = null;
  let recording = false;
  let replayIdx = 0;
  let rawRpcCount = 0;

  return {
    getRpcCount() {
      return rawRpcCount;
    },
    async sendOutput(data) {
      const bytes = toU8(data);
      const key = bytesKey('out:', bytes);
      if (cache.has(key)) {
        activeList = cache.get(key);
        recording = false;
        replayIdx = 0;
        return;
      }
      activeList = [];
      cache.set(key, activeList);
      recording = true;
      replayIdx = 0;
      rawRpcCount++;
      await inner.sendOutput(bytes);
    },
    async receiveInput(reportId, length, timeoutMs) {
      if (activeList && !recording) {
        return replayIdx < activeList.length ? activeList[replayIdx++] : null;
      }
      rawRpcCount++;
      const res = await inner.receiveInput(reportId, length, timeoutMs);
      if (activeList && recording) {
        activeList.push(res);
      }
      return res;
    },
    async sendFeature(data) {
      const bytes = toU8(data);
      const key = bytesKey('feat:', bytes);
      if (cache.has(key)) {
        activeList = cache.get(key);
        recording = false;
        replayIdx = 0;
        return;
      }
      activeList = [];
      cache.set(key, activeList);
      recording = true;
      replayIdx = 0;
      rawRpcCount++;
      await inner.sendFeature(bytes);
    },
    async getFeature(reportId, length) {
      if (activeList && !recording) {
        return replayIdx < activeList.length ? activeList[replayIdx++] : null;
      }
      rawRpcCount++;
      const res = await inner.getFeature(reportId, length);
      if (activeList && recording) {
        activeList.push(res);
      }
      return res;
    },
    async close() {
      cache.clear();
      activeList = null;
      await inner.close();
    },
  };
}

/**
 * Helper for creating protocol step outcomes identical in semantics to the Rust SDK.
 */
export const Outcome = {
  value(val, options = null, scope = null) {
    const out = { ok: true, kind: 'value', value: val };
    if (options != null) out.options = options;
    if (scope != null) out.scope = scope;
    return out;
  },
  submitted(scope = null) {
    const out = { ok: true, kind: 'submitted' };
    if (scope != null) out.scope = scope;
    return out;
  },
  unavailable() {
    return { ok: false, kind: 'unavailable' };
  },
};
