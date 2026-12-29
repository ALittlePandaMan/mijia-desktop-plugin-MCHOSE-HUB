// src/blocks.mjs
function propKeyForControl(controlId) {
  return controlId.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}
function rangeBounds(control) {
  const ranges = control.ranges || [];
  if (!ranges.length) return { min: 0, max: 100, step: 1 };
  let min = Infinity;
  let max = -Infinity;
  let step = ranges[0].step || 1;
  for (const r of ranges) {
    if (r.min < min) min = r.min;
    if (r.max > max) max = r.max;
    if (r.step && r.step < step) step = r.step;
  }
  return { min, max, step };
}
function formatEnumLabel(control, val) {
  if (val === null || val === void 0) return "\u2014";
  const opt = (control.options || []).find((o) => o.value === val);
  return opt ? opt.label : String(val);
}
function ruleDisabled(view, values, controlId) {
  const rules = view && view.rules ? view.rules : null;
  if (!rules || !rules[controlId]) return false;
  const rule = rules[controlId];
  const srcVal = values[rule.source];
  if (srcVal === null || srcVal === void 0) return true;
  return Array.isArray(rule.allowed) && !rule.allowed.includes(srcVal);
}
function buildDeviceDescriptor(deviceId, model) {
  const controls = model.controls || [];
  const ctrlMap = new Map(controls.map((c) => [c.id, c]));
  const properties = {
    connectionText: {
      label: "\u8FDE\u63A5\u72B6\u6001",
      valueType: "string",
      readable: true,
      writable: false
    }
  };
  for (const ctrl of controls) {
    if (ctrl.id === "connection") continue;
    const key = propKeyForControl(ctrl.id);
    if (ctrl.kind === "reading") {
      const isBattery = ctrl.id === "battery";
      properties[key] = {
        label: ctrl.label,
        valueType: isBattery || ctrl.unit === "Hz" ? "integer" : "string",
        unit: isBattery ? "%" : ctrl.unit,
        readable: true,
        writable: false
      };
    } else if (ctrl.kind === "switch") {
      properties[key] = {
        label: ctrl.label,
        valueType: "boolean",
        readable: true,
        writable: true,
        riskTier: "L1"
      };
    } else if (ctrl.kind === "enum") {
      properties[key] = {
        label: ctrl.label,
        valueType: "enum",
        enumValues: (ctrl.options || []).map((o) => ({ value: o.value, label: o.label })),
        readable: true,
        writable: true,
        riskTier: "L1"
      };
    } else if (ctrl.kind === "range") {
      const b = rangeBounds(ctrl);
      properties[key] = {
        label: ctrl.label,
        valueType: "integer",
        unit: ctrl.unit,
        min: b.min,
        max: b.max,
        step: b.step,
        readable: true,
        writable: ctrl.id !== "dpi-stage-remove",
        riskTier: "L1"
      };
    }
  }
  const subtitle = [{ prop: "connectionText", fallback: "\u672A\u8FDE\u63A5" }];
  if (ctrlMap.has("battery")) {
    subtitle.push({ prop: "battery", suffix: "%", fallback: "\u2014" });
  }
  let largePresentation;
  if (ctrlMap.has("dpi")) {
    const b = rangeBounds(ctrlMap.get("dpi"));
    largePresentation = {
      kind: "stepper",
      prop: "dpi",
      action: "set:dpi",
      label: "DPI",
      unit: "DPI",
      min: b.min,
      max: b.max,
      step: 100
    };
  } else {
    const readingProps = [];
    if (ctrlMap.has("battery")) readingProps.push("battery");
    if (ctrlMap.has("polling-rate")) readingProps.push("pollingRate");
    else if (ctrlMap.has("polling-rate-reading")) readingProps.push("pollingRateReading");
    if (ctrlMap.has("lighting-mode")) readingProps.push("lightingMode");
    if (readingProps.length >= 2) {
      largePresentation = {
        kind: "readings",
        readingProps
      };
    }
  }
  const actions = {
    setControl: {
      label: "\u8C03\u8282\u5916\u8BBE\u53C2\u6570",
      description: "\u5199\u5165\u6307\u5B9A\u7684\u8FC8\u4ECE\u5916\u8BBE\u63A7\u5236\u9879\uFF08\u5982 DPI\u3001\u56DE\u62A5\u7387\u3001\u706F\u6548\u3001\u5F00\u5173\u7B49\uFF09",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          controlId: { type: "string", minLength: 1, maxLength: 64 },
          value: {}
        },
        required: ["controlId", "value"]
      },
      riskTier: "L1",
      idempotent: true
    }
  };
  if (ctrlMap.has("dpi")) {
    const b = rangeBounds(ctrlMap.get("dpi"));
    actions["set:dpi"] = {
      label: "\u8C03\u8282 DPI",
      description: "\u8BBE\u7F6E\u9F20\u6807\u5F53\u524D\u6321\u4F4D DPI",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          value: { type: "integer", minimum: b.min, maximum: b.max }
        },
        required: ["value"]
      },
      riskTier: "L1",
      idempotent: true
    };
  }
  return {
    deviceId,
    name: model.name,
    category: "peripheral",
    riskTier: "L1",
    properties,
    actions,
    card: {
      artwork: model.image || "assets/icon.png",
      subtitle,
      largePresentation
    }
  };
}
function buildPublishPayload(model, state) {
  const online = Boolean(state.online);
  const controls = model.controls || [];
  const hasBattery = controls.some((c) => c.id === "battery");
  const props = {
    connectionText: online ? "\u5DF2\u8FDE\u63A5" : "\u672A\u8FDE\u63A5"
  };
  for (const ctrl of controls) {
    if (ctrl.id === "connection") continue;
    const key = propKeyForControl(ctrl.id);
    if (Object.prototype.hasOwnProperty.call(state.values, ctrl.id)) {
      props[key] = state.values[ctrl.id];
    }
  }
  let subtitle = "\u672A\u8FDE\u63A5";
  if (online) {
    if (hasBattery && typeof state.values.battery === "number") {
      subtitle = `\u5DF2\u8FDE\u63A5 | ${state.values.battery}%`;
    } else {
      subtitle = "\u5DF2\u8FDE\u63A5";
    }
  } else if (state.reading) {
    subtitle = "\u6B63\u5728\u8BFB\u53D6";
  }
  return {
    connection: state.reading ? "reading" : online ? "connected" : "disconnected",
    properties: props,
    cardOverride: {
      active: online,
      artwork: model.image || "assets/icon.png",
      subtitle
    }
  };
}
function controlOptions(ctrl, state) {
  const dyn = state.dynamicOptions[ctrl.id];
  const base = ctrl.options || [];
  if (Array.isArray(dyn) && dyn.length > 0) {
    return dyn.map((v) => {
      const match = base.find((o) => o.value === v);
      return match || { value: v, label: ctrl.id === "polling-rate" ? `${v} Hz` : `\u7B2C ${v} \u6321` };
    });
  }
  return base;
}
function renderDeviceBlocks(model, state) {
  const controls = model.controls || [];
  const ctrlMap = new Map(controls.map((c) => [c.id, c]));
  const view = model.view || {};
  const online = Boolean(state.online);
  const values = state.values || {};
  const status = [];
  if (ctrlMap.has("battery")) {
    const bat = values.battery;
    status.push({
      label: "\u7535\u91CF",
      value: typeof bat === "number" ? `${bat}%` : "\u2014",
      icon: "battery"
    });
  }
  const blocks = [
    {
      type: "header",
      blockId: "mchose-header",
      title: model.name,
      artwork: model.image || "assets/icon.png",
      badge: model.deviceType === "keyboard" ? "\u952E\u76D8" : void 0,
      connection: {
        label: online ? "\u5DF2\u8FDE\u63A5" : "\u8BBE\u5907\u672A\u8FDE\u63A5",
        online
      },
      status: status.length ? status : void 0
    }
  ];
  const sections = Array.isArray(view.sections) ? view.sections : [];
  let blockSeq = 0;
  if (!sections.length) {
    const items = [];
    if (ctrlMap.has("battery")) {
      items.push({
        id: "battery",
        label: "\u7535\u91CF",
        value: typeof values.battery === "number" ? String(values.battery) : "\u2014",
        unit: "%"
      });
    }
    if (items.length) {
      blocks.push({
        type: "readings",
        blockId: "mchose-readings",
        title: "\u8BBE\u5907\u72B6\u6001",
        items
      });
    }
    return blocks;
  }
  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const sec = sections[sIdx];
    const secBlocks = [];
    for (const item of sec.items || []) {
      const kind = item.kind;
      const ids = item.controls || [];
      if (kind === "hidden" || !ids.length) continue;
      if (kind === "stepper") {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const b = rangeBounds(ctrl);
        const raw = values[cid];
        secBlocks.push({
          type: "stepper",
          blockId: `blk-${cid}-${blockSeq++}`,
          title: ctrl.label,
          prop: propKeyForControl(cid),
          value: typeof raw === "number" ? raw : null,
          min: b.min,
          max: b.max,
          step: item.quickStep || b.step || 50,
          unit: ctrl.unit || void 0,
          disabled: !online || ruleDisabled(view, values, cid),
          action: `set:${cid}`
        });
      } else if (kind === "stages") {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const opts = controlOptions(ctrl, state);
        const stageVal = values[cid];
        const stageCfg = view.stages || null;
        const count = stageCfg && stageCfg.count && typeof values[stageCfg.count] === "number" ? values[stageCfg.count] : opts.length;
        const visibleOpts = typeof count === "number" ? opts.filter((o) => Number(o.value) <= count) : opts;
        const stageUnit = stageCfg && ctrlMap.get(stageCfg.value)?.unit;
        const stageOptions = visibleOpts.map((o) => {
          const slotCid = stageCfg && stageCfg.slots ? stageCfg.slots[Number(o.value) - 1] : null;
          const slotDpi = slotCid ? values[slotCid] : null;
          return {
            value: o.value,
            label: typeof slotDpi === "number" ? `${slotDpi.toLocaleString("zh-CN")}${stageUnit ? ` ${stageUnit}` : ""}` : "\u2014",
            icon: `digit:${o.value}`
          };
        });
        if (stageCfg && stageCfg.count && stageCfg.remove) {
          stageOptions.push(
            {
              value: "__stage_add__",
              label: "\u6DFB\u52A0\u5F53\u524D\u6321\u4F4D",
              icon: "plus",
              disabled: !online || typeof count !== "number" || count >= 6
            },
            {
              value: "__stage_remove__",
              label: "\u5220\u9664\u5F53\u524D\u6321\u4F4D",
              icon: "minus",
              disabled: !online || typeof count !== "number" || count <= 1 || typeof stageVal !== "number"
            }
          );
        }
        secBlocks.push({
          type: "mode-card",
          blockId: `blk-${cid}-${blockSeq++}`,
          title: ctrl.label,
          subtitle: typeof stageVal === "number" ? `\u7B2C ${stageVal} \u6321` : "\u2014",
          prop: propKeyForControl(cid),
          selected: stageVal ?? null,
          options: stageOptions,
          variant: "icons",
          disabled: !online,
          action: `set:${cid}`
        });
      } else if (kind === "rate") {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const opts = controlOptions(ctrl, state);
        const ranked = (ctrl.options || []).map((o) => Number(o.value)).sort((a, b) => a - b);
        secBlocks.push({
          type: "mode-card",
          blockId: `blk-${cid}-${blockSeq++}`,
          title: ctrl.label,
          subtitle: formatEnumLabel(ctrl, values[cid]),
          prop: propKeyForControl(cid),
          selected: values[cid] ?? null,
          options: opts.map((o) => {
            const idx = ranked.indexOf(Number(o.value));
            const strength = ranked.length <= 1 || idx < 0 ? 4 : 1 + Math.round(3 * idx / (ranked.length - 1));
            return { value: o.value, label: o.label, icon: `rate-bars:${strength}` };
          }),
          variant: "icons",
          disabled: !online || ruleDisabled(view, values, cid),
          action: `set:${cid}`
        });
      } else if (kind === "choices") {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const baseOpts = controlOptions(ctrl, state);
        const omit = Array.isArray(item.omit) ? item.omit : null;
        const opts = omit ? baseOpts.filter((o) => !omit.includes(o.value)) : baseOpts;
        const disabled = !online || ruleDisabled(view, values, cid);
        const iconMap = item.icons || {};
        secBlocks.push({
          type: "mode-card",
          blockId: `blk-${cid}-${blockSeq++}`,
          title: ctrl.label,
          subtitle: formatEnumLabel(ctrl, values[cid]),
          prop: propKeyForControl(cid),
          selected: values[cid] ?? null,
          options: opts.map((o) => {
            if (item.segments) return { value: o.value, label: o.label };
            let glyph = iconMap[String(o.value)] || iconMap["*"] || void 0;
            if (!glyph) {
              if (o.label === "Windows") glyph = "windows";
              else if (o.label === "macOS") glyph = "macos";
              else glyph = "device";
            }
            return { value: o.value, label: o.label, icon: glyph };
          }),
          variant: item.segments ? "segments" : "icons",
          disabled,
          action: `set:${cid}`
        });
      } else if (kind === "brightness") {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const b = rangeBounds(ctrl);
        const raw = values[cid];
        const disabled = !online || ruleDisabled(view, values, cid);
        const scale = typeof item.scale === "number" && item.scale > 1 ? item.scale : 1;
        if (b.max * scale === 100 && b.min * scale <= 25 || b.max === 100 && b.min <= 25) {
          secBlocks.push({
            type: "brightness",
            blockId: `blk-${cid}-${blockSeq++}`,
            title: ctrl.label,
            prop: propKeyForControl(cid),
            value: typeof raw === "number" ? raw * scale : null,
            min: b.min * scale,
            max: b.max * scale,
            step: (b.step || 1) * scale,
            disabled,
            action: scale > 1 ? `set-scaled:${scale}:${cid}` : `set:${cid}`
          });
        } else {
          secBlocks.push({
            type: "slider",
            blockId: `blk-${cid}-${blockSeq++}`,
            title: ctrl.label,
            prop: propKeyForControl(cid),
            value: typeof raw === "number" ? raw : null,
            min: b.min,
            max: b.max,
            step: b.step || 1,
            unit: ctrl.unit || (item.scale ? "\u6321" : item.suffix ? item.suffix.trim() : void 0) || void 0,
            disabled,
            action: `set:${cid}`
          });
        }
      } else if (kind === "range" || kind === "discrete") {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const b = rangeBounds(ctrl);
        const raw = values[cid];
        const disabled = !online || ruleDisabled(view, values, cid);
        secBlocks.push({
          type: "slider",
          blockId: `blk-${cid}-${blockSeq++}`,
          title: ctrl.label,
          prop: propKeyForControl(cid),
          value: typeof raw === "number" ? raw : null,
          min: b.min,
          max: b.max,
          step: b.step || 1,
          unit: ctrl.unit || (item.suffix ? item.suffix.trim() : void 0) || void 0,
          discrete: kind === "discrete" ? true : void 0,
          disabled,
          action: `set:${cid}`
        });
      } else if (kind === "sleep") {
        const timeCid = ids[0];
        const toggleCid = ids.length > 1 ? ids[1] : null;
        const timeCtrl = ctrlMap.get(timeCid);
        const toggleCtrl = toggleCid ? ctrlMap.get(toggleCid) : null;
        if (!timeCtrl) continue;
        const sleepEnabled = toggleCtrl ? Boolean(values[toggleCid]) : true;
        const footerSwitch = toggleCtrl ? {
          id: toggleCid,
          label: toggleCtrl.label,
          prop: propKeyForControl(toggleCid),
          checked: sleepEnabled,
          disabled: !online,
          action: `set:${toggleCid}`
        } : item.offLabel ? {
          id: `${timeCid}-off`,
          label: item.offLabel,
          checked: typeof values[timeCid] === "number" && values[timeCid] === 0,
          disabled: !online || typeof values[timeCid] !== "number",
          action: `set-sleep-off:${timeCid}`
        } : void 0;
        if (timeCtrl.kind === "enum") {
          const opts = controlOptions(timeCtrl, state);
          const raw = values[timeCid];
          const idx = raw !== void 0 && raw !== null ? opts.findIndex((o) => o.value === raw) : -1;
          const disabled = !online || !sleepEnabled || ruleDisabled(view, values, timeCid);
          secBlocks.push({
            type: "slider",
            blockId: `blk-${timeCid}-${blockSeq++}`,
            title: timeCtrl.label,
            prop: propKeyForControl(timeCid),
            value: idx >= 0 ? idx : null,
            min: 0,
            max: Math.max(0, opts.length - 1),
            step: 1,
            discrete: true,
            valueLabels: opts.map((o) => o.label),
            footerSwitch,
            disabled,
            action: `set-enum-index:${timeCid}`
          });
        } else {
          const b = rangeBounds(timeCtrl);
          const raw = values[timeCid];
          const scale = typeof item.scale === "number" && item.scale > 0 ? item.scale : 1;
          const suffix = item.suffix ?? (timeCtrl.unit ? ` ${timeCtrl.unit}` : " \u5206\u949F");
          const minTick = item.offLabel ? 0 : typeof item.minimum === "number" ? item.minimum : b.min;
          const step = b.step || 1;
          const labels = [];
          for (let tick = minTick; tick <= b.max; tick += step) {
            if (item.offLabel && tick === 0) {
              labels.push(item.offLabel);
            } else {
              const scaled = Number((tick * scale).toFixed(scale > 1 ? 0 : 2));
              labels.push(`${scaled}${suffix}`);
            }
          }
          const isOff = Boolean(item.offLabel && raw === 0);
          const disabled = !online || !sleepEnabled || isOff || ruleDisabled(view, values, timeCid);
          secBlocks.push({
            type: "slider",
            blockId: `blk-${timeCid}-${blockSeq++}`,
            title: timeCtrl.label,
            prop: propKeyForControl(timeCid),
            value: typeof raw === "number" ? raw : null,
            min: minTick,
            max: b.max,
            step,
            valueLabels: labels,
            footerSwitch,
            disabled,
            action: `set:${timeCid}`
          });
        }
      } else if (kind === "switches") {
        const switchItems = [];
        for (const cid of ids) {
          const ctrl = ctrlMap.get(cid);
          if (!ctrl) continue;
          const osMacBlocked = cid === "win-lock" && values["os-mode"] === 2;
          switchItems.push({
            id: cid,
            label: ctrl.label,
            prop: propKeyForControl(cid),
            checked: Boolean(values[cid]),
            disabled: !online || osMacBlocked || ruleDisabled(view, values, cid),
            action: `set:${cid}`
          });
        }
        if (switchItems.length) {
          secBlocks.push({
            type: "switches",
            blockId: `blk-sw-${sIdx}-${blockSeq++}`,
            items: switchItems
          });
        }
      } else if (kind === "control") {
        const readingItems = [];
        for (const cid of ids) {
          const ctrl = ctrlMap.get(cid);
          if (!ctrl) continue;
          const raw = values[cid];
          const text = ctrl.kind === "enum" ? formatEnumLabel(ctrl, raw) : raw !== null && raw !== void 0 ? String(raw) : "\u2014";
          readingItems.push({
            id: cid,
            label: ctrl.label,
            value: text,
            unit: ctrl.unit || void 0
          });
        }
        if (readingItems.length) {
          secBlocks.push({
            type: "readings",
            blockId: `blk-read-${sIdx}-${blockSeq++}`,
            items: readingItems
          });
        }
      }
    }
    if (secBlocks.length) {
      if (sec.title) {
        blocks.push({
          type: "section",
          blockId: `sec-${sIdx}`,
          title: sec.title
        });
      }
      for (const b of secBlocks) blocks.push(b);
    }
  }
  return blocks;
}

