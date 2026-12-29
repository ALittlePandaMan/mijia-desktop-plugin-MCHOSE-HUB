/**
 * MCHOSE HUB — Plugin API v3 Entry (`mchose.hub` v0.2.0).
 *
 * Pure QuickJS-NG ESM plugin managing 145 MCHOSE mouse and keyboard models over L1 `ctx.hid`.
 * Zero external runtime dependencies, serialized per-device HID I/O, immediate local optimistic
 * feedback with silent rollback on failure, live card + desktop widget sync, and MCP exposure.
 */
import { buildDeviceDescriptor, buildPublishPayload, renderDeviceBlocks } from './blocks.mjs';
import { matchModelsForHid, MODELS_BY_ID } from './catalog.mjs';
import { createCachedReadChannel, createLiveHidChannel } from './hid.mjs';
import { adapt, IDENTIFY_CONTROL } from './protocols/index.mjs';

const SCAN_INTERVAL_MS = 15000;

function sanitizeDeviceId(modelId, idx) {
  const base = modelId.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
  const raw = idx > 0 ? `${base}-${idx + 1}` : base;
  return raw.slice(0, 64);
}

function coerceControlValue(ctrl, raw) {
  if (!ctrl) return raw;
  if (ctrl.kind === 'switch') {
    if (typeof raw === 'boolean') return raw;
    if (raw === 'true' || raw === 1) return true;
    if (raw === 'false' || raw === 0) return false;
    return raw;
  }
  if (ctrl.kind === 'range' || ctrl.kind === 'enum') {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
    if (typeof raw === 'string' && raw.trim() !== '') {
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.round(n);
    }
  }
  return raw;
}

