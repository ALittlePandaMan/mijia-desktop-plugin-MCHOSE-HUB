/**
 * Plugin API v3 DeviceCapabilityDescriptor & BlockNode detail renderer for MCHOSE HUB.
 *
 * Maps all 145 MCHOSE mouse/keyboard models' controls & v2 `view` layouts onto
 * native MiJia Desktop `BlockNode` trees (`header`, `section`, `stepper`, `mode-card`,
 * `slider`, `brightness`, `switches`, `dropdown`, `readings`, `action-footer`) while
 * keeping card snapshots, desktop widgets, detail pages, and MCP on one source of truth.
 */

export function propKeyForControl(controlId) {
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
  if (val === null || val === undefined) return '—';
  const opt = (control.options || []).find((o) => o.value === val);
  return opt ? opt.label : String(val);
}

function ruleDisabled(view, values, controlId) {
  const rules = view && view.rules ? view.rules : null;
  if (!rules || !rules[controlId]) return false;
  const rule = rules[controlId];
  const srcVal = values[rule.source];
  if (srcVal === null || srcVal === undefined) return true;
  return Array.isArray(rule.allowed) && !rule.allowed.includes(srcVal);
}

/**
 * Builds the Plugin API v3 `DeviceCapabilityDescriptor` for a discovered MCHOSE device.
 * Exposes all readable/writable controls under a unified single source of truth (Card + Detail + MCP).
 */
export function buildDeviceDescriptor(deviceId, model) {
  const controls = model.controls || [];
  const ctrlMap = new Map(controls.map((c) => [c.id, c]));
  const properties = {
    connectionText: {
      label: '连接状态',
      valueType: 'string',
      readable: true,
      writable: false,
    },
  };

  for (const ctrl of controls) {
    if (ctrl.id === 'connection') continue;
    const key = propKeyForControl(ctrl.id);
    if (ctrl.kind === 'reading') {
      const isBattery = ctrl.id === 'battery';
      properties[key] = {
        label: ctrl.label,
        valueType: isBattery || ctrl.unit === 'Hz' ? 'integer' : 'string',
        unit: isBattery ? '%' : ctrl.unit,
        readable: true,
        writable: false,
      };
    } else if (ctrl.kind === 'switch') {
      properties[key] = {
        label: ctrl.label,
        valueType: 'boolean',
        readable: true,
        writable: true,
        riskTier: 'L1',
      };
    } else if (ctrl.kind === 'enum') {
      properties[key] = {
        label: ctrl.label,
        valueType: 'enum',
        enumValues: (ctrl.options || []).map((o) => ({ value: o.value, label: o.label })),
        readable: true,
        writable: true,
        riskTier: 'L1',
      };
    } else if (ctrl.kind === 'range') {
      const b = rangeBounds(ctrl);
      properties[key] = {
        label: ctrl.label,
        valueType: 'integer',
        unit: ctrl.unit,
        min: b.min,
        max: b.max,
        step: b.step,
        readable: true,
        writable: ctrl.id !== 'dpi-stage-remove',
        riskTier: 'L1',
      };
    }
  }

  // Build concise card subtitle: `在线 | 85%` (or `在线 | 85% | 1600 DPI` when DPI is present)
  const subtitle = [{ prop: 'connectionText', fallback: '离线' }];
  if (ctrlMap.has('battery')) {
    subtitle.push({ prop: 'battery', suffix: '%', fallback: '—' });
  }
  if (ctrlMap.has('dpi')) {
    subtitle.push({ prop: 'dpi', suffix: ' DPI', fallback: '—' });
  } else if (ctrlMap.has('polling-rate')) {
    subtitle.push({ prop: 'pollingRate', fallback: '—' });
  } else if (ctrlMap.has('polling-rate-reading')) {
    subtitle.push({ prop: 'pollingRateReading', suffix: ' Hz', fallback: '—' });
  }

  // Dedicated large card presentation (shared between Home grid and Windows desktop widget)
  let largePresentation;
  if (ctrlMap.has('dpi')) {
    const b = rangeBounds(ctrlMap.get('dpi'));
    largePresentation = {
      kind: 'stepper',
      prop: 'dpi',
      action: 'set:dpi',
      label: 'DPI',
      unit: 'DPI',
      min: b.min,
      max: b.max,
      step: 100,
    };
  } else {
    const readingProps = [];
    if (ctrlMap.has('battery')) readingProps.push('battery');
    if (ctrlMap.has('polling-rate')) readingProps.push('pollingRate');
    else if (ctrlMap.has('polling-rate-reading')) readingProps.push('pollingRateReading');
    if (ctrlMap.has('lighting-mode')) readingProps.push('lightingMode');
    if (readingProps.length >= 2) {
      largePresentation = {
        kind: 'readings',
        readingProps,
      };
    }
  }

  const actions = {
    setControl: {
      label: '调节外设参数',
      description: '写入指定的迈从外设控制项（如 DPI、回报率、灯效、开关等）',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          controlId: { type: 'string', minLength: 1, maxLength: 64 },
          value: {},
        },
        required: ['controlId', 'value'],
      },
      riskTier: 'L1',
      idempotent: true,
    },
  };
  if (ctrlMap.has('dpi')) {
    const b = rangeBounds(ctrlMap.get('dpi'));
    actions['set:dpi'] = {
      label: '调节 DPI',
      description: '设置鼠标当前挡位 DPI',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          value: { type: 'integer', minimum: b.min, maximum: b.max },
        },
        required: ['value'],
      },
      riskTier: 'L1',
      idempotent: true,
    };
  }

  return {
    deviceId,
    name: model.name,
    category: 'peripheral',
    riskTier: 'L1',
    properties,
    actions,
    card: {
      artwork: model.image || 'assets/icon.png',
      subtitle,
      largePresentation,
    },
  };
}

