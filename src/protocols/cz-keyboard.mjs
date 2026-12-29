/**
 * Shared CZ firmware family lighting-effect and polling-rate tables (GLW & QHW keyboards).
 * 1:1 port of `cz_keyboard.rs`.
 */

const EFFECTS = [
  [3, 8],   // 1: Steady
  [4, 5],   // 2: Breathing
  [1, 6],   // 3: Rainbow
  [6, 1],   // 4: Horizontal wave
  [2, 9],   // 5: Linear gradient
  [7, 2],   // 6: Vertical wave
  [8, 3],   // 7: Center spread
  [9, 4],   // 8: Stars
  [5, 7],   // 9: Disco
  [10, 12], // 10: Center swirl
  [11, 10], // 11: Bottom-up
  [12, 11], // 12: Bounce
  [13, 19], // 13: Reactive ripple
  [14, 18], // 14: Steady ripple
  [15, 20], // 15: Reactive shadow
  [16, 21], // 16: Reactive fireworks
  [17, 22], // 17: Reactive beam
  [18, 13], // 18: Diagonal flow
  [19, 14], // 19: Laser rain
  [20, 15], // 20: Sparkling dots
  [21, 16], // 21: Fireworks
  [22, 17], // 22: Triangular bounce
];

export const Family = Object.freeze({
  Glw: 0,
  Qhw: 1,
});

export function effectFromWire(family, wire) {
  for (let i = 0; i < EFFECTS.length; i++) {
    if (EFFECTS[i][family] === wire) return i + 1;
  }
  return null;
}

export function effectToWire(family, value) {
  const idx = value - 1;
  if (!Number.isInteger(idx) || idx < 0 || idx >= EFFECTS.length) return null;
  return EFFECTS[idx][family];
}

export function adjustableSpeed(effect) {
  return effect !== 1 && effect !== 5;
}

export const STANDARD_RATES = [1000, 2000, 4000, 8000];

export function rateFromCode(code, rates) {
  if (code > 4) return null;
  const idx = 4 - code;
  return idx >= 0 && idx < rates.length ? rates[idx] : null;
}

export function rateCode(hz, rates) {
  const idx = rates.indexOf(hz);
  return idx >= 0 ? 4 - idx : null;
}