export default {
  async setup(ctx) {
    this._ctx = ctx;
    this._disposed = false;
    this._sequence = 1;
    /** @type {Map<string, any>} keyed by deviceId */
    this._devices = new Map();
    /** @type {Map<string, string>} hid.path -> deviceId */
    this._pathToDeviceId = new Map();
    /** @type {Set<any>} live opened HidHandle guards for deterministic disposal */
    this._openHandles = new Set();
    /** @type {Map<string, Promise<any>>} per-device serialized HID command queue */
    this._queues = new Map();

    ctx.onDispose(() => {
      this._disposed = true;
      for (const handle of [...this._openHandles]) {
        this._openHandles.delete(handle);
        try {
          void handle.close();
        } catch (_) {}
      }
      this._devices.clear();
      this._pathToDeviceId.clear();
      this._queues.clear();
    });

    await this._scanAndSync();

    ctx.scheduler.setInterval(() => {
      if (!this._disposed) {
        void this._scanAndSync();
      }
    }, SCAN_INTERVAL_MS);
  },

  _nextSeed() {
    this._sequence = (this._sequence + 1) & 0xff;
    return this._sequence;
  },

  _delay(ms) {
    if (this._disposed || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      this._ctx.scheduler.setTimeout(resolve, ms);
    });
  },

  _enqueue(deviceId, task) {
    const prev = this._queues.get(deviceId) || Promise.resolve();
    const next = prev.then(task, task);
    this._queues.set(
      deviceId,
      next.catch(() => {})
    );
    return next;
  },

  async _withHidChannel(path, writable, fn) {
    if (this._disposed) return null;
    const handle = await this._ctx.hid.open(path, { writable });
    this._openHandles.add(handle);
    const ch = createLiveHidChannel(handle);
    try {
      return await fn(ch);
    } finally {
      this._openHandles.delete(handle);
      try {
        await ch.close();
      } catch (_) {}
    }
  },

  async _identifyCandidate(hid, candidates) {
    // 1. Direct single non-probed match -> no probe packet needed!
    if (candidates.length === 1 && !candidates[0].probe) {
      return candidates[0];
    }
    // 2. Collect distinct probe IDs declared by candidate models.
    const probeIds = [];
    for (const c of candidates) {
      if (c.probe && !probeIds.includes(c.probe)) probeIds.push(c.probe);
    }
    if (!probeIds.length) {
      return candidates[0] || null;
    }

    try {
      return await this._withHidChannel(hid.path, true, async (ch) => {
        for (const probeId of probeIds) {
          const res = await adapt(ch, {
            modelId: probeId,
            hidProductId: hid.productId,
            controlId: IDENTIFY_CONTROL,
            operation: 'read',
            sequenceSeed: this._nextSeed(),
          });
          if (res.ok && res.kind === 'value' && typeof res.value === 'string' && res.value !== 'unknown') {
            const matched = MODELS_BY_ID.get(res.value);
            if (matched) return matched;
          }
        }
        return null;
      });
    } catch (_) {
      return null;
    }
  },

  async _pollDevice(entry, fullRefresh = false) {
    if (this._disposed) return;
    const { deviceId, model, hid, state } = entry;
    await this._enqueue(deviceId, async () => {
      if (this._disposed || !this._devices.has(deviceId)) return;
      try {
        await this._withHidChannel(hid.path, true, async (rawCh) => {
          const ch = createCachedReadChannel(rawCh);
          const connRes = await adapt(ch, {
            modelId: model.id,
            hidProductId: hid.productId,
            controlId: 'connection',
            operation: 'read',
            sequenceSeed: this._nextSeed(),
          });
          const wasOnline = Boolean(state.online);
          if (connRes.ok && connRes.value === '在线') {
            state.missedPolls = 0;
            state.online = true;
          } else if (connRes.ok && connRes.value === '离线') {
            state.missedPolls = (state.missedPolls || 0) + 1;
            if (!wasOnline || state.missedPolls >= 2) {
              state.online = false;
              state.detailLoaded = false;
            }
          } else {
            // Transient wireless/HID read miss: keep previously confirmed online state
            // until 3 consecutive missed polls to avoid false "未连接" flickers.
            state.missedPolls = (state.missedPolls || 0) + 1;
            if (!wasOnline || state.missedPolls >= 3) {
              state.online = false;
              state.detailLoaded = false;
            }
          }
          state.reading = false;

          if (connRes.ok && connRes.value === '在线') {
            const readList = fullRefresh
              ? (model.controls || []).filter(
                  (c) => c.id !== 'connection' && c.id !== 'dpi-stage-remove'
                )
              : (model.controls || []).filter((c) => c.id === 'battery');

            let lastPaceRpc = ch.getRpcCount();
            for (const ctrl of readList) {
              if (this._disposed) break;
              const stageMatch = /^dpi-stage-([1-6])$/.exec(ctrl.id);
              if (stageMatch) {
                const count = state.values['dpi-stage-count'];
                if (typeof count === 'number' && Number(stageMatch[1]) > count) {
                  continue;
                }
              }
              if (fullRefresh && ch.getRpcCount() - lastPaceRpc >= 24) {
                lastPaceRpc = ch.getRpcCount();
                await this._delay(180);
                if (this._disposed) break;
              }
              try {
                const res = await adapt(ch, {
                  modelId: model.id,
                  hidProductId: hid.productId,
                  controlId: ctrl.id,
                  operation: 'read',
                  sequenceSeed: this._nextSeed(),
                });
                if (res.ok && res.kind === 'value') {
                  state.values[ctrl.id] = res.value;
                  if (ctrl.id === 'sleep-time' && typeof res.value === 'number' && res.value > 0) {
                    state.lastSleepTime = res.value;
                  }
                  if (Array.isArray(res.options) && res.options.length > 0) {
                    state.dynamicOptions[ctrl.id] = res.options;
                  }
                }
              } catch (ctrlErr) {
                if (ctrlErr && ctrlErr.code === 'RATE_LIMITED') {
                  // Stop this batch cleanly rather than retry-storming the circuit breaker.
                  break;
                }
              }
            }
            if (fullRefresh) {
              state.detailLoaded = true;
            }
          }
        });
      } catch (err) {
        state.reading = false;
        // Never flip online -> offline on transient RATE_LIMITED or single HID contention error.
        if (!(err && err.code === 'RATE_LIMITED')) {
          state.missedPolls = (state.missedPolls || 0) + 1;
          if (!state.online || state.missedPolls >= 3) {
            state.online = false;
            state.detailLoaded = false;
          }
        }
        this._ctx.log.debug(`MCHOSE 设备 ${model.id} 轮询失败：${err?.message || err}`);
      } finally {
        if (fullRefresh) {
          state.detailLoading = false;
        }
      }
      if (!this._disposed && this._devices.has(deviceId)) {
        this._ctx.devices.publishState(deviceId, buildPublishPayload(model, state));
      }
    });
  },

  async _scanAndSync() {
    if (this._disposed) return;
    let hids = [];
    try {
      hids = (await this._ctx.hid.enumerate()) || [];
    } catch (err) {
      this._ctx.log.warn(`HID 枚举失败：${err?.message || err}`);
      return;
    }

    const activePaths = new Set();
    const seenModelCounts = new Map();

    for (const hid of hids) {
      if (this._disposed) return;
      const candidates = matchModelsForHid(hid);
      if (!candidates.length) continue;

      activePaths.add(hid.path);
      const existingId = this._pathToDeviceId.get(hid.path);
      if (existingId && this._devices.has(existingId)) {
        const entry = this._devices.get(existingId);
        await this._pollDevice(entry, false);
        continue;
      }

      const model = await this._identifyCandidate(hid, candidates);
      if (!model || this._disposed) continue;

      const idx = seenModelCounts.get(model.id) || 0;
      seenModelCounts.set(model.id, idx + 1);
      const deviceId = sanitizeDeviceId(model.id, idx);

      const state = {
        online: false,
        reading: true,
        detailLoaded: false,
        detailLoading: false,
        missedPolls: 0,
        lastSleepTime: 2,
        values: {},
        dynamicOptions: {},
      };
      const descriptor = buildDeviceDescriptor(deviceId, model);
      this._ctx.devices.register(descriptor);
      this._ctx.devices.publishState(deviceId, buildPublishPayload(model, state));

      const entry = { deviceId, model, hid, state };
      const staggerMs = 600 + this._devices.size * 1000;
      this._devices.set(deviceId, entry);
      this._pathToDeviceId.set(hid.path, deviceId);

      // Lightweight card poll on startup, then stagger background full-control prefetch per device.
      await this._pollDevice(entry, false);
      if (!this._disposed && entry.state.online && !entry.state.detailLoaded && !entry.state.detailLoading) {
        this._ctx.scheduler.setTimeout(() => {
          if (
            !this._disposed &&
            this._devices.get(deviceId) === entry &&
            entry.state.online &&
            !entry.state.detailLoaded &&
            !entry.state.detailLoading
          ) {
            entry.state.detailLoading = true;
            void this._pollDevice(entry, true);
          }
        }, staggerMs);
      }
    }

    // Remove unplugged devices cleanly from registry.
    for (const [path, deviceId] of [...this._pathToDeviceId.entries()]) {
      if (!activePaths.has(path)) {
        this._pathToDeviceId.delete(path);
        this._devices.delete(deviceId);
        this._queues.delete(deviceId);
        this._ctx.devices.remove(deviceId);
      }
    }
  },

  async _writeControl(deviceId, controlId, rawValue) {
    const entry = this._devices.get(deviceId);
    if (!entry) throw new Error('设备未连接。');
    const { model, hid, state } = entry;
    const ctrl = (model.controls || []).find((c) => c.id === controlId);
    const value = coerceControlValue(ctrl, rawValue);

    return this._enqueue(deviceId, async () => {
      if (this._disposed || !this._devices.has(deviceId)) return;
      const prevValues = { ...state.values };

      // Immediate local optimistic update for responsive UI (AGENTS.md)
      if (controlId !== 'dpi-stage-remove') {
        state.values[controlId] = value;
        this._ctx.devices.publishState(deviceId, buildPublishPayload(model, state));
      }

      let ok = false;
      try {
        await this._withHidChannel(hid.path, true, async (ch) => {
          const res = await adapt(ch, {
            modelId: model.id,
            hidProductId: hid.productId,
            controlId,
            operation: 'write',
            value,
            sequenceSeed: this._nextSeed(),
          });
          ok = Boolean(res && res.ok);
          if (ok) {
            // Re-read affected controls to confirm true hardware state.
            const confirmList = [controlId];
            if (controlId === 'dpi-stage' || controlId === 'dpi-stage-count' || controlId === 'dpi-stage-remove') {
              confirmList.push('dpi', 'dpi-stage', 'dpi-stage-count', 'dpi-stage-1', 'dpi-stage-2', 'dpi-stage-3', 'dpi-stage-4', 'dpi-stage-5', 'dpi-stage-6');
            } else if (controlId === 'dpi') {
              const curStage = state.values['dpi-stage'];
              if (typeof curStage === 'number') confirmList.push(`dpi-stage-${curStage}`);
            } else if (controlId === 'os-mode') {
              confirmList.push('win-lock');
            } else if (controlId === 'lighting-mode' || controlId === 'dpi-light-mode') {
              confirmList.push('backlight-brightness', 'lighting-speed', 'dpi-light-brightness', 'dpi-light-speed');
            } else if (controlId === 'sensor-sleep-enabled') {
              confirmList.push('sensor-sleep-time');
            }
            const seen = new Set();
            for (const cid of confirmList) {
              if (seen.has(cid) || cid === 'dpi-stage-remove') continue;
              seen.add(cid);
              if (!(model.controls || []).some((c) => c.id === cid)) continue;
              const r = await adapt(ch, {
                modelId: model.id,
                hidProductId: hid.productId,
                controlId: cid,
                operation: 'read',
                sequenceSeed: this._nextSeed(),
              });
              if (r.ok && r.kind === 'value') {
                state.values[cid] = r.value;
                if (Array.isArray(r.options) && r.options.length > 0) {
                  state.dynamicOptions[cid] = r.options;
                }
              }
            }
          }
        });
      } catch (_) {
        ok = false;
      }

      if (!ok) {
        // Silent rollback to confirmed state (AGENTS.md)
        state.values = prevValues;
      }
      if (!this._disposed && this._devices.has(deviceId)) {
        this._ctx.devices.publishState(deviceId, buildPublishPayload(model, state));
      }
      if (!ok) {
        throw new Error(`写入 ${controlId} 失败`);
      }
    });
  },

  async renderDetail(deviceId) {
    const entry = this._devices.get(deviceId);
    if (!entry) return [];
    // Never block detail rendering on HID I/O: return immediately with known state,
    // and trigger full control sync in the background if not yet loaded.
    if (entry.state.online && !entry.state.detailLoaded && !entry.state.detailLoading) {
      entry.state.detailLoading = true;
      void this._pollDevice(entry, true);
    }
    return renderDeviceBlocks(entry.model, entry.state);
  },

  async onCardAction({ deviceId, action, value }) {
    if (action === 'setControl' && value && typeof value === 'object') {
      return this._writeControl(deviceId, String(value.controlId || ''), value.value);
    }
    if (action.startsWith('set:')) {
      const cid = action.slice(4);
      const val = value && typeof value === 'object' && 'value' in value ? value.value : value;
      return this._writeControl(deviceId, cid, val);
    }
    // Direct property write via MCP `setProperty` (`target` is camelCase property key)
    const entry = this._devices.get(deviceId);
    if (entry) {
      const hit = (entry.model.controls || []).find(
        (c) => c.id === action || c.id.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase()) === action
      );
      if (hit) {
        return this._writeControl(deviceId, hit.id, value);
      }
    }
  },

  async onBlockAction({ deviceId, action, value }) {
    const entry = this._devices.get(deviceId);
    if (!entry) return;
    if (action === 'stage:add' || value === '__stage_add__') {
      const stageCfg = entry.model.view && entry.model.view.stages;
      const curCount = stageCfg && stageCfg.count ? entry.state.values[stageCfg.count] : null;
      if (typeof curCount === 'number' && curCount < 6) {
        return this._writeControl(deviceId, stageCfg.count, curCount + 1);
      }
      return;
    }
    if (action === 'stage:remove' || value === '__stage_remove__') {
      const stageCfg = entry.model.view && entry.model.view.stages;
      const curStage = stageCfg && stageCfg.active ? entry.state.values[stageCfg.active] : null;
      if (typeof curStage === 'number' && stageCfg.remove) {
        return this._writeControl(deviceId, stageCfg.remove, curStage);
      }
      return;
    }
    if (action.startsWith('set-scaled:')) {
      const parts = action.split(':');
      const scale = Number(parts[1]);
      const cid = parts.slice(2).join(':');
      const num = typeof value === 'number' ? value : Number(value);
      if (Number.isFinite(scale) && scale > 0 && Number.isFinite(num)) {
        return this._writeControl(deviceId, cid, Math.round(num / scale));
      }
      return;
    }
    if (action.startsWith('set-enum-index:')) {
      const cid = action.slice('set-enum-index:'.length);
      const ctrl = (entry.model.controls || []).find((c) => c.id === cid);
      const dyn = entry.state.dynamicOptions[cid];
      const base = ctrl?.options || [];
      const opts =
        Array.isArray(dyn) && dyn.length > 0
          ? dyn.map((v) => base.find((o) => o.value === v) || { value: v })
          : base;
      const idx = Math.round(Number(value));
      if (idx >= 0 && idx < opts.length) {
        return this._writeControl(deviceId, cid, opts[idx].value);
      }
      return;
    }
    if (action.startsWith('set-sleep-off:')) {
      const cid = action.slice('set-sleep-off:'.length);
      const checked = Boolean(value);
      if (checked) {
        const cur = entry.state.values[cid];
        if (typeof cur === 'number' && cur > 0) entry.state.lastSleepTime = cur;
        return this._writeControl(deviceId, cid, 0);
      }
      const restore =
        typeof entry.state.lastSleepTime === 'number' && entry.state.lastSleepTime > 0
          ? entry.state.lastSleepTime
          : 2;
      return this._writeControl(deviceId, cid, restore);
    }
    if (action.startsWith('set:')) {
      const cid = action.slice(4);
      if (cid === 'sleep-time' && Number(value) > 0) {
        entry.state.lastSleepTime = Math.round(Number(value));
      }
      return this._writeControl(deviceId, cid, value);
    }
  },
};