/**
 * Converts a live device state snapshot into a `PublishStatePayload` for `ctx.devices.publishState`.
 */
export function buildPublishPayload(model, state) {
  const online = state.online;
  const props = {
    connectionText: online ? '在线' : '离线',
  };
  for (const ctrl of model.controls || []) {
    if (ctrl.id === 'connection') continue;
    const key = propKeyForControl(ctrl.id);
    if (Object.prototype.hasOwnProperty.call(state.values, ctrl.id)) {
      props[key] = state.values[ctrl.id];
    }
  }
  return {
    connection: state.reading ? 'reading' : online ? 'connected' : 'disconnected',
    properties: props,
    cardOverride: {
      active: online,
      artwork: model.image || 'assets/icon.png',
    },
  };
}

function controlOptions(ctrl, state) {
  const dyn = state.dynamicOptions[ctrl.id];
  const base = ctrl.options || [];
  if (Array.isArray(dyn) && dyn.length > 0) {
    return dyn.map((v) => {
      const match = base.find((o) => o.value === v);
      return match || { value: v, label: ctrl.id === 'polling-rate' ? `${v} Hz` : `第 ${v} 挡` };
    });
  }
  return base;
}

/**
 * Renders the native MiJia `BlockNode[]` detail tree faithful to the model's `view.sections`.
 */