// src/catalog.mjs
var CONTROL_SETS = [[{ "id": "connection", "label": "\u8BBE\u5907\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading" }, { "id": "dpi", "label": "DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 1, "label": "1 mm" }, { "value": 2, "label": "2 mm" }] }, { "id": "sensor-mode", "label": "\u4F20\u611F\u5668\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "\u7701\u7535\uFF08LP\uFF09" }, { "value": 1, "label": "\u9AD8\u6027\u80FD\uFF08HP\uFF09" }] }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "enum", "options": [{ "value": 30, "label": "30 \u79D2" }, { "value": 60, "label": "1 \u5206\u949F" }, { "value": 300, "label": "5 \u5206\u949F" }, { "value": 600, "label": "10 \u5206\u949F" }, { "value": 900, "label": "15 \u5206\u949F" }, { "value": 1200, "label": "20 \u5206\u949F" }, { "value": 1500, "label": "25 \u5206\u949F" }, { "value": 1800, "label": "30 \u5206\u949F" }, { "value": 2100, "label": "35 \u5206\u949F" }, { "value": 2400, "label": "40 \u5206\u949F" }] }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }, { "id": "dpi-light-mode", "label": "\u706F\u6548\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE" }, { "value": 2, "label": "\u547C\u5438" }] }, { "id": "dpi-light-brightness", "label": "DPI \u706F\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 10, "step": 1 }] }, { "id": "dpi-light-speed", "label": "\u547C\u5438\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }], [{ "id": "connection", "label": "\u8BBE\u5907\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading" }, { "id": "dpi", "label": "DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 1, "label": "1 mm" }, { "value": 2, "label": "2 mm" }] }, { "id": "sensor-mode", "label": "\u4F20\u611F\u5668\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "\u7701\u7535\uFF08LP\uFF09" }, { "value": 1, "label": "\u9AD8\u6027\u80FD\uFF08HP\uFF09" }] }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "enum", "options": [{ "value": 30, "label": "30 \u79D2" }, { "value": 60, "label": "1 \u5206\u949F" }, { "value": 300, "label": "5 \u5206\u949F" }, { "value": 600, "label": "10 \u5206\u949F" }, { "value": 900, "label": "15 \u5206\u949F" }, { "value": 1200, "label": "20 \u5206\u949F" }, { "value": 1500, "label": "25 \u5206\u949F" }, { "value": 1800, "label": "30 \u5206\u949F" }, { "value": 2100, "label": "35 \u5206\u949F" }, { "value": 2400, "label": "40 \u5206\u949F" }] }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }, { "id": "dpi-light-mode", "label": "\u706F\u6548\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE" }, { "value": 2, "label": "\u547C\u5438" }] }, { "id": "dpi-light-brightness", "label": "DPI \u706F\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 10, "step": 1 }] }, { "id": "dpi-light-speed", "label": "\u547C\u5438\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }] }, { "id": "polling-rate", "kind": "enum", "label": "\u56DE\u62A5\u7387", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }] }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }] }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }] }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }] }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }] }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }] }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }], [{ "id": "connection", "label": "\u8BBE\u5907\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading" }, { "id": "dpi", "label": "DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 1, "label": "1 mm" }, { "value": 2, "label": "2 mm" }] }, { "id": "sensor-mode", "label": "\u4F20\u611F\u5668\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "\u7701\u7535\uFF08LP\uFF09" }, { "value": 1, "label": "\u9AD8\u6027\u80FD\uFF08HP\uFF09" }] }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "enum", "options": [{ "value": 30, "label": "30 \u79D2" }, { "value": 60, "label": "1 \u5206\u949F" }, { "value": 300, "label": "5 \u5206\u949F" }, { "value": 600, "label": "10 \u5206\u949F" }, { "value": 900, "label": "15 \u5206\u949F" }, { "value": 1200, "label": "20 \u5206\u949F" }, { "value": 1500, "label": "25 \u5206\u949F" }, { "value": 1800, "label": "30 \u5206\u949F" }, { "value": 2100, "label": "35 \u5206\u949F" }, { "value": 2400, "label": "40 \u5206\u949F" }] }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }, { "id": "dpi-light-mode", "label": "\u706F\u6548\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE" }, { "value": 2, "label": "\u547C\u5438" }] }, { "id": "dpi-light-brightness", "label": "DPI \u706F\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 10, "step": 1 }] }, { "id": "dpi-light-speed", "label": "\u547C\u5438\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }, { "id": "long-range", "label": "\u8FDC\u8DDD\u79BB\u6A21\u5F0F", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 13, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 21, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 25, "max": 100, "step": 25 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 4, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "lighting-multicolor", "label": "\u591A\u5F69\u706F\u5149", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8BBE\u5907\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading" }, { "id": "dpi", "label": "DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 50, "max": 26e3, "step": 50 }, { "min": 26100, "max": 32e3, "step": 100 }] }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 1, "label": "1 mm" }, { "value": 2, "label": "2 mm" }] }, { "id": "sensor-mode", "label": "\u4F20\u611F\u5668\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "\u7701\u7535\uFF08LP\uFF09" }, { "value": 1, "label": "\u9AD8\u6027\u80FD\uFF08HP\uFF09" }] }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "enum", "options": [{ "value": 30, "label": "30 \u79D2" }, { "value": 60, "label": "1 \u5206\u949F" }, { "value": 300, "label": "5 \u5206\u949F" }, { "value": 600, "label": "10 \u5206\u949F" }, { "value": 900, "label": "15 \u5206\u949F" }, { "value": 1200, "label": "20 \u5206\u949F" }, { "value": 1500, "label": "25 \u5206\u949F" }, { "value": 1800, "label": "30 \u5206\u949F" }, { "value": 2100, "label": "35 \u5206\u949F" }, { "value": 2400, "label": "40 \u5206\u949F" }] }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }, { "id": "dpi-light-mode", "label": "\u706F\u6548\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE" }, { "value": 2, "label": "\u547C\u5438" }] }, { "id": "dpi-light-brightness", "label": "DPI \u706F\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 10, "step": 1 }] }, { "id": "dpi-light-speed", "label": "\u547C\u5438\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }, { "id": "long-range", "label": "\u8FDC\u8DDD\u79BB\u6A21\u5F0F", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate-reading", "label": "\u56DE\u62A5\u7387", "kind": "reading", "unit": "Hz" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 14, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 19, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 25, "max": 100, "step": 25 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 0, "max": 5, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 13, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 21, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 25, "max": 100, "step": 25 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 4, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 13, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 21, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 9, "step": 1 }] }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 4, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "label": "\u5F69\u8679\u8F6C\u76D8", "value": 6 }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 13, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 21, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 25, "max": 100, "step": 25 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 4, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 42e3, "step": 1 }] }, { "id": "polling-rate", "kind": "enum", "label": "\u56DE\u62A5\u7387", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 42e3, "step": 1 }] }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 42e3, "step": 1 }] }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 42e3, "step": 1 }] }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 42e3, "step": 1 }] }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 42e3, "step": 1 }] }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "unit": "DPI", "ranges": [{ "min": 200, "max": 42e3, "step": 1 }] }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "debounce-left", "label": "\u5DE6\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "debounce-right", "label": "\u53F3\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 10, "label": "1 mm" }, { "value": 20, "label": "2 mm" }] }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 5e4, "step": 50 }], "unit": "DPI" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 5e4, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 5e4, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 5e4, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 5e4, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 5e4, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 5e4, "step": 50 }], "unit": "DPI" }, { "id": "debounce-left", "label": "\u5DE6\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "debounce-right", "label": "\u53F3\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 7, "label": "0.7 mm" }, { "value": 9, "label": "0.9 mm" }, { "value": 12, "label": "1.2 mm" }, { "value": 14, "label": "1.4 mm" }, { "value": 17, "label": "1.7 mm" }] }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "debounce-left", "label": "\u5DE6\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "debounce-right", "label": "\u53F3\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 7, "label": "0.7 mm" }, { "value": 10, "label": "1 mm" }, { "value": 20, "label": "2 mm" }] }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 50 }], "unit": "DPI" }, { "id": "debounce-left", "label": "\u5DE6\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "debounce-right", "label": "\u53F3\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 10, "label": "1 mm" }, { "value": 20, "label": "2 mm" }] }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 42e3, "step": 50 }], "unit": "DPI" }, { "id": "debounce-left", "label": "\u5DE6\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "debounce-right", "label": "\u53F3\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 7, "label": "0.7 mm" }, { "value": 10, "label": "1 mm" }, { "value": 20, "label": "2 mm" }] }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 18e3, "step": 50 }], "unit": "DPI" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 18e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 18e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 18e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 18e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 18e3, "step": 50 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 18e3, "step": 50 }], "unit": "DPI" }, { "id": "debounce-left", "label": "\u5DE6\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "debounce-right", "label": "\u53F3\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 1, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 10, "label": "1 mm" }, { "value": 20, "label": "2 mm" }] }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "sensor-sleep-enabled", "label": "\u542F\u7528\u4F11\u7720", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 100, "step": 1 }], "unit": "\u5206\u949F" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 100, "step": 1 }], "unit": "\u5206\u949F" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 13, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 21, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 25, "max": 100, "step": 25 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 4, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "lighting-multicolor", "label": "\u591A\u5F69\u706F\u5149", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate-reading", "label": "\u56DE\u62A5\u7387", "kind": "reading", "unit": "Hz" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 14, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 19, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 25, "max": 100, "step": 25 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 0, "max": 5, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 13, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 21, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 25, "max": 100, "step": 25 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 4, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 13, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 21, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 9, "step": 1 }] }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 4, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u4E00\u89E6\u5373\u53D1" }, { "value": 5, "label": "\u96E8\u4E2D\u6F2B\u6B65" }, { "label": "\u5F69\u8679\u8F6C\u76D8", "value": 6 }, { "value": 7, "label": "\u6D9F\u6F2A\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 10, "label": "\u5DDD\u6D41\u4E0D\u606F" }, { "value": 11, "label": "\u968F\u6CE2\u9010\u6D41" }, { "value": 12, "label": "\u5982\u5F71\u968F\u5F62" }, { "value": 13, "label": "\u6B63\u5F26\u5149\u6CE2" }, { "value": 15, "label": "\u65CB\u8F6C\u98CE\u8F66" }, { "value": 16, "label": "\u4E03\u5F69\u7011\u5E03" }, { "value": 17, "label": "\u82B1\u5F00\u5BCC\u8D35" }, { "value": 0, "label": "\u5173\u95ED\u706F\u6548" }, { "value": 21, "label": "\u81EA\u5B9A\u4E49\u706F\u6548" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 25, "max": 100, "step": 25 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 4, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 40, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "top-speed", "label": "Top Speed \u8D85\u4F4E\u5EF6\u8FDF", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u6A2A\u5411\u6CE2\u6D6A" }, { "value": 5, "label": "\u7EBF\u6027\u6E10\u53D8" }, { "value": 6, "label": "\u7EB5\u5411\u6CE2\u6D6A" }, { "value": 7, "label": "\u4E2D\u5FC3\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 9, "label": "\u8FEA\u65AF\u79D1" }, { "value": 10, "label": "\u4E2D\u5FC3\u65CB\u6DA1" }, { "value": 11, "label": "\u81EA\u4E0B\u800C\u4E0A" }, { "value": 12, "label": "\u5F39\u8DF3" }, { "value": 13, "label": "\u89E6\u53D1\u6D9F\u6F2A" }, { "value": 14, "label": "\u5E38\u9A7B\u6D9F\u6F2A" }, { "value": 15, "label": "\u968F\u5F71\u89E6\u53D1" }, { "value": 16, "label": "\u89E6\u53D1\u70DF\u82B1" }, { "value": 17, "label": "\u89E6\u53D1\u5149\u675F" }, { "value": 18, "label": "\u659C\u5411\u6D41\u52A8" }, { "value": 19, "label": "\u6FC0\u5149\u96E8" }, { "value": 20, "label": "\u661F\u5149\u95EA\u70C1" }, { "value": 21, "label": "\u70DF\u82B1" }, { "value": 22, "label": "\u4E09\u89D2\u5F39\u8DF3" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 100, "step": 1 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }] }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u6A2A\u5411\u6CE2\u6D6A" }, { "value": 5, "label": "\u7EBF\u6027\u6E10\u53D8" }, { "value": 6, "label": "\u7EB5\u5411\u6CE2\u6D6A" }, { "value": 7, "label": "\u4E2D\u5FC3\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 9, "label": "\u8FEA\u65AF\u79D1" }, { "value": 10, "label": "\u4E2D\u5FC3\u65CB\u6DA1" }, { "value": 11, "label": "\u81EA\u4E0B\u800C\u4E0A" }, { "value": 12, "label": "\u5F39\u8DF3" }, { "value": 13, "label": "\u89E6\u53D1\u6D9F\u6F2A" }, { "value": 14, "label": "\u5E38\u9A7B\u6D9F\u6F2A" }, { "value": 15, "label": "\u968F\u5F71\u89E6\u53D1" }, { "value": 16, "label": "\u89E6\u53D1\u70DF\u82B1" }, { "value": 17, "label": "\u89E6\u53D1\u5149\u675F" }, { "value": 18, "label": "\u659C\u5411\u6D41\u52A8" }, { "value": 19, "label": "\u6FC0\u5149\u96E8" }, { "value": 20, "label": "\u661F\u5149\u95EA\u70C1" }, { "value": 21, "label": "\u70DF\u82B1" }, { "value": 22, "label": "\u4E09\u89D2\u5F39\u8DF3" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 100, "step": 1 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 120, "step": 2 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }] }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate-reading", "label": "\u56DE\u62A5\u7387", "kind": "reading", "unit": "Hz" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u6A2A\u5411\u6CE2\u6D6A" }, { "value": 5, "label": "\u7EBF\u6027\u6E10\u53D8" }, { "value": 6, "label": "\u7EB5\u5411\u6CE2\u6D6A" }, { "value": 7, "label": "\u4E2D\u5FC3\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 9, "label": "\u8FEA\u65AF\u79D1" }, { "value": 10, "label": "\u4E2D\u5FC3\u65CB\u6DA1" }, { "value": 11, "label": "\u81EA\u4E0B\u800C\u4E0A" }, { "value": 12, "label": "\u5F39\u8DF3" }, { "value": 13, "label": "\u89E6\u53D1\u6D9F\u6F2A" }, { "value": 14, "label": "\u5E38\u9A7B\u6D9F\u6F2A" }, { "value": 15, "label": "\u968F\u5F71\u89E6\u53D1" }, { "value": 16, "label": "\u89E6\u53D1\u70DF\u82B1" }, { "value": 17, "label": "\u89E6\u53D1\u5149\u675F" }, { "value": 18, "label": "\u659C\u5411\u6D41\u52A8" }, { "value": 19, "label": "\u6FC0\u5149\u96E8" }, { "value": 20, "label": "\u661F\u5149\u95EA\u70C1" }, { "value": 21, "label": "\u70DF\u82B1" }, { "value": 22, "label": "\u4E09\u89D2\u5F39\u8DF3" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 100, "step": 1 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u6A2A\u5411\u6CE2\u6D6A" }, { "value": 5, "label": "\u7EBF\u6027\u6E10\u53D8" }, { "value": 6, "label": "\u7EB5\u5411\u6CE2\u6D6A" }, { "value": 7, "label": "\u4E2D\u5FC3\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 9, "label": "\u8FEA\u65AF\u79D1" }, { "value": 10, "label": "\u4E2D\u5FC3\u65CB\u6DA1" }, { "value": 11, "label": "\u81EA\u4E0B\u800C\u4E0A" }, { "value": 12, "label": "\u5F39\u8DF3" }, { "value": 13, "label": "\u89E6\u53D1\u6D9F\u6F2A" }, { "value": 14, "label": "\u5E38\u9A7B\u6D9F\u6F2A" }, { "value": 15, "label": "\u968F\u5F71\u89E6\u53D1" }, { "value": 16, "label": "\u89E6\u53D1\u70DF\u82B1" }, { "value": 17, "label": "\u89E6\u53D1\u5149\u675F" }, { "value": 18, "label": "\u659C\u5411\u6D41\u52A8" }, { "value": 19, "label": "\u6FC0\u5149\u96E8" }, { "value": 20, "label": "\u661F\u5149\u95EA\u70C1" }, { "value": 21, "label": "\u70DF\u82B1" }, { "value": 22, "label": "\u4E09\u89D2\u5F39\u8DF3" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 100, "step": 1 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }, { "value": 16e3, "label": "16000 Hz" }] }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }] }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u6A2A\u5411\u6CE2\u6D6A" }, { "value": 5, "label": "\u7EBF\u6027\u6E10\u53D8" }, { "value": 6, "label": "\u7EB5\u5411\u6CE2\u6D6A" }, { "value": 7, "label": "\u4E2D\u5FC3\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 9, "label": "\u8FEA\u65AF\u79D1" }, { "value": 10, "label": "\u4E2D\u5FC3\u65CB\u6DA1" }, { "value": 11, "label": "\u81EA\u4E0B\u800C\u4E0A" }, { "value": 12, "label": "\u5F39\u8DF3" }, { "value": 13, "label": "\u89E6\u53D1\u6D9F\u6F2A" }, { "value": 14, "label": "\u5E38\u9A7B\u6D9F\u6F2A" }, { "value": 15, "label": "\u968F\u5F71\u89E6\u53D1" }, { "value": 16, "label": "\u89E6\u53D1\u70DF\u82B1" }, { "value": 17, "label": "\u89E6\u53D1\u5149\u675F" }, { "value": 18, "label": "\u659C\u5411\u6D41\u52A8" }, { "value": 19, "label": "\u6FC0\u5149\u96E8" }, { "value": 20, "label": "\u661F\u5149\u95EA\u70C1" }, { "value": 21, "label": "\u70DF\u82B1" }, { "value": 22, "label": "\u4E09\u89D2\u5F39\u8DF3" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 100, "step": 1 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 120, "step": 2 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 1e3, "label": "1000 Hz" }, { "value": 2e3, "label": "2000 Hz" }, { "value": 4e3, "label": "4000 Hz" }, { "value": 8e3, "label": "8000 Hz" }] }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "lighting-mode", "label": "\u706F\u5149\u6548\u679C", "kind": "enum", "options": [{ "value": 0, "label": "\u5173\u95ED" }, { "value": 1, "label": "\u5E38\u4EAE\u6A21\u5F0F" }, { "value": 2, "label": "\u547C\u5438\u6A21\u5F0F" }, { "value": 3, "label": "\u68A6\u5E7B\u5F69\u8679" }, { "value": 4, "label": "\u6A2A\u5411\u6CE2\u6D6A" }, { "value": 5, "label": "\u7EBF\u6027\u6E10\u53D8" }, { "value": 6, "label": "\u7EB5\u5411\u6CE2\u6D6A" }, { "value": 7, "label": "\u4E2D\u5FC3\u6269\u6563" }, { "value": 8, "label": "\u7E41\u661F\u70B9\u70B9" }, { "value": 9, "label": "\u8FEA\u65AF\u79D1" }, { "value": 10, "label": "\u4E2D\u5FC3\u65CB\u6DA1" }, { "value": 11, "label": "\u81EA\u4E0B\u800C\u4E0A" }, { "value": 12, "label": "\u5F39\u8DF3" }, { "value": 13, "label": "\u89E6\u53D1\u6D9F\u6F2A" }, { "value": 14, "label": "\u5E38\u9A7B\u6D9F\u6F2A" }, { "value": 15, "label": "\u968F\u5F71\u89E6\u53D1" }, { "value": 16, "label": "\u89E6\u53D1\u70DF\u82B1" }, { "value": 17, "label": "\u89E6\u53D1\u5149\u675F" }, { "value": 18, "label": "\u659C\u5411\u6D41\u52A8" }, { "value": 19, "label": "\u6FC0\u5149\u96E8" }, { "value": 20, "label": "\u661F\u5149\u95EA\u70C1" }, { "value": 21, "label": "\u70DF\u82B1" }, { "value": 22, "label": "\u4E09\u89D2\u5F39\u8DF3" }] }, { "id": "backlight-brightness", "label": "\u80CC\u5149\u4EAE\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 100, "step": 1 }], "unit": "%" }, { "id": "lighting-speed", "label": "\u706F\u6548\u901F\u5EA6", "kind": "range", "ranges": [{ "min": 1, "max": 5, "step": 1 }] }, { "id": "sleep-time", "label": "\u4F11\u7720\u65F6\u95F4", "kind": "range", "ranges": [{ "min": 0, "max": 120, "step": 2 }] }, { "id": "os-mode", "label": "\u952E\u4F4D\u6A21\u5F0F", "kind": "enum", "options": [{ "value": 0, "label": "Windows" }, { "value": 2, "label": "macOS" }] }, { "id": "win-lock", "label": "Win \u952E\u9501\u5B9A", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 100, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 1, "label": "1 mm" }, { "value": 2, "label": "2 mm" }] }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 12e3, "step": 1 }], "unit": "DPI" }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 100, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 1, "label": "1 mm" }, { "value": 2, "label": "2 mm" }] }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 100, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 1, "label": "1 mm" }, { "value": 2, "label": "2 mm" }] }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }, { "id": "dpi", "label": "DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "polling-rate", "label": "\u56DE\u62A5\u7387", "kind": "enum", "options": [{ "value": 125, "label": "125 Hz" }, { "value": 250, "label": "250 Hz" }, { "value": 500, "label": "500 Hz" }, { "value": 1e3, "label": "1000 Hz" }] }, { "id": "dpi-stage", "label": "DPI \u6321\u4F4D", "kind": "enum", "options": [{ "value": 1, "label": "\u7B2C 1 \u6321" }, { "value": 2, "label": "\u7B2C 2 \u6321" }, { "value": 3, "label": "\u7B2C 3 \u6321" }, { "value": 4, "label": "\u7B2C 4 \u6321" }, { "value": 5, "label": "\u7B2C 5 \u6321" }, { "value": 6, "label": "\u7B2C 6 \u6321" }] }, { "id": "dpi-stage-count", "label": "DPI \u6321\u4F4D\u6570\u91CF", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-remove", "label": "\u5220\u9664\u5F53\u524D\u6321\u4F4D", "kind": "range", "ranges": [{ "min": 1, "max": 6, "step": 1 }] }, { "id": "dpi-stage-1", "label": "\u7B2C 1 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-2", "label": "\u7B2C 2 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-3", "label": "\u7B2C 3 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-4", "label": "\u7B2C 4 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-5", "label": "\u7B2C 5 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "dpi-stage-6", "label": "\u7B2C 6 \u6321 DPI", "kind": "range", "ranges": [{ "min": 200, "max": 26e3, "step": 1 }], "unit": "DPI" }, { "id": "debounce", "label": "\u6309\u952E\u6D88\u6296", "kind": "range", "ranges": [{ "min": 0, "max": 20, "step": 1 }], "unit": "ms" }, { "id": "sensor-sleep-time", "label": "\u4F20\u611F\u5668\u4F11\u7720", "kind": "range", "ranges": [{ "min": 0, "max": 100, "step": 1 }], "unit": "\u5206\u949F" }, { "id": "lod", "label": "\u62AC\u5347\u9AD8\u5EA6", "kind": "enum", "options": [{ "value": 1, "label": "1 mm" }, { "value": 2, "label": "2 mm" }] }, { "id": "motion-sync", "label": "Motion Sync", "kind": "switch" }, { "id": "angle-snapping", "label": "\u76F4\u7EBF\u4FEE\u6B63", "kind": "switch" }, { "id": "ripple-control", "label": "\u6CE2\u7EB9\u63A7\u5236", "kind": "switch" }], [{ "id": "connection", "label": "\u8FDE\u63A5\u72B6\u6001", "kind": "reading" }, { "id": "battery", "label": "\u7535\u91CF", "kind": "reading", "unit": "%" }]];
var VIEW_SETS = [{ "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "stepper", "controls": ["dpi"], "quickStep": 100 }, { "kind": "stages", "controls": ["dpi-stage"] }, { "kind": "hidden", "controls": ["dpi-stage-count", "dpi-stage-remove", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"] }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "range", "controls": ["debounce"] }] }, { "title": "\u4F20\u611F\u5668", "items": [{ "kind": "choices", "controls": ["lod"], "icons": { "*": "arrow" } }, { "kind": "choices", "controls": ["sensor-mode"], "icons": { "0": "leaf", "*": "power" } }, { "kind": "switches", "controls": ["motion-sync", "angle-snapping", "ripple-control"] }] }, { "title": "\u7535\u6E90\u4E0E\u8FDE\u63A5", "items": [{ "kind": "sleep", "controls": ["sensor-sleep-time", "sensor-sleep-enabled"] }] }, { "title": "DPI \u6307\u793A\u706F", "items": [{ "kind": "choices", "controls": ["dpi-light-mode"], "icons": { "0": "power", "1": "sun", "2": "wind" } }, { "kind": "brightness", "controls": ["dpi-light-brightness"], "scale": 10, "suffix": "%" }, { "kind": "discrete", "controls": ["dpi-light-speed"], "suffix": " \u6321" }] }], "rules": { "sensor-mode": { "source": "polling-rate", "allowed": [125, 250, 500, 1e3], "scoped": false }, "sensor-sleep-time": { "source": "sensor-sleep-enabled", "allowed": [true], "scoped": false }, "dpi-light-brightness": { "source": "dpi-light-mode", "allowed": [1], "scoped": false }, "dpi-light-speed": { "source": "dpi-light-mode", "allowed": [2], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "stages": { "active": "dpi-stage", "value": "dpi", "slots": ["dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"], "count": "dpi-stage-count", "remove": "dpi-stage-remove" } }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "stepper", "controls": ["dpi"] }, { "kind": "stages", "controls": ["dpi-stage"] }, { "kind": "hidden", "controls": ["dpi-stage-count", "dpi-stage-remove", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"] }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "range", "controls": ["debounce"] }] }, { "title": "\u7535\u6E90\u4E0E\u8FDE\u63A5", "items": [{ "kind": "sleep", "controls": ["sensor-sleep-time", "sensor-sleep-enabled"] }] }], "rules": { "sensor-sleep-time": { "source": "sensor-sleep-enabled", "allowed": [true], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "stages": { "active": "dpi-stage", "value": "dpi", "slots": ["dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"], "count": "dpi-stage-count", "remove": "dpi-stage-remove" } }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "stepper", "controls": ["dpi"], "quickStep": 100 }, { "kind": "stages", "controls": ["dpi-stage"] }, { "kind": "hidden", "controls": ["dpi-stage-count", "dpi-stage-remove", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"] }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "range", "controls": ["debounce"] }] }, { "title": "\u4F20\u611F\u5668", "items": [{ "kind": "choices", "controls": ["lod"], "icons": { "*": "arrow" } }, { "kind": "choices", "controls": ["sensor-mode"], "icons": { "0": "leaf", "*": "power" } }, { "kind": "switches", "controls": ["motion-sync", "angle-snapping", "ripple-control"] }] }, { "title": "\u7535\u6E90\u4E0E\u8FDE\u63A5", "items": [{ "kind": "sleep", "controls": ["sensor-sleep-time", "sensor-sleep-enabled"] }, { "kind": "switches", "controls": ["long-range"] }] }, { "title": "DPI \u6307\u793A\u706F", "items": [{ "kind": "choices", "controls": ["dpi-light-mode"], "icons": { "0": "power", "1": "sun", "2": "wind" } }, { "kind": "brightness", "controls": ["dpi-light-brightness"], "scale": 10, "suffix": "%" }, { "kind": "discrete", "controls": ["dpi-light-speed"], "suffix": " \u6321" }] }], "rules": { "sensor-mode": { "source": "polling-rate", "allowed": [125, 250, 500, 1e3], "scoped": false }, "sensor-sleep-time": { "source": "sensor-sleep-enabled", "allowed": [true], "scoped": false }, "dpi-light-brightness": { "source": "dpi-light-mode", "allowed": [1], "scoped": false }, "dpi-light-speed": { "source": "dpi-light-mode", "allowed": [2], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "stages": { "active": "dpi-stage", "value": "dpi", "slots": ["dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"], "count": "dpi-stage-count", "remove": "dpi-stage-remove" } }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 1, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [19, 21], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "sleep", "controls": ["sleep-time"], "scale": 0.5, "suffix": " \u5206\u949F", "minimum": 1, "offLabel": "\u6C38\u4E0D\u4F11\u7720" }, { "kind": "hidden", "controls": ["lighting-multicolor"] }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }, { "title": "\u9AD8\u7EA7", "items": [{ "kind": "switches", "controls": ["top-speed"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "lighting-multicolor": { "source": "lighting-mode", "allowed": [1, 2, 4, 5, 7, 8, 10, 11, 12, 13], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "readiness": "polling-rate" }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 1, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [19, 21], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "control", "controls": ["polling-rate-reading"] }, { "kind": "sleep", "controls": ["sleep-time"], "scale": 0.5, "suffix": " \u5206\u949F", "minimum": 1, "offLabel": "\u6C38\u4E0D\u4F11\u7720" }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }, { "title": "\u9AD8\u7EA7", "items": [{ "kind": "switches", "controls": ["top-speed"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 14, 16], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 5, 7, 8, 10, 11, 12, 14, 16], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery" }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 1, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [19, 21], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "sleep", "controls": ["sleep-time"], "scale": 0.5, "suffix": " \u5206\u949F", "minimum": 1, "offLabel": "\u6C38\u4E0D\u4F11\u7720" }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }, { "title": "\u9AD8\u7EA7", "items": [{ "kind": "switches", "controls": ["top-speed"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery" }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 11.11111111111111, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [19, 21], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "sleep", "controls": ["sleep-time"], "scale": 0.5, "suffix": " \u5206\u949F", "minimum": 1, "offLabel": "\u6C38\u4E0D\u4F11\u7720" }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }, { "title": "\u9AD8\u7EA7", "items": [{ "kind": "switches", "controls": ["top-speed"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery" }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 1, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [19, 21], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "sleep", "controls": ["sleep-time"], "scale": 0.5, "suffix": " \u5206\u949F", "minimum": 1, "offLabel": "\u6C38\u4E0D\u4F11\u7720" }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }, { "title": "\u9AD8\u7EA7", "items": [{ "kind": "switches", "controls": ["top-speed"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery" }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "stepper", "controls": ["dpi"] }, { "kind": "stages", "controls": ["dpi-stage"] }, { "kind": "hidden", "controls": ["dpi-stage-count", "dpi-stage-remove", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"] }, { "kind": "rate", "controls": ["polling-rate"] }] }, { "title": "\u4F20\u611F\u5668", "items": [{ "kind": "choices", "controls": ["lod"], "icons": { "*": "arrow" } }, { "kind": "switches", "controls": ["motion-sync", "angle-snapping", "ripple-control"] }] }, { "title": "\u7535\u6E90\u4E0E\u8FDE\u63A5", "items": [{ "kind": "sleep", "controls": ["sensor-sleep-time", "sensor-sleep-enabled"] }] }], "rules": { "sensor-sleep-time": { "source": "sensor-sleep-enabled", "allowed": [true], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "stages": { "active": "dpi-stage", "value": "dpi", "slots": ["dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"], "count": "dpi-stage-count", "remove": "dpi-stage-remove" } }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "stepper", "controls": ["dpi"] }, { "kind": "stages", "controls": ["dpi-stage"] }, { "kind": "hidden", "controls": ["dpi-stage-count", "dpi-stage-remove", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"] }, { "kind": "rate", "controls": ["polling-rate"] }] }, { "title": "\u4F20\u611F\u5668", "items": [{ "kind": "choices", "controls": ["lod"], "icons": { "*": "arrow" } }] }, { "title": "\u7535\u6E90\u4E0E\u8FDE\u63A5", "items": [{ "kind": "sleep", "controls": ["sensor-sleep-time", "sensor-sleep-enabled"] }] }], "rules": { "sensor-sleep-time": { "source": "sensor-sleep-enabled", "allowed": [true], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "stages": { "active": "dpi-stage", "value": "dpi", "slots": ["dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"], "count": "dpi-stage-count", "remove": "dpi-stage-remove" } }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "stepper", "controls": ["dpi"] }, { "kind": "stages", "controls": ["dpi-stage"] }, { "kind": "hidden", "controls": ["dpi-stage-count", "dpi-stage-remove", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"] }, { "kind": "range", "controls": ["debounce"] }] }, { "title": "\u7535\u6E90\u4E0E\u8FDE\u63A5", "items": [{ "kind": "sleep", "controls": ["sensor-sleep-time"] }] }], "rules": {}, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "stages": { "active": "dpi-stage", "value": "dpi", "slots": ["dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"], "count": "dpi-stage-count", "remove": "dpi-stage-remove" } }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "stepper", "controls": ["dpi"] }, { "kind": "stages", "controls": ["dpi-stage"] }, { "kind": "hidden", "controls": ["dpi-stage-count", "dpi-stage-remove", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"] }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "range", "controls": ["debounce"] }] }, { "title": "\u7535\u6E90\u4E0E\u8FDE\u63A5", "items": [{ "kind": "sleep", "controls": ["sensor-sleep-time"] }] }], "rules": {}, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "stages": { "active": "dpi-stage", "value": "dpi", "slots": ["dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"], "count": "dpi-stage-count", "remove": "dpi-stage-remove" } }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 1, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [19, 21], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "sleep", "controls": ["sleep-time"], "scale": 0.5, "suffix": " \u5206\u949F", "minimum": 1, "offLabel": "\u6C38\u4E0D\u4F11\u7720" }, { "kind": "hidden", "controls": ["lighting-multicolor"] }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }, { "title": "\u9AD8\u7EA7", "items": [{ "kind": "switches", "controls": ["top-speed"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 16], "scoped": true }, "lighting-multicolor": { "source": "lighting-mode", "allowed": [1, 2, 4, 5, 7, 8, 10, 11, 12, 13], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery" }, { "summary": ["connection"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 1, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "rate", "controls": ["polling-rate"] }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF" }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 1, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "sleep", "controls": ["sleep-time"], "scale": 0.5, "suffix": " \u5206\u949F", "minimum": 1, "offLabel": "\u6C38\u4E0D\u4F11\u7720" }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery" }, { "summary": ["connection"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 1, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "control", "controls": ["polling-rate-reading"] }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF" }, { "summary": ["connection"], "sections": [{ "title": null, "items": [{ "kind": "brightness", "controls": ["backlight-brightness"], "scale": 1, "suffix": "%" }, { "kind": "discrete", "controls": ["lighting-speed"], "suffix": " \u6321" }, { "kind": "choices", "controls": ["lighting-mode"], "omit": [], "icons": { "0": "power", "1": "sun", "2": "wind", "3": "swing-horizontal", "4": "light", "5": "droplet", "6": "fan", "7": "refresh", "8": "snowflake", "9": "light", "10": "grid", "11": "swing-vertical", "12": "room", "13": "volume", "14": "volume", "15": "fan", "16": "droplet", "17": "sun" } }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "sleep", "controls": ["sleep-time"], "scale": 0.5, "suffix": " \u5206\u949F", "minimum": 1, "offLabel": "\u6C38\u4E0D\u4F11\u7720" }] }, { "title": "\u952E\u76D8\u8BBE\u7F6E", "items": [{ "kind": "choices", "controls": ["os-mode"], "icons": { "1": "windows", "2": "macos" } }, { "kind": "switches", "controls": ["win-lock"] }] }], "rules": { "backlight-brightness": { "source": "lighting-mode", "allowed": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], "scoped": true }, "lighting-speed": { "source": "lighting-mode", "allowed": [2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], "scoped": true }, "win-lock": { "source": "os-mode", "allowed": [0], "scoped": false } }, "connection": "connection", "online": "\u5728\u7EBF" }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "stepper", "controls": ["dpi"] }, { "kind": "stages", "controls": ["dpi-stage"] }, { "kind": "hidden", "controls": ["dpi-stage-count", "dpi-stage-remove", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"] }, { "kind": "range", "controls": ["debounce"] }] }, { "title": "\u4F20\u611F\u5668", "items": [{ "kind": "choices", "controls": ["lod"], "icons": { "*": "arrow" } }, { "kind": "switches", "controls": ["motion-sync", "angle-snapping", "ripple-control"] }] }, { "title": "\u7535\u6E90\u4E0E\u8FDE\u63A5", "items": [{ "kind": "sleep", "controls": ["sensor-sleep-time"] }] }], "rules": {}, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "stages": { "active": "dpi-stage", "value": "dpi", "slots": ["dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"], "count": "dpi-stage-count", "remove": "dpi-stage-remove" } }, { "summary": ["connection", "battery"], "sections": [{ "title": null, "items": [{ "kind": "stepper", "controls": ["dpi"] }, { "kind": "stages", "controls": ["dpi-stage"] }, { "kind": "hidden", "controls": ["dpi-stage-count", "dpi-stage-remove", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"] }, { "kind": "rate", "controls": ["polling-rate"] }, { "kind": "range", "controls": ["debounce"] }] }, { "title": "\u4F20\u611F\u5668", "items": [{ "kind": "choices", "controls": ["lod"], "icons": { "*": "arrow" } }, { "kind": "switches", "controls": ["motion-sync", "angle-snapping", "ripple-control"] }] }, { "title": "\u7535\u6E90\u4E0E\u8FDE\u63A5", "items": [{ "kind": "sleep", "controls": ["sensor-sleep-time"] }] }], "rules": {}, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery", "stages": { "active": "dpi-stage", "value": "dpi", "slots": ["dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6"], "count": "dpi-stage-count", "remove": "dpi-stage-remove" } }, { "summary": ["connection", "battery"], "sections": [], "rules": {}, "connection": "connection", "online": "\u5728\u7EBF", "battery": "battery" }];
var RAW_MODELS = [{ "id": "a5-pro-usb", "name": "A5 PRO 4K", "deviceType": "mouse", "connection": "usb", "probe": "a5-receiver", "image": "assets/a5-pro-max.webp", "ifaces": [[13652, 62801, 65282, 2], [13652, 62802, 65282, 2], [13652, 62805, 65282, 2]], "c": 0, "v": 0 }, { "id": "a5-usb", "name": "A5", "deviceType": "mouse", "connection": "usb", "probe": "a5-receiver", "image": "assets/a5-pro-max.webp", "ifaces": [[13652, 62801, 65282, 2], [13652, 62802, 65282, 2], [13652, 62805, 65282, 2]], "c": 1, "v": 0 }, { "id": "a5-pro-max-usb", "name": "A5 PRO MAX 4K", "deviceType": "mouse", "connection": "usb", "probe": "a5-receiver", "image": "assets/a5-pro-max.webp", "ifaces": [[13652, 62801, 65282, 2], [13652, 62802, 65282, 2], [13652, 62805, 65282, 2]], "c": 0, "v": 0 }, { "id": "a5-ultra", "name": "A5 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": null, "ifaces": [[14391, 4108, 65281, 1]], "c": 2, "v": 1 }, { "id": "g3-ultra", "name": "G3 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": null, "ifaces": [[3034, 18274, 65281, 1, "MCHOSE G3 Ultra 8K"], [3034, 18274, 65281, 1, "MCHOSE G3 Ultra 4K"], [3034, 18274, 65281, 1, "G3 Mouse"], [3034, 18274, 65281, 1, "G3 Mouse 8K"], [3034, 18274, 65281, 1, "G3 Mouse 4K"], [14391, 4128, 65281, 1], [14391, 4108, 65281, 1]], "c": 2, "v": 1 }, { "id": "a5-v3", "name": "A5 V3", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": null, "ifaces": [[14391, 16418, 65281, 1], [14391, 4106, 65281, 1], [14391, 4107, 65281, 1]], "c": 2, "v": 1 }, { "id": "a5-pro-max-24g", "name": "A5 PRO MAX 4K", "deviceType": "mouse", "connection": null, "probe": "a5-receiver", "image": "assets/a5-pro-max.webp", "ifaces": [[13652, 62800, 65282, 2], [13652, 62803, 65282, 2], [13652, 62804, 65282, 2], [13652, 62806, 65282, 2]], "c": 3, "v": 2 }, { "id": "g87-24g", "name": "G87", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/g87.webp", "ifaces": [[16868, 8193, 65282, 2]], "c": 4, "v": 3 }, { "id": "a5-24g", "name": "A5", "deviceType": "mouse", "connection": null, "probe": "a5-receiver", "image": "assets/a5-pro-max.webp", "ifaces": [[13652, 62800, 65282, 2], [13652, 62803, 65282, 2], [13652, 62804, 65282, 2], [13652, 62806, 65282, 2]], "c": 5, "v": 2 }, { "id": "a5-pro-24g", "name": "A5 PRO 4K", "deviceType": "mouse", "connection": null, "probe": "a5-receiver", "image": "assets/a5-pro-max.webp", "ifaces": [[13652, 62800, 65282, 2], [13652, 62803, 65282, 2], [13652, 62804, 65282, 2], [13652, 62806, 65282, 2]], "c": 3, "v": 2 }, { "id": "g87-v2-24g", "name": "G87 V2", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/g87-v2-24g.webp", "ifaces": [[16868, 8193, 65282, 2]], "c": 6, "v": 4 }, { "id": "k99-24g", "name": "K99", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/k99-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [1452, 591, 65282, 2]], "c": 7, "v": 5 }, { "id": "k99-v2-24g", "name": "K99 V2", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/k99-v2-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [13652, 64009, 65282, 2], [1452, 591, 65282, 2]], "c": 7, "v": 5 }, { "id": "g98-24g", "name": "G98", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/g98-24g.webp", "ifaces": [[16868, 8193, 65282, 2]], "c": 7, "v": 5 }, { "id": "g98-pro-24g", "name": "G98 Pro", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/g98-pro-24g.webp", "ifaces": [[16868, 8193, 65282, 2]], "c": 6, "v": 4 }, { "id": "g98-v2-24g", "name": "G98 V2", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/g98-v2-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [16868, 8196, 65282, 2]], "c": 6, "v": 4 }, { "id": "ut98-24g", "name": "UT98", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/ut98-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [16868, 8196, 65282, 2]], "c": 6, "v": 4 }, { "id": "x75-24g", "name": "X75", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/x75-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [13652, 64009, 65282, 2]], "c": 7, "v": 5 }, { "id": "x75-v2-24g", "name": "X75 V2", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/x75-v2-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [13652, 64009, 65282, 2]], "c": 7, "v": 5 }, { "id": "g75-pro-24g", "name": "G75 Pro", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/g75-pro-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [13652, 64009, 65282, 2]], "c": 8, "v": 6 }, { "id": "g75-v2-24g", "name": "G75 V2", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/g75-v2-24g.webp", "ifaces": [[16868, 8193, 65282, 2]], "c": 9, "v": 7 }, { "id": "z75-24g", "name": "Z75", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/z75-24g.webp", "ifaces": [[16868, 8193, 65282, 2]], "c": 6, "v": 4 }, { "id": "z75s-24g", "name": "Z75S", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/z75s-24g.webp", "ifaces": [[16868, 8193, 65282, 2]], "c": 6, "v": 4 }, { "id": "kx75-24g", "name": "KX75", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/kx75-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [13652, 64009, 65282, 2]], "c": 7, "v": 5 }, { "id": "gx87-24g", "name": "GX87", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/gx87-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [13652, 64009, 65282, 2]], "c": 7, "v": 5 }, { "id": "gx87-v2-24g", "name": "GX87 V2", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/gx87-v2-24g.webp", "ifaces": [[16868, 8193, 65282, 2]], "c": 7, "v": 5 }, { "id": "k87-24g", "name": "K87", "deviceType": "keyboard", "connection": null, "probe": "legacy-keyboard-receiver", "image": "assets/k87-24g.webp", "ifaces": [[16868, 8193, 65282, 2], [1452, 591, 65282, 2]], "c": 7, "v": 5 }, { "id": "m7", "name": "M7", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/m7.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 32, 65281, 1], [21075, 32, 65281, 1]], "c": 2, "v": 1 }, { "id": "m7-pro", "name": "M7 Pro", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/m7-pro.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 48, 65281, 1], [21075, 48, 65281, 1]], "c": 2, "v": 1 }, { "id": "m7-ultra", "name": "M7 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/m7-ultra.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 49, 65281, 1], [21075, 49, 65281, 1]], "c": 10, "v": 1 }, { "id": "l7", "name": "L7", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/l7.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 192, 65281, 1], [21075, 192, 65281, 1]], "c": 2, "v": 1 }, { "id": "l7-pro", "name": "L7 Pro", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/l7-pro.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 176, 65281, 1], [21075, 176, 65281, 1]], "c": 2, "v": 1 }, { "id": "l7-pro-plus", "name": "L7 Pro+", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/l7-pro-plus.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16405, 65281, 1]], "c": 2, "v": 1 }, { "id": "l7-ultra", "name": "L7 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/l7-ultra.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 177, 65281, 1], [21075, 177, 65281, 1]], "c": 10, "v": 1 }, { "id": "l7-ultra-plus", "name": "L7 Ultra+", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/l7-ultra-plus.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16406, 65281, 1]], "c": 10, "v": 1 }, { "id": "a7", "name": "A7", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a7.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 112, 65281, 1], [21075, 112, 65281, 1]], "c": 2, "v": 1 }, { "id": "a7-pro", "name": "A7 Pro", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a7-pro.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16, 65281, 1], [21075, 16, 65281, 1]], "c": 2, "v": 1 }, { "id": "a7-ultra", "name": "A7 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a7-ultra.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 17, 65281, 1], [21075, 17, 65281, 1]], "c": 10, "v": 1 }, { "id": "a7-ultra-re", "name": "A7 Ultra(RE)", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a7-ultra-re.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16656, 65281, 1]], "c": 10, "v": 1 }, { "id": "a7-v2-pro", "name": "A7 V2 Pro", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a7-v2-pro.webp", "ifaces": [[14391, 4106, 65281, 1], [14391, 4107, 65281, 1], [14391, 4128, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16408, 65281, 1]], "c": 2, "v": 1 }, { "id": "a7-v2-pro-plus", "name": "A7 V2 Pro+", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a7-v2-pro-plus.webp", "ifaces": [[14391, 4106, 65281, 1], [14391, 4107, 65281, 1], [14391, 4128, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16419, 65281, 1]], "c": 2, "v": 1 }, { "id": "a7-v2-ultra", "name": "A7 V2 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a7-v2-ultra.webp", "ifaces": [[14391, 4106, 65281, 1], [14391, 4107, 65281, 1], [14391, 4128, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16409, 65281, 1]], "c": 10, "v": 1 }, { "id": "a7-v2-ultra-plus", "name": "A7 V2 Ultra+", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a7-v2-ultra-plus.webp", "ifaces": [[14391, 4106, 65281, 1], [14391, 4107, 65281, 1], [14391, 4128, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16417, 65281, 1]], "c": 10, "v": 1 }, { "id": "a7x-ultra", "name": "A7X Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a7x-ultra.webp", "ifaces": [[14391, 4106, 65281, 1], [14391, 4105, 65281, 1], [14391, 16401, 65281, 1]], "c": 10, "v": 1 }, { "id": "k7-ultra", "name": "K7 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/k7-ultra.webp", "ifaces": [[14391, 4097, 65281, 1], [14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16720, 65281, 1]], "c": 10, "v": 1 }, { "id": "a5-v2-ultra", "name": "A5 V2 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/a5-v2-ultra.webp", "ifaces": [[14391, 4108, 65281, 1], [16868, 4354, 65281, 1], [16868, 4353, 65281, 1]], "c": 2, "v": 1 }, { "id": "ax5-v2-old", "name": "AX5 V2 (old)", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/ax5-v2-old.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 161, 65281, 1], [21075, 161, 65281, 1]], "c": 10, "v": 1 }, { "id": "ax5-v2-new", "name": "AX5 V2 (new)", "deviceType": "mouse", "connection": null, "probe": "hub-feature-mouse", "image": "assets/ax5-v2-new.webp", "ifaces": [[14391, 4128, 65281, 1], [14391, 4129, 65281, 1], [21075, 4128, 65281, 1], [21075, 4129, 65281, 1], [14391, 16400, 65281, 1]], "c": 10, "v": 1 }, { "id": "a5-v3-pro", "name": "A5 V3 Pro", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a5-v3-pro.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16437, 65281, 1]], "c": 11, "v": 8 }, { "id": "a5-v3-ultra", "name": "A5 V3 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a5-v3-ultra.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16450, 65281, 1]], "c": 12, "v": 8 }, { "id": "a5-v3-ultra-plus", "name": "A5 V3 Ultra+", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a5-v3-ultra-plus.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16422, 65281, 1]], "c": 13, "v": 8 }, { "id": "a5-v3-ultra-plus-3955", "name": "A5 V3 Ultra+(3955)", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a5-v3-ultra-plus-3955.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16436, 65281, 1]], "c": 12, "v": 8 }, { "id": "a7-v3", "name": "A7 V3", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a7-v3.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16432, 65281, 1]], "c": 11, "v": 8 }, { "id": "a7-v3-pro", "name": "A7 V3 Pro", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a7-v3-pro.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16433, 65281, 1]], "c": 13, "v": 8 }, { "id": "a7-v3-pro-plus", "name": "A7 V3 Pro+", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a7-v3-pro-plus.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16434, 65281, 1]], "c": 13, "v": 8 }, { "id": "a7-v3-ultra", "name": "A7 V3 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a7-v3-ultra.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16445, 65281, 1]], "c": 12, "v": 8 }, { "id": "a7-v3-ultra-plus", "name": "A7 V3 Ultra+", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a7-v3-ultra-plus.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16435, 65281, 1]], "c": 12, "v": 8 }, { "id": "a7-v3-x", "name": "A7 V3-X", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/a7-v3-x.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16442, 65281, 1]], "c": 12, "v": 8 }, { "id": "a7-magnetic", "name": "A7 Magnetic", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": null, "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16447, 65281, 1]], "c": 12, "v": 8 }, { "id": "k7-v2-pro", "name": "K7 V2 Pro", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/k7-v2-pro.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16443, 65281, 1]], "c": 11, "v": 8 }, { "id": "k7-v2-pro-plus", "name": "K7 V2 Pro+", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/k7-v2-pro-plus.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16423, 65281, 1]], "c": 13, "v": 8 }, { "id": "k7-v2-ultra", "name": "K7 V2 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": null, "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16444, 65281, 1]], "c": 12, "v": 8 }, { "id": "k7-v2-ultra-plus", "name": "K7 V2 Ultra+", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/k7-v2-ultra-plus.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16424, 65281, 1]], "c": 12, "v": 8 }, { "id": "k5-v2", "name": "K5 V2", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": null, "ifaces": [[14391, 4124, 65281, 1], [14391, 16448, 65281, 1]], "c": 13, "v": 8 }, { "id": "k5-pro", "name": "K5 Pro", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/k5-pro.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16439, 65281, 1]], "c": 11, "v": 8 }, { "id": "k5-ultra", "name": "K5 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/k5-ultra.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16440, 65281, 1]], "c": 12, "v": 8 }, { "id": "r7-ultra", "name": "R7 Ultra", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/r7-ultra.webp", "ifaces": [[14391, 4116, 65281, 1], [14391, 4120, 65281, 1], [14391, 16438, 65281, 1]], "c": 12, "v": 8 }, { "id": "v7", "name": "V7", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/v7.webp", "ifaces": [[14391, 4118, 65281, 1], [14391, 16426, 65281, 1]], "c": 14, "v": 8 }, { "id": "v7-pro", "name": "V7 Pro", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/v7-pro.webp", "ifaces": [[14391, 4125, 65281, 1], [14391, 16446, 65281, 1]], "c": 15, "v": 8 }, { "id": "g3-v3", "name": "G3 V3", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/g3-v3.webp", "ifaces": [[14391, 4125, 65281, 1], [14391, 16425, 65281, 1]], "c": 16, "v": 9 }, { "id": "g3-s", "name": "G3 S", "deviceType": "mouse", "connection": null, "probe": "hub-input-mouse", "image": "assets/g3-s.webp", "ifaces": [[14391, 4125, 65281, 1], [14391, 16449, 65281, 1]], "c": 16, "v": 9 }, { "id": "g3-v2-usb", "name": "G3 V2", "deviceType": "mouse", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 16780, 65281, 16]], "c": 17, "v": 10 }, { "id": "g3-v2-24g", "name": "G3 V2", "deviceType": "mouse", "connection": "receiver", "probe": null, "image": null, "ifaces": [[14391, 16965, 65281, 16, "MCHOSE G3 V2"], [14391, 16965, 65281, 16, "MCHOSE G3 V2 2.4G"], [14391, 16965, 65281, 16, "G3 V2"]], "c": 18, "v": 11 }, { "id": "g87-usb", "name": "G87", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/g87.webp", "ifaces": [[16868, 8705, 65280, 1, "MCHOSE G87"]], "c": 19, "v": 12 }, { "id": "g87-v2-usb", "name": "G87 V2", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-09", "image": "assets/g87-v2-24g.webp", "ifaces": [[16868, 8705, 65280, 1, "MCHOSE G87 V2 (1K)"]], "c": 20, "v": 4 }, { "id": "k99-usb", "name": "K99", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/k99-24g.webp", "ifaces": [[1452, 591, 65280, 1, "MCHOSE K99 Gaming Keyboard"], [1452, 591, 65280, 1, "BY Tech MCHOSE K99 Gaming Keyboard"]], "c": 21, "v": 5 }, { "id": "k99-v2-usb", "name": "K99 V2", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/k99-v2-24g.webp", "ifaces": [[9610, 268, 65280, 1, "K99 V2"], [9610, 268, 65280, 1, "MCHOSE K99 V2"], [13652, 64009, 65284, 1, "K99 V2"], [13652, 64009, 65284, 1, "MCHOSE K99 V2"], [1452, 591, 65280, 1, "MCHOSE K99 Gaming Keyboard"], [1452, 591, 65280, 1, "BY Tech MCHOSE K99 Gaming Keyboard"]], "c": 21, "v": 5 }, { "id": "g98-usb", "name": "G98", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/g98-24g.webp", "ifaces": [[9610, 268, 65280, 1, "MCHOSE G98"], [13652, 64009, 65284, 1, "MCHOSE G98"]], "c": 21, "v": 5 }, { "id": "g98-pro-usb", "name": "G98 Pro", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-09", "image": "assets/g98-pro-24g.webp", "ifaces": [[9610, 441, 65280, 1, "MCHOSE G98 Pro"], [9610, 441, 65280, 1, "MCHOSE G98_Pro"], [9610, 443, 65280, 1, "MCHOSE G98 Pro"], [9610, 443, 65280, 1, "MCHOSE G98_Pro"]], "c": 20, "v": 4 }, { "id": "g98-v2-usb", "name": "G98 V2", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-09", "image": "assets/g98-v2-24g.webp", "ifaces": [[16868, 8707, 65280, 1, "MCHOSE G98 V2"], [16868, 8196, 65280, 1, "MCHOSE G98 V2"]], "c": 20, "v": 4 }, { "id": "ut98-usb", "name": "UT98", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-09", "image": "assets/ut98-24g.webp", "ifaces": [[16868, 8707, 65280, 1, "MCHOSE UT98"], [16868, 8196, 65280, 1, "MCHOSE UT98"]], "c": 20, "v": 4 }, { "id": "x75-usb", "name": "X75", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/x75-24g.webp", "ifaces": [[9610, 268, 65280, 1, "Gaming Keyboard-X75"], [13652, 64009, 65284, 1, "Gaming Keyboard-X75"]], "c": 21, "v": 5 }, { "id": "x75-v2-usb", "name": "X75 V2", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/x75-v2-24g.webp", "ifaces": [[9610, 268, 65280, 1, "MCHOSE X75 V2"], [9610, 268, 65280, 1, "MCHOSE X75_V2"], [13652, 64009, 65284, 1, "MCHOSE X75 V2"], [13652, 64009, 65284, 1, "MCHOSE X75_V2"]], "c": 21, "v": 5 }, { "id": "g75-pro-usb", "name": "G75 Pro", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/g75-pro-24g.webp", "ifaces": [[9610, 268, 65280, 1, "Gaming Keyboard-G75_Pro"], [13652, 64009, 65284, 1, "Gaming Keyboard-G75_Pro"]], "c": 22, "v": 5 }, { "id": "g75-v2-usb", "name": "G75 V2", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/g75-v2-24g.webp", "ifaces": [[14391, 12310, 65280, 1, "MCHOSE G75 V2"], [14391, 12310, 65280, 1, "MCHOSE G75 V2 (1K)"], [14391, 12310, 65280, 1, "Gaming Keyboard-G75_V2"]], "c": 23, "v": 7 }, { "id": "z75-usb", "name": "Z75", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-09", "image": "assets/z75-24g.webp", "ifaces": [[9610, 441, 65280, 1, "Z75"], [9610, 443, 65280, 1, "Z75"]], "c": 20, "v": 4 }, { "id": "z75s-usb", "name": "Z75S", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-09", "image": "assets/z75s-24g.webp", "ifaces": [[9610, 441, 65280, 1, "MCHOSE Z75 S"], [9610, 441, 65280, 1, "MCHOSE Z75S"], [9610, 443, 65280, 1, "MCHOSE Z75 S"], [9610, 443, 65280, 1, "MCHOSE Z75S"]], "c": 20, "v": 4 }, { "id": "kx75-usb", "name": "KX75", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/kx75-24g.webp", "ifaces": [[9610, 268, 65280, 1, "MCHOSE KX75 Keyboard"]], "c": 21, "v": 5 }, { "id": "gx87-usb", "name": "GX87", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/gx87-24g.webp", "ifaces": [[9610, 268, 65280, 1, "GX87"], [13652, 64009, 65284, 1, "GX87"]], "c": 21, "v": 5 }, { "id": "gx87-v2-usb", "name": "GX87 V2", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/gx87-v2-24g.webp", "ifaces": [[9610, 268, 65280, 1, "GX87 V2"], [13652, 64009, 65284, 1, "GX87 V2"]], "c": 21, "v": 5 }, { "id": "k87-usb", "name": "K87", "deviceType": "keyboard", "connection": "usb", "probe": "legacy-keyboard-usb-06", "image": "assets/k87-24g.webp", "ifaces": [[1452, 591, 65280, 1, "MCHOSE K87 Gaming Keyboard"], [13652, 64009, 65284, 1, "MCHOSE K87 Gaming Keyboard"]], "c": 21, "v": 5 }, { "id": "g75-v2-8k-usb", "name": "G75 V2(8K)", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 8225, 1, 0]], "c": 24, "v": 13 }, { "id": "g75-v2-8k-24g", "name": "G75 V2(8K)", "deviceType": "keyboard", "connection": "receiver", "probe": null, "image": null, "ifaces": [[14391, 12339, 65329, 116, "MCHOSE G75 V2 2.4G"]], "c": 25, "v": 14 }, { "id": "g87-v2-8k-usb", "name": "G87 V2(8K)", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 8213, 1, 0]], "c": 24, "v": 13 }, { "id": "g87-v2-8k-24g", "name": "G87 V2(8K)", "deviceType": "keyboard", "connection": "receiver", "probe": null, "image": null, "ifaces": [[14391, 12339, 1, 0, "MCHOSE G87 V2 2.4G"]], "c": 25, "v": 14 }, { "id": "k99-v3-usb", "name": "K99 V3", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 8224, 1, 0]], "c": 24, "v": 13 }, { "id": "k99-v3-24g", "name": "K99 V3", "deviceType": "keyboard", "connection": "receiver", "probe": null, "image": null, "ifaces": [[14391, 12339, 1, 0, "MCHOSE K99 V3 2.4G"]], "c": 25, "v": 14 }, { "id": "k87s-usb", "name": "K87S", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 8206, 1, 0]], "c": 24, "v": 13 }, { "id": "k87s-24g", "name": "K87S", "deviceType": "keyboard", "connection": "receiver", "probe": null, "image": null, "ifaces": [[14391, 12339, 1, 0, "MCHOSE K87S 2.4G"]], "c": 25, "v": 14 }, { "id": "ace-60-usb", "name": "Ace 60", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8449, 1, 0], [6645, 64560, 1, 0]], "c": 26, "v": 15 }, { "id": "ace-60-pro-usb", "name": "Ace 60 Pro", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8451, 1, 0], [6645, 64561, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-60-pro-iso-fr-usb", "name": "Ace 60 Pro ISO FR", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12352, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-60-pro-nordic-usb", "name": "Ace 60 Pro Nordic", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12290, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-60x-usb", "name": "Ace 60X", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8466, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-60x-esports-usb", "name": "Ace 60X \u7535\u7ADE\u7248", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8486, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-68-air-2-usb", "name": "Ace 68 Air 2", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12298, 1, 0]], "c": 27, "v": 13 }, { "id": "ace-68-air-esports-usb", "name": "Ace 68 Air \u7535\u7ADE\u7248", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8480, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-68-air-competitive-usb", "name": "Ace 68 Air \u8D85\u7ADE\u7248", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8498, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-68-gt-usb", "name": "Ace 68 GT", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12295, 1, 0]], "c": 27, "v": 13 }, { "id": "ace-68-usb", "name": "Ace 68", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8468, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-68-competitive-usb", "name": "Ace 68(\u8D85\u7ADE\u7248)", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12291, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-68-pro-usb", "name": "Ace 68 Pro", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8470, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-68-turbo-16k-usb", "name": "Ace 68 Turbo(16K)", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12326, 1, 0]], "c": 27, "v": 13 }, { "id": "ace-68-turbo-8k-usb", "name": "Ace 68 Turbo(8K)", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12328, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-68-v2-competitive-usb", "name": "Ace 68 V2(\u8D85\u7ADE\u7248)", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12324, 1, 0]], "c": 24, "v": 13 }, { "id": "ace-75-16k-usb", "name": "Ace 75(16K)", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12317, 1, 0]], "c": 27, "v": 13 }, { "id": "ace-75-usb", "name": "Ace 75", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12348, 1, 0]], "c": 24, "v": 13 }, { "id": "god-60-usb", "name": "God 60", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12320, 1, 0]], "c": 24, "v": 13 }, { "id": "gt-75-usb", "name": "GT 75", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12333, 1, 0]], "c": 24, "v": 13 }, { "id": "jet-75-usb", "name": "Jet 75", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8472, 1, 0]], "c": 24, "v": 13 }, { "id": "jet-75-esports-usb", "name": "Jet 75 \u7535\u7ADE\u7248", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8474, 1, 0]], "c": 24, "v": 13 }, { "id": "jet-75-competitive-usb", "name": "Jet 75(\u8D85\u7ADE\u7248)", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12296, 1, 0]], "c": 24, "v": 13 }, { "id": "mix-87-usb", "name": "Mix 87", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8482, 1, 0], [16868, 8482, 65280, 1]], "c": 24, "v": 13 }, { "id": "mix-87-competitive-usb", "name": "Mix 87(\u8D85\u7ADE\u7248)", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 12301, 1, 0], [14391, 12301, 65280, 1]], "c": 24, "v": 13 }, { "id": "zero-75x-usb", "name": "ZERO 75X", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[16868, 8476, 1, 0]], "c": 24, "v": 13 }, { "id": "k87-v3-usb", "name": "K87 V3", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 8227, 65408, 1]], "c": 28, "v": 16 }, { "id": "k87-v3-24g", "name": "K87 V3", "deviceType": "keyboard", "connection": "receiver", "probe": "qhw-keyboard-receiver", "image": null, "ifaces": [[14391, 4117, 65408, 1, "MCHOSE K87 V3 2.4G"]], "c": 29, "v": 14 }, { "id": "g98-v3-usb", "name": "G98 V3", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 8229, 65408, 1]], "c": 28, "v": 16 }, { "id": "g98-v3-24g", "name": "G98 V3", "deviceType": "keyboard", "connection": "receiver", "probe": "qhw-keyboard-receiver", "image": null, "ifaces": [[14391, 4117, 65408, 1, "MCHOSE G98 V3 2.4G"]], "c": 29, "v": 14 }, { "id": "g87-v3-usb", "name": "G87 V3", "deviceType": "keyboard", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 8233, 65408, 1]], "c": 28, "v": 16 }, { "id": "g87-v3-24g", "name": "G87 V3", "deviceType": "keyboard", "connection": "receiver", "probe": "qhw-keyboard-receiver", "image": null, "ifaces": [[14391, 4117, 65408, 1, "MCHOSE G87 V3 2.4G"]], "c": 29, "v": 14 }, { "id": "g3-a-usb", "name": "G3 A", "deviceType": "mouse", "connection": "usb", "probe": null, "image": null, "ifaces": [[43172, 8789, 65281, 16, "MCHOSE G3 A"]], "c": 30, "v": 17 }, { "id": "g3-a-24g", "name": "G3 A", "deviceType": "mouse", "connection": "receiver", "probe": null, "image": null, "ifaces": [[43173, 8789, 65281, 16, "MCHOSE G3 A"], [43173, 8789, 65281, 16, "MCHOSE G3 A 2.4G"]], "c": 31, "v": 18 }, { "id": "g7-usb", "name": "G7", "deviceType": "mouse", "connection": "usb", "probe": null, "image": null, "ifaces": [[43172, 8789, 65281, 16, "MCHOSE G7"], [43172, 8789, 65281, 16, "G7"]], "c": 30, "v": 17 }, { "id": "g7-24g", "name": "G7", "deviceType": "mouse", "connection": "receiver", "probe": null, "image": null, "ifaces": [[43173, 8789, 65281, 16, "MCHOSE G7"], [43173, 8789, 65281, 16, "G7"], [43173, 8789, 65281, 16, "MCHOSE G7 2.4G"]], "c": 31, "v": 18 }, { "id": "g7-pro-usb", "name": "G7 Pro", "deviceType": "mouse", "connection": "usb", "probe": null, "image": null, "ifaces": [[43172, 8789, 65281, 16, "MCHOSE G7 Pro"]], "c": 32, "v": 17 }, { "id": "g7-pro-24g", "name": "G7 Pro", "deviceType": "mouse", "connection": "receiver", "probe": null, "image": null, "ifaces": [[43173, 8789, 65281, 16, "MCHOSE G7 Pro"], [43173, 8789, 65281, 16, "MCHOSE G7 Pro 2.4G"]], "c": 33, "v": 18 }, { "id": "g3-v2-pro-usb", "name": "G3 V2 Pro", "deviceType": "mouse", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 16450, 65281, 16, "MCHOSE G3 V2 Pro"]], "c": 32, "v": 17 }, { "id": "g3-v2-pro-24g", "name": "G3 V2 Pro", "deviceType": "mouse", "connection": "receiver", "probe": null, "image": null, "ifaces": [[14391, 16965, 65281, 16, "MCHOSE G3 V2 Pro"], [14391, 16965, 65281, 16, "MCHOSE G3 V2 Pro 2.4G"]], "c": 33, "v": 18 }, { "id": "a7e-usb", "name": "A7e", "deviceType": "mouse", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 16402, 65281, 16, "MCHOSE A7e"]], "c": 30, "v": 17 }, { "id": "a7e-24g", "name": "A7e", "deviceType": "mouse", "connection": "receiver", "probe": null, "image": null, "ifaces": [[14391, 4104, 65281, 16, "MCHOSE A7e"], [14391, 4104, 65281, 16, "MCHOSE A7e 2.4G"]], "c": 31, "v": 18 }, { "id": "a7e-pro-usb", "name": "A7e Pro", "deviceType": "mouse", "connection": "usb", "probe": null, "image": null, "ifaces": [[14391, 16403, 65281, 16, "MCHOSE A7e Pro"]], "c": 30, "v": 17 }, { "id": "a7e-pro-24g", "name": "A7e Pro", "deviceType": "mouse", "connection": "receiver", "probe": null, "image": null, "ifaces": [[14391, 4104, 65281, 16, "MCHOSE A7e Pro"], [14391, 4104, 65281, 16, "MCHOSE A7e Pro 2.4G"]], "c": 31, "v": 18 }, { "id": "g7-max-usb", "name": "G7 MAX", "deviceType": "mouse", "connection": "usb", "probe": "g7-max-usb-identify", "image": null, "ifaces": [[16868, 4612, 65280, 1]], "c": 34, "v": 19 }, { "id": "g7-max-24g", "name": "G7 MAX", "deviceType": "mouse", "connection": "receiver", "probe": "g7-max-24g-identify", "image": null, "ifaces": [[16868, 4097, 65280, 1], [16868, 4099, 65280, 1]], "c": 34, "v": 19 }];
var MODELS = RAW_MODELS.map((m) => ({
  id: m.id,
  name: m.name,
  deviceType: m.deviceType,
  connection: m.connection || (m.id.endsWith("-24g") ? "24g" : m.id.endsWith("-usb") ? "usb" : null),
  probe: m.probe || null,
  image: m.image || "assets/icon.png",
  interfaces: m.ifaces.map((f) => ({
    vendorId: f[0],
    productId: f[1],
    usagePage: f[2],
    usage: f[3],
    productName: f.length > 4 ? f[4] : null
  })),
  controls: CONTROL_SETS[m.c],
  view: VIEW_SETS[m.v]
}));
var MODELS_BY_ID = new Map(MODELS.map((m) => [m.id, m]));
function matchModelsForHid(hid) {
  const hits = [];
  for (const model of MODELS) {
    for (const iface of model.interfaces) {
      if (iface.vendorId === hid.vendorId && iface.productId === hid.productId && iface.usagePage === hid.usagePage && iface.usage === hid.usage) {
        if (iface.productName) {
          if ((hid.productName || "") !== iface.productName) continue;
        }
        hits.push(model);
        break;
      }
    }
  }
  return hits;
}