export function renderDeviceBlocks(model, state) {
  const controls = model.controls || [];
  const ctrlMap = new Map(controls.map((c) => [c.id, c]));
  const view = model.view || {};
  const online = Boolean(state.online);
  const values = state.values || {};
  const status = [];
  if (ctrlMap.has('battery')) {
    const bat = values.battery;
    status.push({
      label: '电量',
      value: typeof bat === 'number' ? `${bat}%` : '—',
      icon: 'battery',
    });
  }

  const blocks = [
    {
      type: 'header',
      blockId: 'mchose-header',
      title: model.name,
      artwork: model.image || 'assets/icon.png',
      badge: model.deviceType === 'keyboard' ? '键盘' : undefined,
      connection: {
        label: online ? '已连接' : '设备未连接',
        online,
      },
      status: status.length ? status : undefined,
    },
  ];

  const sections = Array.isArray(view.sections) ? view.sections : [];
  let blockSeq = 0;

  if (!sections.length) {
    // Fallback for read-only devices (e.g. G7 MAX)
    const items = [];
    if (ctrlMap.has('battery')) {
      items.push({
        id: 'battery',
        label: '电量',
        value: typeof values.battery === 'number' ? String(values.battery) : '—',
        unit: '%',
      });
    }
    if (items.length) {
      blocks.push({
        type: 'readings',
        blockId: 'mchose-readings',
        title: '设备状态',
        items,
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
      if (kind === 'hidden' || !ids.length) continue;

      if (kind === 'stepper') {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const b = rangeBounds(ctrl);
        const raw = values[cid];
        secBlocks.push({
          type: 'stepper',
          blockId: `blk-${cid}-${blockSeq++}`,
          title: ctrl.label,
          prop: propKeyForControl(cid),
          value: typeof raw === 'number' ? raw : null,
          min: b.min,
          max: b.max,
          step: item.quickStep || b.step || 50,
          unit: ctrl.unit || undefined,
          disabled: !online || ruleDisabled(view, values, cid),
          action: `set:${cid}`,
        });
      } else if (kind === 'stages') {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const opts = controlOptions(ctrl, state);
        const stageVal = values[cid];
        const stageCfg = view.stages || null;
        const count =
          stageCfg && stageCfg.count && typeof values[stageCfg.count] === 'number'
            ? values[stageCfg.count]
            : opts.length;
        const visibleOpts =
          typeof count === 'number' ? opts.filter((o) => Number(o.value) <= count) : opts;
        const stageUnit = stageCfg && ctrlMap.get(stageCfg.value)?.unit;
        const stageOptions = visibleOpts.map((o) => {
          const slotCid = stageCfg && stageCfg.slots ? stageCfg.slots[Number(o.value) - 1] : null;
          const slotDpi = slotCid ? values[slotCid] : null;
          return {
            value: o.value,
            label:
              typeof slotDpi === 'number'
                ? `${slotDpi.toLocaleString('zh-CN')}${stageUnit ? ` ${stageUnit}` : ''}`
                : '—',
            icon: `digit:${o.value}`,
          };
        });
        if (stageCfg && stageCfg.count && stageCfg.remove) {
          stageOptions.push(
            {
              value: '__stage_add__',
              label: '添加当前挡位',
              icon: 'plus',
              disabled: !online || typeof count !== 'number' || count >= 6,
            },
            {
              value: '__stage_remove__',
              label: '删除当前挡位',
              icon: 'minus',
              disabled: !online || typeof count !== 'number' || count <= 1 || typeof stageVal !== 'number',
            }
          );
        }
        secBlocks.push({
          type: 'mode-card',
          blockId: `blk-${cid}-${blockSeq++}`,
          title: ctrl.label,
          subtitle: typeof stageVal === 'number' ? `第 ${stageVal} 挡` : '—',
          prop: propKeyForControl(cid),
          selected: stageVal ?? null,
          options: stageOptions,
          variant: 'icons',
          disabled: !online,
          action: `set:${cid}`,
        });
      } else if (kind === 'rate') {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const opts = controlOptions(ctrl, state);
        const ranked = (ctrl.options || []).map((o) => Number(o.value)).sort((a, b) => a - b);
        secBlocks.push({
          type: 'mode-card',
          blockId: `blk-${cid}-${blockSeq++}`,
          title: ctrl.label,
          subtitle: formatEnumLabel(ctrl, values[cid]),
          prop: propKeyForControl(cid),
          selected: values[cid] ?? null,
          options: opts.map((o) => {
            const idx = ranked.indexOf(Number(o.value));
            const strength =
              ranked.length <= 1 || idx < 0
                ? 4
                : 1 + Math.round((3 * idx) / (ranked.length - 1));
            return { value: o.value, label: o.label, icon: `rate-bars:${strength}` };
          }),
          variant: 'icons',
          disabled: !online || ruleDisabled(view, values, cid),
          action: `set:${cid}`,
        });
      } else if (kind === 'choices') {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const opts = controlOptions(ctrl, state);
        const disabled = !online || ruleDisabled(view, values, cid);
        if (opts.length > 6) {
          secBlocks.push({
            type: 'dropdown',
            blockId: `blk-${cid}-${blockSeq++}`,
            title: ctrl.label,
            prop: propKeyForControl(cid),
            selected:
              values[cid] !== undefined && values[cid] !== null ? String(values[cid]) : null,
            options: opts.map((o) => ({ value: String(o.value), label: o.label })),
            disabled,
            action: `set:${cid}`,
          });
        } else {
          secBlocks.push({
            type: 'mode-card',
            blockId: `blk-${cid}-${blockSeq++}`,
            title: ctrl.label,
            subtitle: formatEnumLabel(ctrl, values[cid]),
            prop: propKeyForControl(cid),
            selected: values[cid] ?? null,
            options: opts.map((o) => {
              const iconMap = item.icons || {};
              const icon = iconMap[String(o.value)] || iconMap['*'] || undefined;
              return { value: o.value, label: o.label, icon };
            }),
            variant: item.segments ? 'segments' : 'icons',
            disabled,
            action: `set:${cid}`,
          });
        }
      } else if (kind === 'brightness') {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const b = rangeBounds(ctrl);
        const raw = values[cid];
        const disabled = !online || ruleDisabled(view, values, cid);
        const scale = typeof item.scale === 'number' && item.scale > 1 ? item.scale : 1;
        if ((b.max * scale === 100 && b.min * scale <= 25) || (b.max === 100 && b.min <= 25)) {
          secBlocks.push({
            type: 'brightness',
            blockId: `blk-${cid}-${blockSeq++}`,
            title: ctrl.label,
            prop: propKeyForControl(cid),
            value: typeof raw === 'number' ? raw * scale : null,
            min: b.min * scale,
            max: b.max * scale,
            step: (b.step || 1) * scale,
            disabled,
            action: scale > 1 ? `set-scaled:${scale}:${cid}` : `set:${cid}`,
          });
        } else {
          secBlocks.push({
            type: 'slider',
            blockId: `blk-${cid}-${blockSeq++}`,
            title: ctrl.label,
            prop: propKeyForControl(cid),
            value: typeof raw === 'number' ? raw : null,
            min: b.min,
            max: b.max,
            step: b.step || 1,
            unit:
              ctrl.unit ||
              (item.scale ? '挡' : item.suffix ? item.suffix.trim() : undefined) ||
              undefined,
            disabled,
            action: `set:${cid}`,
          });
        }
      } else if (kind === 'range' || kind === 'discrete') {
        const cid = ids[0];
        const ctrl = ctrlMap.get(cid);
        if (!ctrl) continue;
        const b = rangeBounds(ctrl);
        const raw = values[cid];
        const disabled = !online || ruleDisabled(view, values, cid);
        secBlocks.push({
          type: 'slider',
          blockId: `blk-${cid}-${blockSeq++}`,
          title: ctrl.label,
          prop: propKeyForControl(cid),
          value: typeof raw === 'number' ? raw : null,
          min: b.min,
          max: b.max,
          step: b.step || 1,
          unit: ctrl.unit || (item.suffix ? item.suffix.trim() : undefined) || undefined,
          disabled,
          action: `set:${cid}`,
        });
      } else if (kind === 'sleep') {
        const timeCid = ids[0];
        const toggleCid = ids.length > 1 ? ids[1] : null;
        const timeCtrl = ctrlMap.get(timeCid);
        const toggleCtrl = toggleCid ? ctrlMap.get(toggleCid) : null;
        const sleepEnabled = toggleCtrl ? Boolean(values[toggleCid]) : true;
        if (toggleCtrl) {
          secBlocks.push({
            type: 'switches',
            blockId: `blk-${toggleCid}-${blockSeq++}`,
            items: [
              {
                id: toggleCid,
                label: toggleCtrl.label,
                prop: propKeyForControl(toggleCid),
                checked: sleepEnabled,
                disabled: !online,
                action: `set:${toggleCid}`,
              },
            ],
          });
        }
        if (timeCtrl) {
          const disabled = !online || !sleepEnabled || ruleDisabled(view, values, timeCid);
          if (timeCtrl.kind === 'enum') {
            secBlocks.push({
              type: 'dropdown',
              blockId: `blk-${timeCid}-${blockSeq++}`,
              title: timeCtrl.label,
              prop: propKeyForControl(timeCid),
              selected:
                values[timeCid] !== undefined && values[timeCid] !== null
                  ? String(values[timeCid])
                  : null,
              options: (timeCtrl.options || []).map((o) => ({ value: String(o.value), label: o.label })),
              disabled,
              action: `set:${timeCid}`,
            });
          } else {
            const b = rangeBounds(timeCtrl);
            const raw = values[timeCid];
            secBlocks.push({
              type: 'slider',
              blockId: `blk-${timeCid}-${blockSeq++}`,
              title: timeCtrl.label,
              prop: propKeyForControl(timeCid),
              value: typeof raw === 'number' ? raw : null,
              min: b.min,
              max: b.max,
              step: b.step || 1,
              unit: timeCtrl.unit || '分钟',
              disabled,
              action: `set:${timeCid}`,
            });
          }
        }
      } else if (kind === 'switches') {
        const switchItems = [];
        for (const cid of ids) {
          const ctrl = ctrlMap.get(cid);
          if (!ctrl) continue;
          const osMacBlocked = cid === 'win-lock' && values['os-mode'] === 2;
          switchItems.push({
            id: cid,
            label: ctrl.label,
            prop: propKeyForControl(cid),
            checked: Boolean(values[cid]),
            disabled: !online || osMacBlocked || ruleDisabled(view, values, cid),
            action: `set:${cid}`,
          });
        }
        if (switchItems.length) {
          secBlocks.push({
            type: 'switches',
            blockId: `blk-sw-${sIdx}-${blockSeq++}`,
            items: switchItems,
          });
        }
      } else if (kind === 'control') {
        const readingItems = [];
        for (const cid of ids) {
          const ctrl = ctrlMap.get(cid);
          if (!ctrl) continue;
          const raw = values[cid];
          const text =
            ctrl.kind === 'enum'
              ? formatEnumLabel(ctrl, raw)
              : raw !== null && raw !== undefined
                ? String(raw)
                : '—';
          readingItems.push({
            id: cid,
            label: ctrl.label,
            value: text,
            unit: ctrl.unit || undefined,
          });
        }
        if (readingItems.length) {
          secBlocks.push({
            type: 'readings',
            blockId: `blk-read-${sIdx}-${blockSeq++}`,
            items: readingItems,
          });
        }
      }
    }

    if (secBlocks.length) {
      if (sec.title) {
        blocks.push({
          type: 'section',
          blockId: `sec-${sIdx}`,
          title: sec.title,
        });
      }
      for (const b of secBlocks) blocks.push(b);
    }
  }

  return blocks;
}