// src/hid.mjs
var Direction = Object.freeze({
  GetFeature: "getFeature",
  SetFeature: "setFeature",
  Input: "input",
  Output: "output"
});
function toU8(input) {
  if (input instanceof Uint8Array) return input;
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return Uint8Array.from(input || []);
}
function bytesEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
function readU16LE(bytes, offset) {
  return (bytes[offset] | bytes[offset + 1] << 8) >>> 0;
}
function writeU16LE(bytes, offset, value) {
  bytes[offset] = value & 255;
  bytes[offset + 1] = value >>> 8 & 255;
}
function createLiveHidChannel(handle, opts = {}) {
  const inputTimeoutMs = Number(opts.inputTimeoutMs || 800);
  return {
    async sendOutput(data) {
      const bytes = toU8(data);
      await handle.write(bytes);
    },
    async receiveInput(reportId, length, timeoutMs) {
      const raw = toU8(await handle.read(timeoutMs ?? inputTimeoutMs));
      if (!raw.length) return null;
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
    }
  };
}
function bytesKey(prefix, bytes) {
  let out = prefix;
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
  }
  return out;
}
function createCachedReadChannel(inner) {
  const cache = /* @__PURE__ */ new Map();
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
      const key = bytesKey("out:", bytes);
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
      const key = bytesKey("feat:", bytes);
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
    }
  };
}
var Outcome = {
  value(val, options = null, scope = null) {
    const out = { ok: true, kind: "value", value: val };
    if (options != null) out.options = options;
    if (scope != null) out.scope = scope;
    return out;
  },
  submitted(scope = null) {
    const out = { ok: true, kind: "submitted" };
    if (scope != null) out.scope = scope;
    return out;
  },
  unavailable() {
    return { ok: false, kind: "unavailable" };
  }
};

// src/protocols/a5.mjs
var REPORT = 8;
var LENGTH = 17;
var RATES = [
  [125, 8],
  [250, 4],
  [500, 2],
  [1e3, 1],
  [2e3, 16],
  [4e3, 32]
];
var MAX_DPI_STAGES = 6;
var DPI_STAGE_COUNT = 2;
var DPI_STAGE = 4;
var DPI_LIGHT_MODE = 76;
var DPI_LIGHT_BRIGHTNESS = 78;
var DPI_LIGHT_SPEED = 80;
var DPI_LIGHT_ENABLED = 82;
var SENSOR_SLEEP_ENABLED = 181;
var SENSOR_SLEEP_TIME = 183;
var SENSOR_MODE = 185;
var READ_BATTERY = 4;
var SET_LONG_RANGE = 22;
var GET_LONG_RANGE = 23;
var SLEEP_TICKS = [3, 6, 30, 60, 90, 120, 150, 180, 210, 240];
var DPI_BRIGHTNESS_VALUES = [16, 30, 60, 90, 128, 150, 180, 210, 230, 255];
var WIRELESS_MODELS = ["a5-24g", "a5-pro-24g", "a5-pro-max-24g"];
var WIRED_MODELS = ["a5-usb", "a5-pro-usb", "a5-pro-max-usb"];
function checksum(bytes, len = bytes.length) {
  let sum = 85;
  for (let i = 0; i < len; i++) {
    sum = sum - bytes[i] & 255;
  }
  return sum;
}
function makeFrame(command, address, count, payload = []) {
  const frame = new Uint8Array(LENGTH);
  frame[0] = REPORT;
  frame[1] = command;
  frame[2] = 0;
  frame[3] = address >>> 8 & 255;
  frame[4] = address & 255;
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
    if (checksum(reply, LENGTH) !== 0) continue;
    if (reply[1] === 10) continue;
    if (reply[1] !== command) continue;
    if (exactEcho && !bytesEqual(reply, exactEcho)) continue;
    return reply;
  }
  return null;
}
async function readMem(ch, address, count) {
  const reply = await exchange(ch, makeFrame(8, address, count));
  if (!reply) return null;
  if (reply[5] !== count || reply[3] !== (address >>> 8 & 255) || reply[4] !== (address & 255)) {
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
  return typeof req.value === "number" && Number.isInteger(req.value) ? req.value : null;
}
function intIn(req, min, max) {
  const v = intVal(req);
  return v !== null && v >= min && v <= max ? v : null;
}
async function byteControl(ch, req, address, min, max) {
  const cur = await readByte(ch, address);
  if (cur === null || cur < min || cur > max) return Outcome.unavailable();
  if (req.operation === "read") return Outcome.value(cur);
  const target = intIn(req, min, max);
  if (target === null) return Outcome.unavailable();
  return await writeByte(ch, address, target) ? Outcome.submitted() : Outcome.unavailable();
}
async function switchControl(ch, req, address) {
  const raw = await readByte(ch, address);
  if (raw === null) return Outcome.unavailable();
  if (req.operation === "read") return Outcome.value(raw !== 0);
  if (typeof req.value !== "boolean") return Outcome.unavailable();
  return await writeByte(ch, address, req.value ? 1 : 0) ? Outcome.submitted() : Outcome.unavailable();
}
function decodeDpi(bytes) {
  if (!bytes || bytes.length < 4) return null;
  const stepFlags = bytes[2] & 51;
  if (stepFlags !== 0 && stepFlags !== 17 || bytes[0] !== bytes[1] || bytes[2] >>> 6 !== (bytes[2] >>> 2 & 3) || checksum(bytes, 4) !== 0) {
    return null;
  }
  const code = bytes[0] | bytes[2] >>> 6 << 8;
  return (code + 1) * ((bytes[2] & 17) === 0 ? 50 : 100);
}
function encodeDpi(dpi) {
  let step = 0;
  if (dpi >= 50 && dpi <= 26e3 && dpi % 50 === 0) step = 50;
  else if (dpi >= 26100 && dpi <= 32e3 && dpi % 100 === 0) step = 100;
  else return null;
  const code = dpi / step - 1;
  const lo = code & 255;
  const hi = code >>> 8 & 255;
  const ext = hi << 6 | hi << 2 | (step === 100 ? 17 : 0);
  return [lo, lo, ext, checksum([lo, lo, ext], 3)];
}
function dpiAddress(index) {
  return 12 + index * 4;
}
function dpiColorAddress(index) {
  return 44 + index * 4;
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
  if (req.operation === "read") return Outcome.value(cur);
  const target = intVal(req);
  const encoded = target !== null ? encodeDpi(target) : null;
  if (!encoded) return Outcome.unavailable();
  return await writeMem(ch, addr, encoded) ? Outcome.submitted() : Outcome.unavailable();
}
async function identify(ch) {
  const rep = await exchange(ch, makeFrame(1, 0, 8, [10, 11, 12, 13]));
  if (!rep) return null;
  const models = rep[12] === 2 || rep[12] === 3 ? WIRED_MODELS : WIRELESS_MODELS;
  let model = "unknown";
  if (rep[10] === 21 && rep[11] >= 1 && rep[11] <= models.length) {
    model = models[rep[11] - 1];
  }
  return { model, receiverType: rep[12] };
}
function supports(model) {
  return WIRELESS_MODELS.includes(model) || WIRED_MODELS.includes(model);
}
async function probe(ch) {
  const id = await identify(ch);
  return id ? Outcome.value(id.model) : Outcome.unavailable();
}
async function requireLampMode(ch, mode) {
  const enabled = await readByte(ch, DPI_LIGHT_ENABLED);
  if (enabled === null || enabled === 0) return false;
  const cur = await readByte(ch, DPI_LIGHT_MODE);
  return cur === mode;
}
async function run(ch, req) {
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
  if (id.model === "a5-24g" || id.model === "a5-usb") {
    rateCount = Math.min(rateCount, 4);
  }
  if (req.controlId === "connection" && req.operation === "read") {
    return Outcome.value(online ? "\u5728\u7EBF" : "\u79BB\u7EBF");
  }
  if (!online) return Outcome.unavailable();
  const c = req.controlId;
  if (c === "polling-rate") {
    const rates = RATES.slice(0, rateCount);
    if (req.operation === "read") {
      const rep = await readMem(ch, 0, 1);
      if (!rep) return Outcome.unavailable();
      const found2 = rates.find(([, code]) => code === rep[0]);
      if (!found2) return Outcome.unavailable();
      return Outcome.value(found2[0], rates.map(([hz]) => hz));
    }
    const target = intVal(req);
    const found = rates.find(([hz]) => hz === target);
    if (!found) return Outcome.unavailable();
    return await writeMem(ch, 0, [found[1], checksum([found[1]], 1)]) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c === "dpi") {
    const rep = await readMem(ch, DPI_STAGE, 1);
    if (!rep || rep[0] >= MAX_DPI_STAGES) return Outcome.unavailable();
    return dpiControl(ch, req, rep[0]);
  }
  if (c === "dpi-stage-count") {
    const count = await readStageCount(ch);
    if (count === null) return Outcome.unavailable();
    if (req.operation === "read") return Outcome.value(count);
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
      if (!await writeMem(ch, dpiAddress(count), recCopy)) return Outcome.unavailable();
      if (!await writeMem(ch, dpiColorAddress(count), color)) return Outcome.unavailable();
    } else if (cur >= target) {
      const fb = target - 1;
      if (decodeDpi(await readMem(ch, dpiAddress(fb), 4)) === null) return Outcome.unavailable();
      if (!await readDpiColor(ch, fb)) return Outcome.unavailable();
      if (!await writeByte(ch, DPI_STAGE, fb)) return Outcome.unavailable();
    }
    return await writeByte(ch, DPI_STAGE_COUNT, target) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c === "dpi-stage-remove" && req.operation === "write") {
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
      if (!await readDpiColor(ch, fb)) return Outcome.unavailable();
      if (!await writeByte(ch, DPI_STAGE, fb)) return Outcome.unavailable();
    }
    for (const [idx, recCopy, color] of shift) {
      if (!await writeMem(ch, dpiAddress(idx), recCopy)) return Outcome.unavailable();
      if (!await writeMem(ch, dpiColorAddress(idx), color)) return Outcome.unavailable();
    }
    return await writeByte(ch, DPI_STAGE_COUNT, remaining) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c === "battery" && req.operation === "read") {
    const rep = await exchange(ch, makeFrame(READ_BATTERY, 0, 0));
    if (!rep || rep[2] !== 0 || rep[3] !== 0 || rep[4] !== 0 || rep[5] !== 2 && rep[5] !== 4) {
      return Outcome.unavailable();
    }
    return rep[6] <= 100 ? Outcome.value(rep[6]) : Outcome.unavailable();
  }
  if (c === "long-range") {
    const rep = await commandReply(ch, GET_LONG_RANGE, [], 10);
    if (!rep || rep[0] > 1) return Outcome.unavailable();
    if (req.operation === "read") return Outcome.value(rep[0] === 1);
    if (typeof req.value !== "boolean") return Outcome.unavailable();
    const out = new Uint8Array(10);
    out[0] = req.value ? 1 : 0;
    const ack = await exchange(ch, makeFrame(SET_LONG_RANGE, 0, 10, out));
    if (!ack || ack[2] !== 0 || ack[3] !== 0 || ack[4] !== 0 || ack[5] < 1 || ack[5] > 10 || ack[6] !== out[0]) {
      return Outcome.unavailable();
    }
    return Outcome.submitted();
  }
  if (c === "dpi-stage") {
    const count = await readStageCount(ch);
    const cur = await readByte(ch, DPI_STAGE);
    if (count === null || cur === null || cur >= count) return Outcome.unavailable();
    if (req.operation === "read") {
      const opts = [];
      for (let i = 1; i <= count; i++) opts.push(i);
      return Outcome.value(cur + 1, opts);
    }
    const targetOne = intIn(req, 1, count);
    if (targetOne === null) return Outcome.unavailable();
    const target = targetOne - 1;
    if (decodeDpi(await readMem(ch, dpiAddress(target), 4)) === null) return Outcome.unavailable();
    return await writeByte(ch, DPI_STAGE, target) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c.startsWith("dpi-stage-")) {
    const idx = ["1", "2", "3", "4", "5", "6"].indexOf(c.slice("dpi-stage-".length));
    if (idx < 0) return Outcome.unavailable();
    const count = await readStageCount(ch);
    if (count === null || idx >= count) return Outcome.unavailable();
    return dpiControl(ch, req, idx);
  }
  if (c === "debounce") return byteControl(ch, req, 169, 0, 20);
  if (c === "lod") return byteControl(ch, req, 10, 1, 2);
  if (c === "motion-sync") return switchControl(ch, req, 171);
  if (c === "angle-snapping") return switchControl(ch, req, 175);
  if (c === "ripple-control") return switchControl(ch, req, 177);
  if (c === "sensor-sleep-enabled") return switchControl(ch, req, SENSOR_SLEEP_ENABLED);
  if (c === "sensor-sleep-time") {
    const cur = await readByte(ch, SENSOR_SLEEP_TIME);
    if (cur === null || !SLEEP_TICKS.includes(cur)) return Outcome.unavailable();
    if (req.operation === "read") return Outcome.value(cur * 10);
    const targetSec = intVal(req);
    const tick = SLEEP_TICKS.find((t) => t * 10 === targetSec);
    if (tick === void 0) return Outcome.unavailable();
    const sleepEn = await readByte(ch, SENSOR_SLEEP_ENABLED);
    if (sleepEn === null || sleepEn === 0) return Outcome.unavailable();
    return await writeByte(ch, SENSOR_SLEEP_TIME, tick) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c === "sensor-mode") {
    if (req.operation === "write") {
      const rateCode2 = await readByte(ch, 0);
      if (rateCode2 !== 1 && rateCode2 !== 2 && rateCode2 !== 4 && rateCode2 !== 8) {
        return Outcome.unavailable();
      }
    }
    return byteControl(ch, req, SENSOR_MODE, 0, 1);
  }
  if (c === "dpi-light-mode") {
    const enabledRaw = await readByte(ch, DPI_LIGHT_ENABLED);
    if (enabledRaw === null) return Outcome.unavailable();
    const enabled = enabledRaw !== 0;
    if (req.operation === "read" && !enabled) return Outcome.value(0);
    if (req.operation === "write" && intVal(req) === 0) {
      return await writeByte(ch, DPI_LIGHT_ENABLED, 0) ? Outcome.submitted() : Outcome.unavailable();
    }
    const cur = await readByte(ch, DPI_LIGHT_MODE);
    if (cur === null) return Outcome.unavailable();
    if (req.operation === "read") {
      return cur === 1 || cur === 2 ? Outcome.value(cur) : Outcome.unavailable();
    }
    const target = intIn(req, 1, 2);
    if (target === null) return Outcome.unavailable();
    if (enabled || cur !== target) {
      if (!await writeByte(ch, DPI_LIGHT_MODE, target)) return Outcome.unavailable();
    }
    if (!enabled) {
      if (!await writeByte(ch, DPI_LIGHT_ENABLED, 1)) return Outcome.unavailable();
    }
    return Outcome.submitted();
  }
  if (c === "dpi-light-brightness") {
    const raw = await readByte(ch, DPI_LIGHT_BRIGHTNESS);
    if (raw === null) return Outcome.unavailable();
    const norm = raw === 120 ? 128 : raw;
    const pos = DPI_BRIGHTNESS_VALUES.indexOf(norm);
    if (pos < 0) return Outcome.unavailable();
    if (req.operation === "read") return Outcome.value(pos + 1);
    const target = intIn(req, 1, 10);
    if (target === null) return Outcome.unavailable();
    if (!await requireLampMode(ch, 1)) return Outcome.unavailable();
    return await writeByte(ch, DPI_LIGHT_BRIGHTNESS, DPI_BRIGHTNESS_VALUES[target - 1]) ? Outcome.submitted() : Outcome.unavailable();
  }
  if (c === "dpi-light-speed") {
    if (req.operation === "write" && !await requireLampMode(ch, 2)) {
      return Outcome.unavailable();
    }
    return byteControl(ch, req, DPI_LIGHT_SPEED, 1, 5);
  }
  return Outcome.unavailable();
}

// src/protocols/g87.mjs
var REPORT2 = 19;
var LENGTH2 = 20;
var FRAGMENT = 14;
var MAX_UNRELATED_REPORTS = 8;
var PERFORMANCE = 128;
var RATES2 = [250, 500, 1e3];
var RATE = 1;
var LATENCY_SWITCH = 3;
var LIGHT_TYPE = 9;
var WIN_LOCK = 15;
var SLEEP_TIME = 24;
var OS_MODE = 27;
var FIRST_BRIGHTNESS = 58;
var REGULAR_MODES = [0, 1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 15, 16, 17];
var CUSTOM_MODE = 21;
var Layout = Object.freeze({
  Standard: "standard",
  MacFirst: "macFirst",
  Extended: "extended"
});
function kb(id, family, fp, layout) {
  return {
    id,
    fingerprint: [family, 0, 0, 0, fp >>> 8 & 255, fp & 255],
    layout,
    extended: layout === Layout.Extended,
    wireReportId: layout === Layout.Extended ? 9 : 6,
    wiredId: `${id.replace(/-24g$/, "")}-usb`
  };
}
var KEYBOARDS = [
  kb("g87-24g", 3, 540, Layout.Standard),
  kb("g87-v2-24g", 10, 52, Layout.Extended),
  kb("k99-24g", 3, 119, Layout.MacFirst),
  kb("k99-v2-24g", 3, 479, Layout.Standard),
  kb("g98-24g", 3, 306, Layout.Standard),
  kb("g98-pro-24g", 10, 3, Layout.Extended),
  kb("g98-v2-24g", 10, 24, Layout.Extended),
  kb("ut98-24g", 10, 43, Layout.Extended),
  kb("x75-24g", 3, 214, Layout.Standard),
  kb("x75-v2-24g", 3, 454, Layout.MacFirst),
  kb("g75-pro-24g", 3, 277, Layout.Standard),
  kb("g75-v2-24g", 3, 821, Layout.Standard),
  kb("z75-24g", 10, 1, Layout.Extended),
  kb("z75s-24g", 10, 9, Layout.Extended),
  kb("kx75-24g", 3, 455, Layout.Standard),
  kb("gx87-24g", 3, 372, Layout.Standard),
  kb("gx87-v2-24g", 3, 493, Layout.Standard),
  kb("k87-24g", 3, 309, Layout.MacFirst)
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
  if (model.extended || model.id === "k99-24g" || model.id === "k99-v2-24g" || model.id === "x75-v2-24g" || model.id === "k87-24g") {
    return 1;
  }
  return 2;
}
function regularMode(model, mode) {
  if (mode === 6) return model.id === "g75-v2-24g";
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
function supports2(modelId) {
  return KEYBOARDS.some((k) => k.id === modelId);
}
function findKeyboard(fingerprint) {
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
function wiredKeyboard(id) {
  if (!id.endsWith("-usb")) return null;
  const stem = id.slice(0, -4);
  return KEYBOARDS.find((k) => k.id === `${stem}-24g`) || null;
}
function controlAvailable(controlId, model, operation) {
  switch (controlId) {
    case "polling-rate":
      return !model.extended;
    case "polling-rate-reading":
      return model.extended && operation === "read";
    case "battery":
    case "connection":
      return operation === "read";
    case "lighting-multicolor":
      return model.id === "g87-24g";
    case "backlight-brightness":
    case "lighting-speed":
    case "lighting-mode":
    case "sleep-time":
    case "win-lock":
    case "os-mode":
    case "top-speed":
      return true;
    default:
      return false;
  }
}
function makeFrame2(command, count, sequence, bytes = []) {
  const res = new Uint8Array(LENGTH2);
  res[0] = REPORT2;
  res[1] = command;
  res[2] = count;
  res[3] = sequence;
  res[4] = bytes.length;
  for (let i = 0; i < bytes.length; i++) res[5 + i] = bytes[i];
  let sum = 0;
  for (let i = 0; i < LENGTH2 - 1; i++) sum = sum + res[i] & 255;
  res[LENGTH2 - 1] = sum;
  return res;
}
async function receive(ch, command, sequence, state) {
  while (true) {
    const reply = await ch.receiveInput(REPORT2, LENGTH2);
    if (!reply) return null;
    if (reply[1] === command && reply[3] === sequence) return reply;
    state.unrelated += 1;
    if (state.unrelated > MAX_UNRELATED_REPORTS) return null;
  }
}
async function readFragments(ch, command, maxFragments) {
  await ch.sendOutput(makeFrame2(command, 1, 0));
  const out = [];
  let total = 0;
  const state = { unrelated: 0 };
  for (let seq = 0; seq < maxFragments; seq++) {
    const reply = await receive(ch, command, seq, state);
    if (!reply) return null;
    if (seq === 0) total = reply[2];
    if (reply[2] !== total || total === 0 || total > maxFragments) return null;
    for (let i = 5; i < LENGTH2 - 1; i++) out.push(reply[i]);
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
  if (controlId === "backlight-brightness" && mode !== 0 && mode !== 15 && mode !== 17) {
    offset = 0;
  } else if (controlId === "lighting-speed" && mode !== 0 && mode !== 1 && mode !== 15 && mode !== 17) {
    offset = 1;
  } else if (controlId === "lighting-multicolor" && [1, 2, 4, 5, 7, 8, 10, 11, 12, 13].includes(mode)) {
    offset = 1;
  } else {
    return null;
  }
  const start = model.extended ? 85 : FIRST_BRIGHTNESS;
  return start + 2 * (mode - 1) + offset;
}
function readCurrent(controlId, profile, model) {
  switch (controlId) {
    case "polling-rate": {
      const idx = profile[RATE] - 1;
      if (idx < 0 || idx >= RATES2.length) return null;
      return Outcome.value(RATES2[idx], [...RATES2]);
    }
    case "backlight-brightness": {
      const idx = lightField(profile, controlId, model);
      if (idx === null) return null;
      const raw = profile[idx];
      if (model.id === "g75-pro-24g" && raw >= 1 && raw <= 9) return Outcome.value(raw);
      if (model.id !== "g75-pro-24g" && model.extended) {
        if (raw === 4) return Outcome.value(100);
        if (raw >= 5 && raw <= 20 && raw % 5 === 0) return Outcome.value(raw * 5);
        return null;
      }
      if (model.id !== "g75-pro-24g" && !model.extended && raw >= 1 && raw <= 4) {
        return Outcome.value(raw * 25);
      }
      return null;
    }
    case "lighting-speed": {
      const idx = lightField(profile, controlId, model);
      if (idx === null) return null;
      const level = profile[idx] >>> 4;
      const [lo, hi] = speedBounds(model);
      return level >= lo && level <= hi ? Outcome.value(level) : null;
    }
    case "lighting-multicolor": {
      const idx = lightField(profile, controlId, model);
      if (idx === null) return null;
      const mode = profile[idx] & 15;
      return mode === 0 || mode === 7 ? Outcome.value(mode === 7) : null;
    }
    case "lighting-mode": {
      const eff = readEffect(profile, model);
      return eff !== null ? Outcome.value(eff) : null;
    }
    case "sleep-time": {
      const ticks = profile[sleepIdx(model)];
      return ticks <= 40 ? Outcome.value(ticks) : null;
    }
    case "win-lock": {
      const val = profile[winLockIdx(model)];
      return val <= 1 ? Outcome.value(val === 1) : null;
    }
    case "os-mode": {
      const raw = profile[osModeIdx(model)];
      if (raw === 0) return Outcome.value(0);
      if (raw === macCode(model)) return Outcome.value(2);
      return null;
    }
    case "top-speed": {
      const latency = profile[latencyOffset(model)];
      return Outcome.value(model.id === "z75-24g" ? latency !== 3 : latency === 0);
    }
    default:
      return null;
  }
}
function updateProfile(controlId, req, profile, model) {
  if (controlId === "win-lock") {
    if (profile[osModeIdx(model)] !== 0 || typeof req.value !== "boolean") return false;
    profile[winLockIdx(model)] = req.value ? 1 : 0;
    return true;
  }
  if (controlId === "top-speed" || controlId === "lighting-multicolor") {
    if (typeof req.value !== "boolean") return false;
    if (controlId === "top-speed") {
      if (model.id === "z75-24g") {
        profile[latencyOffset(model)] = req.value ? 1 : 3;
        profile[3] = req.value ? 3 : 10;
      } else {
        profile[latencyOffset(model)] = req.value ? 0 : 2;
      }
    } else {
      const idx = lightField(profile, controlId, model);
      if (idx === null) return false;
      profile[idx] = profile[idx] & 240 | (req.value ? 7 : 0);
    }
    return true;
  }
  const target = typeof req.value === "number" && Number.isInteger(req.value) ? req.value : null;
  if (target === null) return false;
  if (controlId === "polling-rate") {
    const idx = RATES2.indexOf(target);
    if (idx < 0) return false;
    profile[RATE] = idx + 1;
    return true;
  }
  if (controlId === "backlight-brightness") {
    const idx = lightField(profile, controlId, model);
    if (idx === null) return false;
    if (model.id === "g75-pro-24g" && target >= 1 && target <= 9) {
      profile[idx] = target;
      return true;
    }
    if (model.id !== "g75-pro-24g" && target >= 25 && target <= 100 && target % 25 === 0) {
      profile[idx] = target / (model.extended ? 5 : 25);
      return true;
    }
    return false;
  }
  if (controlId === "lighting-speed") {
    const [lo, hi] = speedBounds(model);
    if (target < lo || target > hi) return false;
    const idx = lightField(profile, controlId, model);
    if (idx === null) return false;
    profile[idx] = profile[idx] & 15 | target << 4;
    return true;
  }
  if (controlId === "lighting-mode") {
    if (target < 0 || target > 255 || !regularMode(model, target)) return false;
    profile[lightTypeIdx(model)] = 0;
    profile[lightModeIdx(model)] = target;
    return true;
  }
  if (controlId === "sleep-time") {
    if (target < 0 || target > 40) return false;
    profile[sleepIdx(model)] = target;
    return true;
  }
  if (controlId === "os-mode") {
    if (target !== 0 && target !== 2) return false;
    profile[osModeIdx(model)] = target === 2 ? macCode(model) : 0;
    if (target === 2) profile[winLockIdx(model)] = 0;
    return true;
  }
  return false;
}
function applyPerformance(controlId, req, profile, model) {
  const reading = readCurrent(controlId, profile, model);
  if (!reading) return { ok: false };
  if (req.operation === "read") return { ok: true, done: true, outcome: reading };
  if (!updateProfile(controlId, req, profile, model)) return { ok: false };
  return { ok: true, done: false };
}
async function probe2(ch) {
  const fp = await readFragments(ch, 5, 2);
  if (!fp) return Outcome.unavailable();
  const model = findKeyboard(fp);
  return Outcome.value(model ? model.id : "unknown");
}
async function run2(ch, req) {
  const fp = await readFragments(ch, 5, 2);
  const model = findKeyboard(fp);
  if (!model || model.id !== req.modelId) return Outcome.unavailable();
  if (!controlAvailable(req.controlId, model, req.operation)) return Outcome.unavailable();
  if (req.controlId === "connection") return Outcome.value("\u5728\u7EBF");
  if (req.controlId === "polling-rate-reading") return Outcome.value(1e3);
  if (req.controlId === "battery") {
    const bytes = await readFragments(ch, 74, 1);
    return bytes && bytes[0] <= 100 ? Outcome.value(bytes[0]) : Outcome.unavailable();
  }
  const maxFrags = Math.ceil(PERFORMANCE / FRAGMENT);
  const raw = await readFragments(ch, 68, maxFrags);
  if (!raw || raw.length < PERFORMANCE) return Outcome.unavailable();
  const profile = new Uint8Array(raw.subarray(0, PERFORMANCE));
  const res = applyPerformance(req.controlId, req, profile, model);
  if (!res.ok) return Outcome.unavailable();
  if (res.done) return res.outcome;
  const total = Math.ceil(profile.length / FRAGMENT);
  const state = { unrelated: 0 };
  for (let seq = 0; seq < total; seq++) {
    const chunk = profile.subarray(seq * FRAGMENT, Math.min((seq + 1) * FRAGMENT, profile.length));
    await ch.sendOutput(makeFrame2(4, total, seq, chunk));
    if (!await receive(ch, 4, seq, state)) return Outcome.unavailable();
  }
  return Outcome.submitted();
}

// src/protocols/by-wired.mjs
var REPORT_LENGTH = 520;
var DATA_START = 8;
var READ_IDENTITY = 130;
var READ_PERFORMANCE = 132;
var WRITE_PERFORMANCE = 4;
var READ_BATTERY2 = 135;
function makeFrame3(id, command, address, length, data = []) {
  const bytes = new Uint8Array(REPORT_LENGTH);
  bytes[0] = id;
  bytes[1] = command;
  bytes[2] = address;
  bytes[3] = 0;
  bytes[4] = 1;
  bytes[5] = 0;
  bytes[6] = length & 255;
  bytes[7] = length >>> 8 & 255;
  for (let i = 0; i < data.length; i++) bytes[DATA_START + i] = data[i];
  return bytes;
}
async function readFeature(ch, id, command, address, length) {
  await ch.sendFeature(makeFrame3(id, command, address, length));
  const reply = await ch.getFeature(id, REPORT_LENGTH);
  if (!reply || reply[1] !== command) return null;
  return reply.subarray(DATA_START, DATA_START + length);
}
async function identify2(ch, reportId) {
  const fp = await readFeature(ch, reportId, READ_IDENTITY, 1, 6);
  const model = findKeyboard(fp);
  return model && model.wireReportId === reportId ? model : null;
}
function supports3(modelId) {
  return wiredKeyboard(modelId) !== null;
}
async function probe3(ch, req) {
  const reportId = req.modelId === "legacy-keyboard-usb-06" ? 6 : req.modelId === "legacy-keyboard-usb-09" ? 9 : 0;
  if (!reportId) return Outcome.unavailable();
  const fp = await readFeature(ch, reportId, READ_IDENTITY, 1, 6);
  if (!fp) return Outcome.unavailable();
  const model = findKeyboard(fp);
  return Outcome.value(model && model.wireReportId === reportId ? model.wiredId : "unknown");
}
async function run3(ch, req) {
  const model = wiredKeyboard(req.modelId);
  if (!model || !controlAvailable(req.controlId, model, req.operation)) {
    return Outcome.unavailable();
  }
  const reportId = model.wireReportId;
  const confirmed = await identify2(ch, reportId);
  if (!confirmed || confirmed.wiredId !== req.modelId) return Outcome.unavailable();
  if (req.controlId === "connection") return Outcome.value("\u5728\u7EBF");
  if (req.controlId === "polling-rate-reading") return Outcome.value(1e3);
  if (req.controlId === "battery") {
    const bytes = await readFeature(ch, reportId, READ_BATTERY2, 0, 2);
    return bytes && bytes[0] <= 100 ? Outcome.value(bytes[0]) : Outcome.unavailable();
  }
  const raw = await readFeature(ch, reportId, READ_PERFORMANCE, 0, PERFORMANCE);
  if (!raw) return Outcome.unavailable();
  const profile = new Uint8Array(raw);
  const res = applyPerformance(req.controlId, req, profile, confirmed);
  if (!res.ok) return Outcome.unavailable();
  if (res.done) return res.outcome;
  await ch.sendFeature(makeFrame3(reportId, WRITE_PERFORMANCE, 0, PERFORMANCE, profile));
  return Outcome.submitted();
}

// src/protocols/g3-v2.mjs
var LENGTH3 = 65;
var RATES3 = [125, 250, 500, 1e3];
var STATUS = [85, 237];
var VERSION = [85, 3];
var BATTERY = [85, 48, 165, 11, 46, 1, 1, 1];
var PROFILE = [85, 14, 165, 11, 48, 1, 1, 1];
var SUBMIT = [85, 15, 174, 10, 48, 1, 1, 1];
function parseModel(id) {
  let wireless = false;
  let family = null;
  if (id.endsWith("-usb")) {
    family = id.slice(0, -4);
  } else if (id.endsWith("-24g")) {
    family = id.slice(0, -4);
    wireless = true;
  } else {
    return null;
  }
  let maxDpi;
  if (family === "g3-a" || family === "g3-v2" || family === "g7" || family === "a7e" || family === "a7e-pro") {
    maxDpi = 12e3;
  } else if (family === "g3-v2-pro" || family === "g7-pro") {
    maxDpi = 26e3;
  } else {
    return null;
  }
  return {
    wireless,
    maxDpi,
    sensorTuning: family !== "g3-v2",
    rotation: family === "g3-v2-pro" || family === "g7-pro"
  };
}
function supports4(id) {
  return parseModel(id) !== null;
}
async function exchange2(ch, data) {
  const frame = new Uint8Array(LENGTH3);
  for (let i = 0; i < data.length; i++) frame[1 + i] = data[i];
  await ch.sendOutput(frame);
  for (let attempt = 0; attempt <= 6; attempt++) {
    const reply = await ch.receiveInput(0, LENGTH3);
    if (!reply) return null;
    if (reply[1] === 170 && reply[2] === data[1]) {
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
    if (typeof target !== "boolean") return null;
    data[idx] = data[idx] & ~mask | (target ? mask : 0);
  }
  return Outcome.value((data[idx] & mask) !== 0);
}
async function run4(ch, req) {
  const model = parseModel(req.modelId);
  if (!model) return Outcome.unavailable();
  let wireless = model.wireless;
  if (model.wireless) {
    const status = await exchange2(ch, STATUS);
    if (!status) return Outcome.unavailable();
    if (status[8] === 0) {
    } else if (status[8] === 1 && req.controlId === "connection" && req.operation === "read") {
      return Outcome.value("\u79BB\u7EBF");
    } else if (status[8] === 2) {
      wireless = false;
    } else {
      return Outcome.unavailable();
    }
  }
  if (req.controlId === "connection" && req.operation === "read") {
    if (!await exchange2(ch, BATTERY)) return Outcome.unavailable();
    return Outcome.value("\u5728\u7EBF");
  }
  if (req.controlId === "battery" && req.operation === "read") {
    const rep = await exchange2(ch, BATTERY);
    if (!rep) return Outcome.unavailable();
    const level = rep[8];
    return level <= 100 ? Outcome.value(level) : Outcome.unavailable();
  }
  const control = req.controlId;
  if (control === "sensor-angle") {
    if (!model.rotation) return Outcome.unavailable();
    const fw = await exchange2(ch, VERSION);
    if (!fw) return Outcome.unavailable();
    let verStr = "";
    for (let i = 23; i < 26; i++) {
      if (fw[i] < 48 || fw[i] > 57) return Outcome.unavailable();
      verStr += String.fromCharCode(fw[i]);
    }
    if (verStr < "235") return Outcome.unavailable();
  }
  const profile = await exchange2(ch, PROFILE);
  if (!profile) return Outcome.unavailable();
  const count = profile[11];
  const stage = profile[12];
  if (count < 1 || count > 6 || stage < 1 || stage > count) return Outcome.unavailable();
  const data = new Uint8Array(64);
  data.set(SUBMIT, 0);
  data.set(profile.subarray(10, 25), 10);
  data.set(profile.subarray(48, 54), 48);
  data[55] = profile[55];
  const write = req.operation === "write";
  const targetNum = typeof req.value === "number" && Number.isInteger(req.value) ? req.value : null;
  let result = null;
  if (control === "dpi-stage") {
    if (!write) {
      const opts = [];
      for (let i = 1; i <= count; i++) opts.push(i);
      return Outcome.value(stage, opts);
    }
    result = settingByte(data, 12, targetNum, 1, count, write);
  } else if (control === "dpi-stage-count") {
    if (write) {
      if (count === 6 || targetNum !== count + 1) return Outcome.unavailable();
      const src = dpiOffset(stage);
      const dst = dpiOffset(count + 1);
      data[dst] = data[src];
      data[dst + 1] = data[src + 1];
      data[11] = count + 1;
    }
    result = Outcome.value(count);
  } else if (control === "dpi-stage-remove") {
    if (!write || count <= 1 || targetNum !== stage) return Outcome.unavailable();
    if (stage < count) {
      const start = dpiOffset(stage + 1);
      const end = dpiOffset(count) + 2;
      data.copyWithin(dpiOffset(stage), start, end);
    }
    data[11] = count - 1;
    data[12] = Math.min(stage, count - 1);
    result = Outcome.value(stage);
  } else if (control === "dpi") {
    result = dpiSetting(data, stage, model.maxDpi, targetNum, write);
  } else if (control === "polling-rate") {
    if (wireless) {
      const idx = data[10] - 1;
      if (idx < 0 || idx >= RATES3.length) return Outcome.unavailable();
      const rate = RATES3[idx];
      if (write) {
        const nextIdx = RATES3.indexOf(targetNum);
        if (nextIdx < 0) return Outcome.unavailable();
        data[10] = nextIdx + 1;
      }
      result = Outcome.value(rate, [...RATES3]);
    } else if (!write) {
      result = Outcome.value(1e3, [1e3]);
    } else {
      return Outcome.unavailable();
    }
  } else if (control === "debounce") {
    result = settingByte(data, 51, targetNum, 0, 20, write);
  } else if (control === "sensor-sleep-time") {
    result = settingByte(data, 52, targetNum, 0, 100, write);
  } else if (control === "scroll-direction") {
    result = settingByte(data, 48, targetNum, 0, 1, write);
  } else if (control === "lod" && model.sensorTuning) {
    result = settingByte(data, 49, targetNum, 1, 2, write);
  } else if (control === "angle-snapping" && model.sensorTuning) {
    result = toggleBit(data, 50, 1, req.value, write);
  } else if (control === "ripple-control" && model.sensorTuning) {
    result = toggleBit(data, 50, 16, req.value, write);
  } else if (control === "motion-sync" && model.sensorTuning) {
    result = toggleBit(data, 50, 32, req.value, write);
  } else if (control === "high-speed-mode" && model.sensorTuning) {
    result = toggleBit(data, 53, 1, req.value, write);
  } else if (control === "sensor-angle") {
    let encoded = data[55] >= 128 ? data[55] - 256 : data[55];
    if (encoded < -30 || encoded > 30) return Outcome.unavailable();
    if (write) {
      if (targetNum === null || targetNum < -30 || targetNum > 30) return Outcome.unavailable();
      encoded = targetNum;
      data[55] = encoded & 255;
    }
    result = Outcome.value(encoded);
  } else if (control.startsWith("dpi-stage-")) {
    const slot = Number(control.slice("dpi-stage-".length));
    if (!Number.isInteger(slot) || slot < 1 || slot > count) return Outcome.unavailable();
    result = dpiSetting(data, slot, model.maxDpi, targetNum, write);
  } else {
    return Outcome.unavailable();
  }
  if (!result) return Outcome.unavailable();
  if (!write) return result;
  const active = data[12];
  if (!dpiSetting(data, active, model.maxDpi, null, false)) return Outcome.unavailable();
  if (!await exchange2(ch, data)) return Outcome.unavailable();
  return Outcome.submitted();
}

// src/protocols/g7-max.mjs
var REPORT_ID = 3;
var LENGTH4 = 64;
var MODEL_UUID = 9895604650004n;
var UUID_CMD = [80, 0, 2, 79, 128];
var BASICS_CMD = [80, 0, 2, 79, 129];
var WIRELESS_ONLINE_CMD = [80, 0, 1, 71];
var USB = "g7-max-usb";
var RECEIVER = "g7-max-24g";
var USB_PROBE = "g7-max-usb-identify";
var RECEIVER_PROBE = "g7-max-24g-identify";
function supports5(id) {
  return id === USB || id === RECEIVER || id === USB_PROBE || id === RECEIVER_PROBE;
}
function decodeUuid(reply) {
  let id = 0n;
  for (let i = 8; i < 14; i++) {
    id = id << 8n | BigInt(reply[i]);
  }
  return id;
}
async function query(ch, command, isStale) {
  const report = new Uint8Array(LENGTH4);
  report[0] = REPORT_ID;
  let sum = 0;
  for (let i = 0; i < command.length; i++) {
    sum = sum + command[i] & 255;
    report[2 + i] = command[i];
  }
  report[1] = sum;
  await ch.sendFeature(report);
  for (let attempt = 0; attempt <= 6; attempt++) {
    const reply = await ch.getFeature(REPORT_ID, LENGTH4);
    if (!reply) return null;
    if (reply[4] === command[2] && !isStale(reply)) {
      return reply;
    }
  }
  return null;
}
async function run5(ch, req) {
  if (req.operation !== "read") return Outcome.unavailable();
  let model = null;
  if (req.controlId === "identify" && req.modelId === USB_PROBE) model = USB;
  else if (req.controlId === "identify" && req.modelId === RECEIVER_PROBE) model = RECEIVER;
  else if ((req.controlId === "connection" || req.controlId === "battery") && (req.modelId === USB || req.modelId === RECEIVER)) {
    model = req.modelId;
  } else {
    return Outcome.unavailable();
  }
  const uuidReply = await query(ch, UUID_CMD, () => false);
  if (!uuidReply) return Outcome.unavailable();
  const identified = decodeUuid(uuidReply) === MODEL_UUID;
  if (req.controlId === "identify") {
    return Outcome.value(identified ? model : "unknown");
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
  if (req.controlId === "connection") {
    return Outcome.value(online ? "\u5728\u7EBF" : "\u79BB\u7EBF");
  }
  if (!online) return Outcome.unavailable();
  const reply = await query(ch, BASICS_CMD, (r) => decodeUuid(r) === MODEL_UUID);
  if (!reply) return Outcome.unavailable();
  const battery = reply[6] & 127;
  return battery <= 100 ? Outcome.value(battery) : Outcome.unavailable();
}

// src/protocols/cz-keyboard.mjs
var EFFECTS = [
  [3, 8],
  // 1: Steady
  [4, 5],
  // 2: Breathing
  [1, 6],
  // 3: Rainbow
  [6, 1],
  // 4: Horizontal wave
  [2, 9],
  // 5: Linear gradient
  [7, 2],
  // 6: Vertical wave
  [8, 3],
  // 7: Center spread
  [9, 4],
  // 8: Stars
  [5, 7],
  // 9: Disco
  [10, 12],
  // 10: Center swirl
  [11, 10],
  // 11: Bottom-up
  [12, 11],
  // 12: Bounce
  [13, 19],
  // 13: Reactive ripple
  [14, 18],
  // 14: Steady ripple
  [15, 20],
  // 15: Reactive shadow
  [16, 21],
  // 16: Reactive fireworks
  [17, 22],
  // 17: Reactive beam
  [18, 13],
  // 18: Diagonal flow
  [19, 14],
  // 19: Laser rain
  [20, 15],
  // 20: Sparkling dots
  [21, 16],
  // 21: Fireworks
  [22, 17]
  // 22: Triangular bounce
];
var Family = Object.freeze({
  Glw: 0,
  Qhw: 1
});
function effectFromWire(family, wire) {
  for (let i = 0; i < EFFECTS.length; i++) {
    if (EFFECTS[i][family] === wire) return i + 1;
  }
  return null;
}
function effectToWire(family, value) {
  const idx = value - 1;
  if (!Number.isInteger(idx) || idx < 0 || idx >= EFFECTS.length) return null;
  return EFFECTS[idx][family];
}
function adjustableSpeed(effect) {
  return effect !== 1 && effect !== 5;
}
var STANDARD_RATES = [1e3, 2e3, 4e3, 8e3];
function rateFromCode(code, rates) {
  if (code > 4) return null;
  const idx = 4 - code;
  return idx >= 0 && idx < rates.length ? rates[idx] : null;
}
function rateCode(hz, rates) {
  const idx = rates.indexOf(hz);
  return idx >= 0 ? 4 - idx : null;
}

// src/protocols/glw-keyboard.mjs
var LENGTH5 = 65;
var PROFILE_SIZE = 64;
var CHUNK_SIZE = 56;
var READ_INFO = 3;
var READ_BASE = 4;
var READ_PROFILE = 5;
var SET_PROFILE = 6;
var MODELS2 = /* @__PURE__ */ new Set([
  "g75-v2-8k-usb",
  "g75-v2-8k-24g",
  "g87-v2-8k-usb",
  "g87-v2-8k-24g",
  "k99-v3-usb",
  "k99-v3-24g",
  "k87s-usb",
  "k87s-24g",
  "ace-60-usb",
  "ace-60-pro-usb",
  "ace-60-pro-iso-fr-usb",
  "ace-60-pro-nordic-usb",
  "ace-60x-usb",
  "ace-60x-esports-usb",
  "ace-68-air-2-usb",
  "ace-68-air-esports-usb",
  "ace-68-air-competitive-usb",
  "ace-68-gt-usb",
  "ace-68-usb",
  "ace-68-competitive-usb",
  "ace-68-pro-usb",
  "ace-68-turbo-16k-usb",
  "ace-68-turbo-8k-usb",
  "ace-68-v2-competitive-usb",
  "ace-75-16k-usb",
  "ace-75-usb",
  "god-60-usb",
  "gt-75-usb",
  "jet-75-usb",
  "jet-75-esports-usb",
  "jet-75-competitive-usb",
  "mix-87-usb",
  "mix-87-competitive-usb",
  "zero-75x-usb"
]);
var ENHANCED_MODELS = /* @__PURE__ */ new Set([
  "ace-68-air-2-usb",
  "ace-68-gt-usb",
  "ace-68-turbo-16k-usb",
  "ace-75-16k-usb"
]);
function supports6(model) {
  return MODELS2.has(model);
}
function checksum2(bytes, start, end) {
  let sum = 0;
  for (let i = start; i < end; i++) sum = sum + bytes[i] & 255;
  return sum;
}
async function exchange3(ch, command, offset, size, payload = []) {
  const low = offset & 255;
  const high = offset >>> 8 & 255;
  const frame = new Uint8Array(LENGTH5);
  frame.set([85, command, 0, 0, size, low, high, 0], 1);
  const end = 9 + payload.length;
  for (let i = 0; i < payload.length; i++) frame[9 + i] = payload[i];
  frame[4] = checksum2(frame, 5, end);
  await ch.sendOutput(frame);
  for (let attempt = 0; attempt <= 4; attempt++) {
    const reply = await ch.receiveInput(0, LENGTH5);
    if (!reply) return null;
    if (reply[1] !== 170 || reply[2] !== command || reply[6] !== low || reply[7] !== high) {
      continue;
    }
    const len = reply[5];
    if (reply[3] !== 0 || len > size || checksum2(reply, 5, 9 + len) !== reply[4]) {
      return null;
    }
    return reply.subarray(9, 9 + len);
  }
  return null;
}
async function readActiveProfile(ch) {
  const base = await exchange3(ch, READ_BASE, 0, CHUNK_SIZE);
  if (!base || base.length < 2) return null;
  const selected = base[0];
  const count = base[1];
  if (selected >= 4) return null;
  if (base.length >= 6) {
    const order = [base[2], base[3], base[4], base[5]];
    const sorted = [...order].sort((a, b) => a - b);
    if (sorted[0] === 0 && sorted[1] === 1 && sorted[2] === 2 && sorted[3] === 3) {
      if (count < 1 || count > 4 || selected >= count) return null;
      return order[selected];
    }
  }
  return selected;
}
async function readProfile(ch, offset) {
  const profile = new Uint8Array(PROFILE_SIZE);
  const chunkSizes = [CHUNK_SIZE, PROFILE_SIZE - CHUNK_SIZE];
  let cursor = 0;
  for (const len of chunkSizes) {
    const rep = await exchange3(ch, READ_PROFILE, offset + cursor, len);
    if (!rep || rep.length !== len) return null;
    profile.set(rep, cursor);
    cursor += len;
  }
  return profile;
}
async function writeProfile(ch, offset, profile) {
  for (const start of [0, PROFILE_SIZE - CHUNK_SIZE]) {
    const chunk = profile.subarray(start, start + CHUNK_SIZE);
    const rep = await exchange3(ch, SET_PROFILE, offset + start, chunk.length, chunk);
    if (!rep) return false;
    if (rep.length > 0 && !bytesEqual(rep, chunk)) return false;
  }
  return true;
}
function lightingMode(profile) {
  if (profile[8] === 255 || profile[9] === 0) return 0;
  return effectFromWire(Family.Glw, profile[8]);
}
function isMacMode(profile) {
  return (profile[1] & 2) !== 0;
}
async function run6(ch, req) {
  if (!supports6(req.modelId)) return Outcome.unavailable();
  const active = await readActiveProfile(ch);
  if (active === null) return Outcome.unavailable();
  const offset = active * PROFILE_SIZE;
  const profile = await readProfile(ch, offset);
  if (!profile) return Outcome.unavailable();
  const control = req.controlId;
  if (control === "polling-rate-reading" && req.operation === "read" && req.modelId === "ace-60-usb") {
    const hz = rateFromCode(profile[4] & 15, [1e3]);
    return hz !== null ? Outcome.value(hz) : Outcome.unavailable();
  }
  if (control === "polling-rate" && req.modelId !== "ace-60-usb") {
    let enhanced = false;
    if (ENHANCED_MODELS.has(req.modelId)) {
      const info = await exchange3(ch, READ_INFO, 0, CHUNK_SIZE);
      if (!info) return Outcome.unavailable();
      enhanced = info.length > 6 && (info[6] & 3) === 3;
    }
    const options = enhanced ? [1e3, 2e3, 4e3, 8e3, 16e3] : STANDARD_RATES;
    const cur = rateFromCode(profile[4] & 15, options);
    if (cur === null) return Outcome.unavailable();
    const scope = `profile-${active}`;
    if (req.operation === "read") {
      return Outcome.value(cur, [...options], scope);
    }
    const code = rateCode(req.value, options);
    if (code === null) return Outcome.unavailable();
    profile[4] = profile[4] & 240 | code;
    if (!await writeProfile(ch, offset, profile)) return Outcome.unavailable();
    return Outcome.submitted(scope);
  }
  if (req.operation === "read") {
    const battery = profile[32] & 127;
    switch (control) {
      case "connection":
        return Outcome.value("\u5728\u7EBF");
      case "battery":
        return battery <= 100 ? Outcome.value(battery) : Outcome.unavailable();
      case "lighting-mode": {
        const m = lightingMode(profile);
        return m !== null ? Outcome.value(m) : Outcome.unavailable();
      }
      case "backlight-brightness":
        return profile[9] <= 100 ? Outcome.value(profile[9]) : Outcome.unavailable();
      case "lighting-speed":
        return profile[10] <= 4 ? Outcome.value(5 - profile[10]) : Outcome.unavailable();
      case "sleep-time":
        if (profile[36] === 1) return Outcome.value(0);
        if (profile[36] === 0 && profile[35] >= 1 && profile[35] <= 120) return Outcome.value(profile[35]);
        return Outcome.unavailable();
      case "os-mode":
        return Outcome.value(isMacMode(profile) ? 2 : 0);
      case "win-lock":
        return Outcome.value(!isMacMode(profile) && (profile[6] & 1) !== 0);
      case "key-chatter-optimization":
        return Outcome.value(profile[7] >>> 5 !== 0);
      case "rt-stability":
        return Outcome.value((profile[7] & 2) !== 0);
      case "dynamic-calibration":
        return Outcome.value((profile[7] & 4) !== 0);
      default:
        return Outcome.unavailable();
    }
  }
  const num = typeof req.value === "number" && Number.isInteger(req.value) ? req.value : null;
  const bool = typeof req.value === "boolean" ? req.value : null;
  switch (control) {
    case "lighting-mode": {
      if (num === null) return Outcome.unavailable();
      if (num === 0) {
        profile[9] = 0;
      } else {
        const wire = effectToWire(Family.Glw, num);
        if (wire === null) return Outcome.unavailable();
        profile[8] = wire;
        if (profile[9] === 0) profile[9] = 100;
      }
      break;
    }
    case "backlight-brightness": {
      const m = lightingMode(profile);
      if (m === null || m === 0 || num === null || num < 1 || num > 100) return Outcome.unavailable();
      profile[9] = num;
      break;
    }
    case "lighting-speed": {
      const m = lightingMode(profile);
      if (m === null || m === 0 || !adjustableSpeed(m) || num === null || num < 1 || num > 5) {
        return Outcome.unavailable();
      }
      profile[10] = 5 - num;
      break;
    }
    case "sleep-time": {
      if (num === 0) {
        profile[36] = 1;
      } else if (num !== null && num >= 2 && num <= 120 && num % 2 === 0) {
        profile[35] = num;
        profile[36] = 0;
      } else {
        return Outcome.unavailable();
      }
      break;
    }
    case "os-mode": {
      if (num !== 0 && num !== 2) return Outcome.unavailable();
      profile[1] = profile[1] & 240 | active * 4 + num;
      if (num === 2) profile[6] &= ~1;
      break;
    }
    case "win-lock": {
      if (isMacMode(profile) || bool === null) return Outcome.unavailable();
      profile[6] = profile[6] & ~1 | (bool ? 1 : 0);
      break;
    }
    case "key-chatter-optimization": {
      if (bool === null) return Outcome.unavailable();
      profile[7] = profile[7] & 31 | (bool ? 224 : 0);
      break;
    }
    case "rt-stability": {
      if (bool === null) return Outcome.unavailable();
      profile[7] = profile[7] & ~2 | (bool ? 2 : 0);
      break;
    }
    case "dynamic-calibration": {
      if (bool === null) return Outcome.unavailable();
      profile[7] = profile[7] & ~4 | (bool ? 4 : 0);
      break;
    }
    default:
      return Outcome.unavailable();
  }
  return await writeProfile(ch, offset, profile) ? Outcome.submitted() : Outcome.unavailable();
}

// src/protocols/hub-mouse.mjs
var FEATURE_PROBE = "hub-feature-mouse";
var INPUT_PROBE = "hub-input-mouse";
var RATES4 = [125, 500, 1e3, 2e3, 4e3, 8e3];
var INPUT_LOD_3955 = [7, 9, 12, 14, 17];
var Feature = "feature";
var Input = "input";
var MODELS3 = [
  { id: "m7", pid: 32, maxDpi: 26e3, protocol: Feature },
  { id: "m7-pro", pid: 48, maxDpi: 26e3, protocol: Feature },
  { id: "m7-ultra", pid: 49, maxDpi: 42e3, protocol: Feature },
  { id: "l7", pid: 192, maxDpi: 26e3, protocol: Feature },
  { id: "l7-pro", pid: 176, maxDpi: 26e3, protocol: Feature },
  { id: "l7-pro-plus", pid: 16405, maxDpi: 26e3, protocol: Feature },
  { id: "l7-ultra", pid: 177, maxDpi: 42e3, protocol: Feature },
  { id: "l7-ultra-plus", pid: 16406, maxDpi: 42e3, protocol: Feature },
  { id: "a7", pid: 112, maxDpi: 26e3, protocol: Feature },
  { id: "a7-pro", pid: 16, maxDpi: 26e3, protocol: Feature },
  { id: "a7-ultra", pid: 17, maxDpi: 42e3, protocol: Feature },
  { id: "a7-ultra-re", pid: 16656, maxDpi: 42e3, protocol: Feature },
  { id: "a7-v2-pro", pid: 16408, maxDpi: 26e3, protocol: Feature },
  { id: "a7-v2-pro-plus", pid: 16419, maxDpi: 26e3, protocol: Feature },
  { id: "a7-v2-ultra", pid: 16409, maxDpi: 42e3, protocol: Feature },
  { id: "a7-v2-ultra-plus", pid: 16417, maxDpi: 42e3, protocol: Feature },
  { id: "a7x-ultra", pid: 16401, maxDpi: 42e3, protocol: Feature },
  { id: "k7-ultra", pid: 16720, maxDpi: 42e3, protocol: Feature },
  { id: "a5-v3", pid: 16418, maxDpi: 26e3, protocol: Feature },
  { id: "g3-ultra", pid: 18274, maxDpi: 26e3, protocol: Feature },
  { id: "a5-ultra", pid: 11111, maxDpi: 26e3, protocol: Feature },
  { id: "a5-v2-ultra", pid: 4353, maxDpi: 26e3, protocol: Feature },
  { id: "ax5-v2-old", pid: 161, maxDpi: 42e3, protocol: Feature },
  { id: "ax5-v2-new", pid: 16400, maxDpi: 42e3, protocol: Feature },
  { id: "a5-v3-pro", pid: 16437, maxDpi: 26e3, protocol: Input },
  { id: "a5-v3-ultra", pid: 16450, maxDpi: 5e4, protocol: Input },
  { id: "a5-v3-ultra-plus", pid: 16422, maxDpi: 42e3, protocol: Input },
  { id: "a5-v3-ultra-plus-3955", pid: 16436, maxDpi: 5e4, protocol: Input },
  { id: "a7-v3", pid: 16432, maxDpi: 26e3, protocol: Input },
  { id: "a7-v3-pro", pid: 16433, maxDpi: 42e3, protocol: Input },
  { id: "a7-v3-pro-plus", pid: 16434, maxDpi: 42e3, protocol: Input },
  { id: "a7-v3-ultra", pid: 16445, maxDpi: 5e4, protocol: Input },
  { id: "a7-v3-ultra-plus", pid: 16435, maxDpi: 5e4, protocol: Input },
  { id: "a7-v3-x", pid: 16442, maxDpi: 5e4, protocol: Input },
  { id: "a7-magnetic", pid: 16447, maxDpi: 5e4, protocol: Input },
  { id: "k7-v2-pro", pid: 16443, maxDpi: 26e3, protocol: Input },
  { id: "k7-v2-pro-plus", pid: 16423, maxDpi: 42e3, protocol: Input },
  { id: "k7-v2-ultra", pid: 16444, maxDpi: 5e4, protocol: Input },
  { id: "k7-v2-ultra-plus", pid: 16424, maxDpi: 5e4, protocol: Input },
  { id: "k5-v2", pid: 16448, maxDpi: 42e3, protocol: Input },
  { id: "k5-pro", pid: 16439, maxDpi: 26e3, protocol: Input },
  { id: "k5-ultra", pid: 16440, maxDpi: 5e4, protocol: Input },
  { id: "r7-ultra", pid: 16438, maxDpi: 5e4, protocol: Input },
  { id: "v7", pid: 16426, maxDpi: 26e3, protocol: Input },
  { id: "v7-pro", pid: 16446, maxDpi: 42e3, protocol: Input },
  { id: "g3-v3", pid: 16425, maxDpi: 18e3, protocol: Input },
  { id: "g3-s", pid: 16449, maxDpi: 18e3, protocol: Input }
];
var MODELS_BY_ID2 = new Map(MODELS3.map((m) => [m.id, m]));
var LOD_3955_SET = /* @__PURE__ */ new Set([
  "a5-v3-ultra",
  "a5-v3-ultra-plus-3955",
  "a7-v3-ultra",
  "a7-v3-ultra-plus",
  "a7-v3-x",
  "a7-magnetic",
  "k7-v2-ultra",
  "k7-v2-ultra-plus",
  "k5-ultra",
  "r7-ultra"
]);
var LOD_2_SET = /* @__PURE__ */ new Set([
  "a5-v3-pro",
  "a7-v3",
  "k7-v2-pro",
  "k5-pro",
  "v7",
  "g3-v3",
  "g3-s"
]);
var LOD_3_SET = /* @__PURE__ */ new Set([
  "a5-v3-ultra-plus",
  "a7-v3-pro",
  "a7-v3-pro-plus",
  "k7-v2-pro-plus",
  "k5-v2",
  "v7-pro"
]);
async function featureQuery(ch, id, command, length) {
  const report = new Uint8Array(length);
  report.fill(255);
  report[0] = id;
  report[1] = ~command & 255;
  await ch.sendFeature(report);
  const invCmd = ~command & 255;
  for (let attempt = 0; attempt <= 6; attempt++) {
    const reply = await ch.getFeature(id, length);
    if (!reply) return null;
    if (reply[1] === invCmd) {
      const out = new Uint8Array(length - 2);
      for (let i = 2; i < length; i++) out[i - 2] = ~reply[i] & 255;
      return out;
    }
  }
  return null;
}
function makeInputFrame(command, data = []) {
  const report = new Uint8Array(64);
  report.set([77, 1, 1, data.length, command & 255, command >>> 8 & 255, 0, 0], 0);
  const end = 8 + data.length;
  for (let i = 0; i < data.length; i++) report[8 + i] = data[i];
  let xor = 0;
  for (let i = 2; i < end; i++) xor ^= report[i];
  report[end] = xor;
  return report;
}
async function inputQuery(ch, command, data = []) {
  await ch.sendOutput(makeInputFrame(command, data));
  const lo = command & 255;
  const hi = command >>> 8 & 255;
  for (let attempt = 0; attempt <= 6; attempt++) {
    const reply = await ch.receiveInput(77, 64);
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
    knownVendor = pid === 18274 ? vendor === 3034 : vendor === 14391 || vendor === 21075 || vendor === 16868;
  } else {
    knownVendor = vendor === 14391;
  }
  if (!knownVendor) return null;
  return MODELS3.find((m) => m.protocol === protocol && m.pid === pid) || null;
}
async function readIdentity(ch, protocol) {
  if (protocol === Feature) {
    const info2 = await featureQuery(ch, 17, 6, 21);
    if (!info2 || info2.length < 10) return null;
    const mode = info2[8] >>> 5;
    const online = mode === 0 || mode === 1 && (info2[8] & 16) !== 0;
    let mouse = mouseByIdentity(Feature, info2);
    if (!mouse && mode === 1) {
      const paired = await featureQuery(ch, 17, 3, 21);
      if (!paired) return null;
      if (paired[0] !== 0) {
        mouse = mouseByIdentity(Feature, paired.subarray(1));
      }
    }
    return { mouse, online, battery: info2[9], wireless: mode === 1 };
  }
  const info = await inputQuery(ch, 2304, []);
  if (!info || info.length < 14) return null;
  return {
    mouse: mouseByIdentity(Input, info),
    online: info[10] === 1 || info[10] === 2,
    battery: info[12],
    wireless: info[10] === 2
  };
}
function featureRates(model, productId) {
  let count = 3;
  if ((model.id === "a5-ultra" || model.id === "a5-v2-ultra" || model.id === "g3-ultra") && productId === 4108 || model.id === "a5-v2-ultra" && productId === 4354) {
    count = 5;
  } else if (productId === 4106 || productId === 4129) {
    count = 3;
  } else if (model.id === "a5-v3" && productId === 4107 || (model.id === "a7-v2-pro" || model.id === "a7-v2-pro-plus" || model.id === "a7-v2-ultra" || model.id === "a7-v2-ultra-plus") && productId === 4107 || model.id === "a7x-ultra" && productId === 4105 || model.id === "k7-ultra" && productId === 4097 || productId === 4128) {
    count = 6;
  } else if (model.id === "m7" || model.id === "l7" || model.id === "a7") {
    count = 3;
  } else if (productId === model.pid) {
    count = 6;
  } else {
    count = 3;
  }
  return RATES4.slice(0, count);
}
function inputDpiSlot(control) {
  if (!control.startsWith("dpi-stage-")) return null;
  const n = Number(control.slice("dpi-stage-".length));
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n - 1 : null;
}
function dpiValue(bytes, offset, model) {
  if (offset + 2 > bytes.length) return null;
  const dpi = readU16LE(bytes, offset);
  return dpi >= 50 && dpi <= model.maxDpi ? dpi : null;
}
function inputRates(model) {
  if (model.id === "v7" || model.id === "v7-pro" || model.id === "g3-v3" || model.id === "g3-s") {
    return RATES4.slice(0, 3);
  }
  return RATES4;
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
  const read = req.operation === "read";
  const num = typeof req.value === "number" && Number.isInteger(req.value) ? req.value : null;
  let payload = null;
  if (req.controlId === "debounce" && profile[18] <= 20) {
    if (read) return Outcome.value(profile[18]);
    if (num === null || num < 0 || num > 20) return Outcome.unavailable();
    payload = [67, num];
  } else if ((req.controlId === "sensor-sleep-time" || req.controlId === "sensor-sleep-enabled") && profile[19] <= 20) {
    if (read) {
      return Outcome.value(req.controlId === "sensor-sleep-time" ? profile[19] : profile[19] !== 0);
    }
    let time = 0;
    if (req.controlId === "sensor-sleep-time") {
      if (num === null || num < 1 || num > 20) return Outcome.unavailable();
      time = num;
    } else if (typeof req.value === "boolean") {
      time = req.value ? profile[19] === 0 ? 3 : profile[19] : 0;
    } else {
      return Outcome.unavailable();
    }
    payload = [10, time !== 0 ? 1 : 0, time];
  } else {
    return Outcome.unavailable();
  }
  const report = new Uint8Array(21);
  report.fill(255);
  report[0] = 17;
  for (let i = 0; i < payload.length; i++) report[i + 1] = ~payload[i] & 255;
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
  data.set([64, usbStage, radioStage, profile[3]], 0);
  data.set(x, 4);
  data.set([profile[16], 255], 16);
  data.set(y, 18);
  const read = req.operation === "read";
  const target = typeof req.value === "number" && Number.isInteger(req.value) ? req.value : null;
  const c = req.controlId;
  if (c === "dpi-stage" && read) {
    const opts = [];
    for (let i = 1; i <= count; i++) opts.push(i);
    return Outcome.value(stage + 1, opts);
  }
  if (c === "dpi-stage") {
    if (target === null || target < 1 || target > count) return Outcome.unavailable();
    data[slot] = target - 1;
  } else if (c === "dpi-stage-count" && read) {
    return Outcome.value(count);
  } else if (c === "dpi-stage-count") {
    if (count >= 6 || target !== count + 1) return Outcome.unavailable();
    for (const start of [4, 18]) {
      const from = start + stage * 2;
      if (dpiValue(data, from, model) === null) return Outcome.unavailable();
      data[start + count * 2] = data[from];
      data[start + count * 2 + 1] = data[from + 1];
    }
    data[16] += 1;
  } else if (c === "dpi-stage-remove") {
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
    if (c.startsWith("dpi-stage-") && slotOverride === null) return Outcome.unavailable();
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
  report.fill(255);
  report[0] = 18;
  for (let i = 0; i < data.length; i++) report[i + 1] = ~data[i] & 255;
  await ch.sendFeature(report);
  return Outcome.submitted();
}
async function featureControl(ch, req, model, wireless) {
  const profile = await featureQuery(ch, 18, 103, 65);
  if (!profile) return Outcome.unavailable();
  const slot = wireless ? 2 : 1;
  const active = profile[slot];
  const stage = active & 15;
  if (profile[16] < 1 || profile[16] > 6 || stage >= profile[16]) return Outcome.unavailable();
  const c = req.controlId;
  const scope = `${model.id}-${wireless ? "radio" : "usb"}-${profile[0]}`;
  if (c === "dpi-stage" || c === "dpi-stage-count" || c === "dpi-stage-remove" || inputDpiSlot(c) !== null) {
    return withScope(await featureDpi(ch, req, model, profile, stage, slot), scope);
  }
  if (c === "dpi") {
    return featureDpi(ch, req, model, profile, stage, slot);
  }
  if (c === "debounce" || c === "sensor-sleep-time" || c === "sensor-sleep-enabled") {
    return withScope(await featurePowerSetting(ch, req, profile), scope);
  }
  if (c === "polling-rate") {
    const rate = RATES4[active >>> 4];
    if (rate === void 0) return Outcome.unavailable();
    const available = featureRates(model, req.hidProductId);
    if (req.operation === "read") {
      return Outcome.value(rate, [...available], scope);
    }
    const idx = available.indexOf(req.value);
    if (idx < 0) return Outcome.unavailable();
    const usb = wireless ? 0 : idx;
    const radio = wireless ? idx : 0;
    const report = new Uint8Array(21);
    report.fill(255);
    report[0] = 17;
    report[1] = ~65 & 255;
    report[2] = ~usb & 255;
    report[3] = ~radio & 255;
    await ch.sendFeature(report);
    return Outcome.submitted(scope);
  }
  return Outcome.unavailable();
}
async function checkInputBaseline(ch, model, wireless, baseline) {
  const active = await inputQuery(ch, 2, []);
  if (!active || !bytesEqual(active, baseline)) return false;
  const dev = await readIdentity(ch, Input);
  return Boolean(
    dev && dev.wireless === wireless && dev.online && dev.mouse && dev.mouse.id === model.id
  );
}
async function inputStageTable(ch, profile) {
  const dpi = await inputQuery(ch, 3, [profile[0], 0]);
  const stage = profile[1] & 15;
  if (!dpi || dpi.length < 17 || dpi[0] !== profile[0] || dpi[1] !== 0 || dpi[2] < 1 || dpi[2] > 6 || dpi[3] !== stage || stage >= dpi[2] || dpi[4] > 1) {
    return null;
  }
  return { dpi: new Uint8Array(dpi), stage };
}
async function submitInput(ch, command, data) {
  return await inputQuery(ch, command, data) !== null ? Outcome.submitted() : Outcome.unavailable();
}
async function inputDpiControl(ch, req, model, wireless, profile, slot) {
  const table = await inputStageTable(ch, profile);
  if (!table) return Outcome.unavailable();
  const count = table.dpi[2];
  const stage = slot !== null ? slot : table.stage;
  if (stage >= count || table.dpi[4] !== 0) return Outcome.unavailable();
  const cur = dpiValue(table.dpi, 5 + stage * 2, model);
  if (cur === null) return Outcome.unavailable();
  if (!await checkInputBaseline(ch, model, wireless, profile)) return Outcome.unavailable();
  if (req.operation === "read") return Outcome.value(cur);
  const target = typeof req.value === "number" && Number.isInteger(req.value) ? req.value : null;
  if (target === null || target < 200 || target > model.maxDpi || target % 50 !== 0) {
    return Outcome.unavailable();
  }
  return submitInput(ch, 260, [profile[0], stage, 0, target & 255, target >>> 8 & 255]);
}
async function inputDpiCount(ch, req, model, wireless, profile) {
  const table = await inputStageTable(ch, profile);
  if (!table) return Outcome.unavailable();
  const count = table.dpi[2];
  const active = table.stage;
  if (!await checkInputBaseline(ch, model, wireless, profile)) return Outcome.unavailable();
  if (req.operation === "read" && req.controlId === "dpi-stage-count") return Outcome.value(count);
  if (req.operation !== "write" || table.dpi[4] !== 0) return Outcome.unavailable();
  const target = typeof req.value === "number" && Number.isInteger(req.value) ? req.value : null;
  const data = new Uint8Array(17);
  data[0] = profile[0];
  data.set(table.dpi.subarray(5, 17), 5);
  if (req.controlId === "dpi-stage-count" && count < 6 && target === count + 1) {
    const from = 5 + active * 2;
    const to = 5 + count * 2;
    if (dpiValue(data, from, model) === null) return Outcome.unavailable();
    data[to] = data[from];
    data[to + 1] = data[from + 1];
    data[3] = count + 1;
    data[4] = active;
  } else if (req.controlId === "dpi-stage-remove" && count > 1 && target === active + 1) {
    const from = 5 + (active + 1) * 2;
    const end = 5 + count * 2;
    data.copyWithin(from - 2, from, end);
    data[3] = count - 1;
    data[4] = Math.min(active, count - 2);
  } else {
    return Outcome.unavailable();
  }
  return submitInput(ch, 259, data);
}
async function inputControl(ch, req, model, wireless) {
  const rawProfile = await inputQuery(ch, 2, []);
  if (!rawProfile || rawProfile.length < 9 || rawProfile[0] > 2) return Outcome.unavailable();
  const profile = new Uint8Array(rawProfile);
  let scope = `${model.id}-${wireless ? "radio" : "usb"}-${profile[0]}`;
  const c = req.controlId;
  if (c === "dpi" || c === "dpi-reading") scope += `-${profile[1] & 15}`;
  const slot = inputDpiSlot(c);
  if (slot !== null) {
    return withScope(await inputDpiControl(ch, req, model, wireless, profile, slot), scope);
  }
  const write = req.operation === "write";
  const num = typeof req.value === "number" && Number.isInteger(req.value) ? req.value : null;
  const data = new Uint8Array(19);
  data.set(profile.subarray(0, Math.min(profile.length, data.length)), 0);
  if (c === "dpi" || c === "dpi-reading") {
    if (c === "dpi-reading" && write) return Outcome.unavailable();
    return withScope(await inputDpiControl(ch, req, model, wireless, profile, null), scope);
  }
  if (c === "dpi-stage-count" || c === "dpi-stage-remove") {
    return withScope(await inputDpiCount(ch, req, model, wireless, profile), scope);
  }
  if (c === "polling-rate" || c === "polling-rate-reading") {
    const rates = inputRates(model);
    const rSlot = wireless ? 2 : 1;
    const idx = rateIndex(profile[rSlot] >>> 4);
    if (idx === null || idx >= rates.length) return Outcome.unavailable();
    const cur = rates[idx];
    if (!write) {
      return c === "polling-rate-reading" ? Outcome.value(cur, null, scope) : Outcome.value(cur, [...rates], scope);
    }
    if (c === "polling-rate-reading") return Outcome.unavailable();
    const nextIdx = rates.indexOf(num);
    if (nextIdx < 0) return Outcome.unavailable();
    const encoded = nextIdx === 0 ? 0 : nextIdx + 1;
    data[rSlot] = data[rSlot] & 15 | encoded << 4;
  } else if (c === "dpi-stage" || c === "dpi-stage-reading") {
    const table = await inputStageTable(ch, profile);
    if (!table) return Outcome.unavailable();
    if (!write) {
      if (!await checkInputBaseline(ch, model, wireless, profile)) return Outcome.unavailable();
      if (c === "dpi-stage-reading") return Outcome.value(table.stage + 1, null, scope);
      if (table.dpi[4] !== 0) return Outcome.unavailable();
      const opts = [];
      for (let i = 1; i <= table.dpi[2]; i++) opts.push(i);
      return Outcome.value(table.stage + 1, opts, scope);
    }
    if (table.dpi[4] !== 0 || c === "dpi-stage-reading") return Outcome.unavailable();
    if (num === null || num < 1 || num > table.dpi[2]) return Outcome.unavailable();
    const stage = num - 1;
    data[1] = data[1] & 240 | stage;
    data[2] = data[2] & 240 | stage;
  } else if (c === "lod") {
    const options = inputLodOptions(model);
    if (!options) return Outcome.unavailable();
    const separate = options === INPUT_LOD_3955;
    const start = options.length === 2 ? 1 : 0;
    let index;
    if (separate) {
      const rep = await inputQuery(ch, 9, [profile[0]]);
      if (!rep || rep.length < 1) return Outcome.unavailable();
      index = rep[0];
    } else {
      index = profile[5] >>> 5 & 3;
    }
    const optIdx = index - start;
    if (optIdx < 0 || optIdx >= options.length) return Outcome.unavailable();
    if (!write) {
      if (!await checkInputBaseline(ch, model, wireless, profile)) return Outcome.unavailable();
      return Outcome.value(options[optIdx], null, scope);
    }
    const pos = options.indexOf(num);
    if (pos < 0) return Outcome.unavailable();
    const target = pos + start;
    if (separate) {
      if (!await checkInputBaseline(ch, model, wireless, profile)) return Outcome.unavailable();
      return withScope(await submitInput(ch, 265, [profile[0], target]), scope);
    }
    data[5] = data[5] & ~96 | target << 5;
  } else if ((c === "sensor-sleep-time" || c === "sensor-sleep-enabled") && profile[3] <= 20) {
    const enabled = (profile[4] & 1) === 0 && profile[3] !== 0;
    if (!write) {
      return Outcome.value(c === "sensor-sleep-time" ? profile[3] : enabled, null, scope);
    }
    if (c === "sensor-sleep-time") {
      if (num === null || num < 1 || num > 20) return Outcome.unavailable();
      data[3] = num;
      data[4] &= ~1;
    } else if (typeof req.value === "boolean") {
      if (req.value) {
        data[4] &= ~1;
        if (data[3] === 0) data[3] = 3;
      } else {
        data[4] |= 1;
      }
    } else {
      return Outcome.unavailable();
    }
  } else if (c === "debounce-left" || c === "debounce-right") {
    const idx = c === "debounce-left" ? 7 : 8;
    if (!write) {
      return profile[idx] >= 1 && profile[idx] <= 20 ? Outcome.value(profile[idx], null, scope) : Outcome.unavailable();
    }
    if (num === null || num < 1 || num > 20) return Outcome.unavailable();
    data[idx] = num;
  } else if ((c === "motion-sync" || c === "angle-snapping" || c === "ripple-control") && model.id !== "g3-v3" && model.id !== "g3-s") {
    const bit = c === "motion-sync" ? 16 : c === "angle-snapping" ? 8 : 4;
    if (!write) return Outcome.value((profile[5] & bit) !== 0, null, scope);
    if (typeof req.value !== "boolean") return Outcome.unavailable();
    data[5] = data[5] & ~bit | (req.value ? bit : 0);
  } else {
    return Outcome.unavailable();
  }
  if (!await checkInputBaseline(ch, model, wireless, profile)) return Outcome.unavailable();
  return withScope(await submitInput(ch, 258, data), scope);
}
async function dispatch(ch, req) {
  if (req.operation === "write" && (req.controlId === "connection" || req.controlId === "battery" || req.controlId === "identify" || req.controlId.endsWith("-reading"))) {
    return Outcome.unavailable();
  }
  if (req.controlId === "identify" && req.operation === "read") {
    const protocol = req.modelId === FEATURE_PROBE ? Feature : req.modelId === INPUT_PROBE ? Input : null;
    if (!protocol) return Outcome.unavailable();
    const found2 = await readIdentity(ch, protocol);
    if (!found2) return Outcome.unavailable();
    return Outcome.value(found2.mouse ? found2.mouse.id : "unknown");
  }
  const model = MODELS_BY_ID2.get(req.modelId);
  if (!model) return Outcome.unavailable();
  const found = await readIdentity(ch, model.protocol);
  if (!found || !found.mouse || found.mouse.id !== model.id) return Outcome.unavailable();
  if (req.controlId === "connection" && req.operation === "read") {
    return Outcome.value(found.online ? "\u5728\u7EBF" : "\u79BB\u7EBF");
  }
  if (!found.online) return Outcome.unavailable();
  if (req.controlId === "battery" && req.operation === "read") {
    return found.battery <= 100 ? Outcome.value(found.battery) : Outcome.unavailable();
  }
  return model.protocol === Input ? inputControl(ch, req, model, found.wireless) : featureControl(ch, req, model, found.wireless);
}

// src/protocols/qhw-keyboard.mjs
var REPORT_LENGTH2 = 32;
var DEVICE_INFO = 2304;
var BATTERY2 = 2308;
var GET_PROFILE = 517;
var SET_PROFILE2 = 779;
var GET_LIGHT = 512;
var SET_LIGHT = 771;
var MODELS4 = [
  [8227, ["k87-v3-usb", "k87-v3-24g"]],
  [8229, ["g98-v3-usb", "g98-v3-24g"]],
  [8233, ["g87-v3-usb", "g87-v3-24g"]]
];
function supports7(model) {
  return MODELS4.some(([, ids]) => ids.includes(model));
}
function xorRange(bytes, start, end) {
  let sum = 0;
  for (let i = start; i < end; i++) sum ^= bytes[i];
  return sum;
}
function createChannel(ch, seed = 0) {
  let seq = seed & 255;
  return {
    async exchange(command, payload = []) {
      const sequence = seq;
      seq = seq + 1 & 255;
      const low = command & 255;
      const high = command >>> 8 & 255;
      const flags = command === DEVICE_INFO ? 1 : 3;
      const frame = new Uint8Array(REPORT_LENGTH2);
      frame.set([77, 1, flags, payload.length, low, high, 0, sequence], 0);
      const end = 8 + payload.length;
      for (let i = 0; i < payload.length; i++) frame[8 + i] = payload[i];
      frame[end] = xorRange(frame, 2, end);
      await ch.sendOutput(frame);
      for (let attempt = 0; attempt <= 4; attempt++) {
        const reply = await ch.receiveInput(77, REPORT_LENGTH2);
        if (!reply) return null;
        if (reply[4] !== low || reply[5] !== high || reply[6] !== 0 || reply[7] !== sequence) {
          continue;
        }
        const repEnd = 8 + reply[3];
        if (repEnd >= reply.length || reply[1] !== 1 || reply[2] !== flags || xorRange(reply, 2, repEnd + 1) !== 0) {
          return null;
        }
        return reply.subarray(8, repEnd);
      }
      return null;
    },
    async submit(command, payload) {
      const rep = await this.exchange(command, payload);
      return rep && rep.length > 0 && rep[0] === 0 ? Outcome.submitted() : Outcome.unavailable();
    }
  };
}
function decodeIdentity(info) {
  if (!info || info.length < 16 || info[0] !== 55 || info[1] !== 56) return null;
  const pid = readU16LE(info, 2);
  const transport = info[10] - 1;
  if (transport < 0 || transport > 1) return null;
  const hit = MODELS4.find(([id]) => id === pid);
  return hit ? hit[1][transport] : null;
}
async function probe4(ch, req) {
  const io = createChannel(ch, req.sequenceSeed || 0);
  const info = await io.exchange(DEVICE_INFO);
  if (!info || info.length === 1 && info[0] === 255) return Outcome.unavailable();
  return Outcome.value(decodeIdentity(info) || "unknown");
}
async function run7(ch, req) {
  const io = createChannel(ch, req.sequenceSeed || 0);
  const info = await io.exchange(DEVICE_INFO);
  if (!info) return Outcome.unavailable();
  const control = req.controlId;
  if (control === "connection" && req.operation === "read") {
    if (decodeIdentity(info) === req.modelId) return Outcome.value("\u5728\u7EBF");
    if (info.length === 1 && info[0] === 255 || info.length > 10 && info[10] === 0) {
      return Outcome.value("\u79BB\u7EBF");
    }
    return Outcome.unavailable();
  }
  if (decodeIdentity(info) !== req.modelId) return Outcome.unavailable();
  if (control === "battery" && req.operation === "read") {
    const rep2 = await io.exchange(BATTERY2);
    if (!rep2 || rep2.length < 2 || rep2[1] > 100) return Outcome.unavailable();
    return Outcome.value(rep2[1]);
  }
  const index = info[14] & 3;
  const count = info[14] >>> 2 & 7;
  if (count < 1 || count > 4 || index >= count) return Outcome.unavailable();
  const profileId = info[15] >>> 2 * index & 3;
  const rep = await io.exchange(GET_PROFILE, [profileId]);
  if (!rep || rep.length !== 11 || rep[0] !== profileId) return Outcome.unavailable();
  const profile = new Uint8Array(rep);
  const write = req.operation === "write";
  const num = typeof req.value === "number" && Number.isInteger(req.value) && req.value >= 0 && req.value <= 255 ? req.value : null;
  const rateScope = `profile-${profileId}`;
  const mac = profile[3] === 1;
  const lit = (profile[9] & 16) !== 0;
  if (control === "polling-rate" && !write) {
    const hz = rateFromCode(profile[10], STANDARD_RATES);
    return hz !== null ? Outcome.value(hz, [...STANDARD_RATES], rateScope) : Outcome.unavailable();
  }
  if (control === "polling-rate" && write) {
    if (rateFromCode(profile[10], STANDARD_RATES) === null) return Outcome.unavailable();
    const code = rateCode(req.value, STANDARD_RATES);
    if (code === null) return Outcome.unavailable();
    profile[10] = code;
  } else if (control === "os-mode" && !write) {
    if (profile[3] > 1) return Outcome.unavailable();
    return Outcome.value(mac ? 2 : 0);
  } else if (control === "os-mode" && write) {
    if (num !== 0 && num !== 2) return Outcome.unavailable();
    profile[3] = num === 2 ? 1 : 0;
    if (profile[3] === 1) profile[8] = 0;
  } else if (control === "win-lock" && !write) {
    if (profile[8] > 1) return Outcome.unavailable();
    return Outcome.value(!mac && profile[8] === 1);
  } else if (control === "win-lock" && write) {
    if (mac || typeof req.value !== "boolean") return Outcome.unavailable();
    profile[8] = req.value ? 1 : 0;
  } else if (control === "sleep-time" && !write) {
    if (profile[2] > 120) return Outcome.unavailable();
    return Outcome.value((profile[1] & 2) !== 0 ? 0 : profile[2]);
  } else if (control === "sleep-time" && write) {
    if (num === 0) {
      profile[1] |= 2;
    } else if (num !== null && num >= 2 && num <= 120 && num % 2 === 0) {
      profile[1] &= ~2;
      profile[2] = num;
    } else {
      return Outcome.unavailable();
    }
  } else if (control === "lighting-mode" && !write) {
    if (!lit) return Outcome.value(0);
    const m = effectFromWire(Family.Qhw, profile[4]);
    return m !== null ? Outcome.value(m) : Outcome.unavailable();
  } else if (control === "lighting-mode" && write) {
    if (num === null) return Outcome.unavailable();
    if (num === 0) {
      profile[9] &= ~16;
    } else {
      const wire = effectToWire(Family.Qhw, num);
      if (wire === null) return Outcome.unavailable();
      profile[4] = wire;
      profile[9] |= 16;
    }
  } else if ((control === "backlight-brightness" || control === "lighting-speed") && lit) {
    const mode = effectFromWire(Family.Qhw, profile[4]);
    if (mode === null) return Outcome.unavailable();
    const isBright = control === "backlight-brightness";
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
  const submitted = await io.submit(SET_PROFILE2, profile);
  if (submitted.ok && control === "polling-rate") {
    return Outcome.submitted(rateScope);
  }
  return submitted;
}

// src/protocols/index.mjs
var IDENTIFY_CONTROL = "identify";
async function adapt(ch, req) {
  const { controlId, modelId } = req;
  if (controlId === IDENTIFY_CONTROL && modelId === "a5-receiver") {
    return probe(ch, req);
  }
  if (controlId === IDENTIFY_CONTROL && modelId === "legacy-keyboard-receiver") {
    return probe2(ch, req);
  }
  if (controlId === IDENTIFY_CONTROL && (modelId === "legacy-keyboard-usb-06" || modelId === "legacy-keyboard-usb-09")) {
    return probe3(ch, req);
  }
  if (supports4(modelId)) {
    return run4(ch, req);
  }
  if (supports5(modelId)) {
    return run5(ch, req);
  }
  if (controlId === IDENTIFY_CONTROL && modelId === "qhw-keyboard-receiver") {
    return probe4(ch, req);
  }
  if (supports6(modelId)) {
    return run6(ch, req);
  }
  if (supports7(modelId)) {
    return run7(ch, req);
  }
  if (supports3(modelId)) {
    return run3(ch, req);
  }
  if (supports(modelId)) {
    return run(ch, req);
  }
  if (supports2(modelId)) {
    return run2(ch, req);
  }
  return dispatch(ch, req);
}

// src/index.mjs
var SCAN_INTERVAL_MS = 15e3;
function sanitizeDeviceId(modelId, idx) {
  const base = modelId.toLowerCase().replace(/[^a-z0-9._-]/g, "-");
  const raw = idx > 0 ? `${base}-${idx + 1}` : base;
  return raw.slice(0, 64);
}
function coerceControlValue(ctrl, raw) {
  if (!ctrl) return raw;
  if (ctrl.kind === "switch") {
    if (typeof raw === "boolean") return raw;
    if (raw === "true" || raw === 1) return true;
    if (raw === "false" || raw === 0) return false;
    return raw;
  }
  if (ctrl.kind === "range" || ctrl.kind === "enum") {
    if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
    if (typeof raw === "string" && raw.trim() !== "") {
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.round(n);
    }
  }
  return raw;
}
var index_default = {
  async setup(ctx) {
    this._ctx = ctx;
    this._disposed = false;
    this._sequence = 1;
    this._devices = /* @__PURE__ */ new Map();
    this._pathToDeviceId = /* @__PURE__ */ new Map();
    this._openHandles = /* @__PURE__ */ new Set();
    this._queues = /* @__PURE__ */ new Map();
    ctx.onDispose(() => {
      this._disposed = true;
      for (const handle of [...this._openHandles]) {
        this._openHandles.delete(handle);
        try {
          void handle.close();
        } catch (_) {
        }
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
    this._sequence = this._sequence + 1 & 255;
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
      next.catch(() => {
      })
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
      } catch (_) {
      }
    }
  },
  async _identifyCandidate(hid, candidates) {
    if (candidates.length === 1 && !candidates[0].probe) {
      return candidates[0];
    }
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
            operation: "read",
            sequenceSeed: this._nextSeed()
          });
          if (res.ok && res.kind === "value" && typeof res.value === "string" && res.value !== "unknown") {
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
            controlId: "connection",
            operation: "read",
            sequenceSeed: this._nextSeed()
          });
          const wasOnline = Boolean(state.online);
          if (connRes.ok && connRes.value === "\u5728\u7EBF") {
            state.missedPolls = 0;
            state.online = true;
          } else if (connRes.ok && connRes.value === "\u79BB\u7EBF") {
            state.missedPolls = (state.missedPolls || 0) + 1;
            if (!wasOnline || state.missedPolls >= 2) {
              state.online = false;
              state.detailLoaded = false;
            }
          } else {
            state.missedPolls = (state.missedPolls || 0) + 1;
            if (!wasOnline || state.missedPolls >= 3) {
              state.online = false;
              state.detailLoaded = false;
            }
          }
          state.reading = false;
          if (connRes.ok && connRes.value === "\u5728\u7EBF") {
            const readList = fullRefresh ? (model.controls || []).filter(
              (c) => c.id !== "connection" && c.id !== "dpi-stage-remove"
            ) : (model.controls || []).filter((c) => c.id === "battery");
            let lastPaceRpc = ch.getRpcCount();
            for (const ctrl of readList) {
              if (this._disposed) break;
              const stageMatch = /^dpi-stage-([1-6])$/.exec(ctrl.id);
              if (stageMatch) {
                const count = state.values["dpi-stage-count"];
                if (typeof count === "number" && Number(stageMatch[1]) > count) {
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
                  operation: "read",
                  sequenceSeed: this._nextSeed()
                });
                if (res.ok && res.kind === "value") {
                  state.values[ctrl.id] = res.value;
                  if (ctrl.id === "sleep-time" && typeof res.value === "number" && res.value > 0) {
                    state.lastSleepTime = res.value;
                  }
                  if (Array.isArray(res.options) && res.options.length > 0) {
                    state.dynamicOptions[ctrl.id] = res.options;
                  }
                }
              } catch (ctrlErr) {
                if (ctrlErr && ctrlErr.code === "RATE_LIMITED") {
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
        if (!(err && err.code === "RATE_LIMITED")) {
          state.missedPolls = (state.missedPolls || 0) + 1;
          if (!state.online || state.missedPolls >= 3) {
            state.online = false;
            state.detailLoaded = false;
          }
        }
        this._ctx.log.debug(`MCHOSE \u8BBE\u5907 ${model.id} \u8F6E\u8BE2\u5931\u8D25\uFF1A${err?.message || err}`);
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
      hids = await this._ctx.hid.enumerate() || [];
    } catch (err) {
      this._ctx.log.warn(`HID \u679A\u4E3E\u5931\u8D25\uFF1A${err?.message || err}`);
      return;
    }
    const activePaths = /* @__PURE__ */ new Set();
    const seenModelCounts = /* @__PURE__ */ new Map();
    for (const hid of hids) {
      if (this._disposed) return;
      const candidates = matchModelsForHid(hid);
      if (!candidates.length) continue;
      activePaths.add(hid.path);
      const existingId = this._pathToDeviceId.get(hid.path);
      if (existingId && this._devices.has(existingId)) {
        const entry2 = this._devices.get(existingId);
        await this._pollDevice(entry2, false);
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
        dynamicOptions: {}
      };
      const descriptor = buildDeviceDescriptor(deviceId, model);
      this._ctx.devices.register(descriptor);
      this._ctx.devices.publishState(deviceId, buildPublishPayload(model, state));
      const entry = { deviceId, model, hid, state };
      const staggerMs = 600 + this._devices.size * 1e3;
      this._devices.set(deviceId, entry);
      this._pathToDeviceId.set(hid.path, deviceId);
      await this._pollDevice(entry, false);
      if (!this._disposed && entry.state.online && !entry.state.detailLoaded && !entry.state.detailLoading) {
        this._ctx.scheduler.setTimeout(() => {
          if (!this._disposed && this._devices.get(deviceId) === entry && entry.state.online && !entry.state.detailLoaded && !entry.state.detailLoading) {
            entry.state.detailLoading = true;
            void this._pollDevice(entry, true);
          }
        }, staggerMs);
      }
    }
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
    if (!entry) throw new Error("\u8BBE\u5907\u672A\u8FDE\u63A5\u3002");
    const { model, hid, state } = entry;
    const ctrl = (model.controls || []).find((c) => c.id === controlId);
    const value = coerceControlValue(ctrl, rawValue);
    return this._enqueue(deviceId, async () => {
      if (this._disposed || !this._devices.has(deviceId)) return;
      const prevValues = { ...state.values };
      if (controlId !== "dpi-stage-remove") {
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
            operation: "write",
            value,
            sequenceSeed: this._nextSeed()
          });
          ok = Boolean(res && res.ok);
          if (ok) {
            const confirmList = [controlId];
            if (controlId === "dpi-stage" || controlId === "dpi-stage-count" || controlId === "dpi-stage-remove") {
              confirmList.push("dpi", "dpi-stage", "dpi-stage-count", "dpi-stage-1", "dpi-stage-2", "dpi-stage-3", "dpi-stage-4", "dpi-stage-5", "dpi-stage-6");
            } else if (controlId === "dpi") {
              const curStage = state.values["dpi-stage"];
              if (typeof curStage === "number") confirmList.push(`dpi-stage-${curStage}`);
            } else if (controlId === "os-mode") {
              confirmList.push("win-lock");
            } else if (controlId === "lighting-mode" || controlId === "dpi-light-mode") {
              confirmList.push("backlight-brightness", "lighting-speed", "dpi-light-brightness", "dpi-light-speed");
            } else if (controlId === "sensor-sleep-enabled") {
              confirmList.push("sensor-sleep-time");
            }
            const seen = /* @__PURE__ */ new Set();
            for (const cid of confirmList) {
              if (seen.has(cid) || cid === "dpi-stage-remove") continue;
              seen.add(cid);
              if (!(model.controls || []).some((c) => c.id === cid)) continue;
              const r = await adapt(ch, {
                modelId: model.id,
                hidProductId: hid.productId,
                controlId: cid,
                operation: "read",
                sequenceSeed: this._nextSeed()
              });
              if (r.ok && r.kind === "value") {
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
        state.values = prevValues;
      }
      if (!this._disposed && this._devices.has(deviceId)) {
        this._ctx.devices.publishState(deviceId, buildPublishPayload(model, state));
      }
      if (!ok) {
        throw new Error(`\u5199\u5165 ${controlId} \u5931\u8D25`);
      }
    });
  },
  async renderDetail(deviceId) {
    const entry = this._devices.get(deviceId);
    if (!entry) return [];
    if (entry.state.online && !entry.state.detailLoaded && !entry.state.detailLoading) {
      entry.state.detailLoading = true;
      void this._pollDevice(entry, true);
    }
    return renderDeviceBlocks(entry.model, entry.state);
  },
  async onCardAction({ deviceId, action, value }) {
    if (action === "setControl" && value && typeof value === "object") {
      return this._writeControl(deviceId, String(value.controlId || ""), value.value);
    }
    if (action.startsWith("set:")) {
      const cid = action.slice(4);
      const val = value && typeof value === "object" && "value" in value ? value.value : value;
      return this._writeControl(deviceId, cid, val);
    }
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
    if (action === "stage:add" || value === "__stage_add__") {
      const stageCfg = entry.model.view && entry.model.view.stages;
      const curCount = stageCfg && stageCfg.count ? entry.state.values[stageCfg.count] : null;
      if (typeof curCount === "number" && curCount < 6) {
        return this._writeControl(deviceId, stageCfg.count, curCount + 1);
      }
      return;
    }
    if (action === "stage:remove" || value === "__stage_remove__") {
      const stageCfg = entry.model.view && entry.model.view.stages;
      const curStage = stageCfg && stageCfg.active ? entry.state.values[stageCfg.active] : null;
      if (typeof curStage === "number" && stageCfg.remove) {
        return this._writeControl(deviceId, stageCfg.remove, curStage);
      }
      return;
    }
    if (action.startsWith("set-scaled:")) {
      const parts = action.split(":");
      const scale = Number(parts[1]);
      const cid = parts.slice(2).join(":");
      const num = typeof value === "number" ? value : Number(value);
      if (Number.isFinite(scale) && scale > 0 && Number.isFinite(num)) {
        return this._writeControl(deviceId, cid, Math.round(num / scale));
      }
      return;
    }
    if (action.startsWith("set-enum-index:")) {
      const cid = action.slice("set-enum-index:".length);
      const ctrl = (entry.model.controls || []).find((c) => c.id === cid);
      const dyn = entry.state.dynamicOptions[cid];
      const base = ctrl?.options || [];
      const opts = Array.isArray(dyn) && dyn.length > 0 ? dyn.map((v) => base.find((o) => o.value === v) || { value: v }) : base;
      const idx = Math.round(Number(value));
      if (idx >= 0 && idx < opts.length) {
        return this._writeControl(deviceId, cid, opts[idx].value);
      }
      return;
    }
    if (action.startsWith("set-sleep-off:")) {
      const cid = action.slice("set-sleep-off:".length);
      const checked = Boolean(value);
      if (checked) {
        const cur = entry.state.values[cid];
        if (typeof cur === "number" && cur > 0) entry.state.lastSleepTime = cur;
        return this._writeControl(deviceId, cid, 0);
      }
      const restore = typeof entry.state.lastSleepTime === "number" && entry.state.lastSleepTime > 0 ? entry.state.lastSleepTime : 2;
      return this._writeControl(deviceId, cid, restore);
    }
    if (action.startsWith("set:")) {
      const cid = action.slice(4);
      if (cid === "sleep-time" && Number(value) > 0) {
        entry.state.lastSleepTime = Math.round(Number(value));
      }
      return this._writeControl(deviceId, cid, value);
    }
  }
};
export {
  index_default as default
};
