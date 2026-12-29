/**
 * Unified MCHOSE HUB protocol router dispatching across all 9 hardware protocol families.
 * 1:1 port of `mchose-hub/src/lib.rs`.
 */
import * as a5 from './a5.mjs';
import * as byWired from './by-wired.mjs';
import * as g3V2 from './g3-v2.mjs';
import * as g7Max from './g7-max.mjs';
import * as g87 from './g87.mjs';
import * as glwKeyboard from './glw-keyboard.mjs';
import * as hubMouse from './hub-mouse.mjs';
import * as qhwKeyboard from './qhw-keyboard.mjs';

export const IDENTIFY_CONTROL = 'identify';

/**
 * Runs a single MCHOSE protocol request against an async `HidChannel`.
 *
 * @param {object} ch - Normalized HID channel (`sendOutput`, `receiveInput`, `sendFeature`, `getFeature`)
 * @param {{ modelId: string, hidProductId?: number|null, controlId: string, operation: 'read'|'write', sequenceSeed?: number, value?: any }} req
 */
export async function adapt(ch, req) {
  const { controlId, modelId } = req;
  if (controlId === IDENTIFY_CONTROL && modelId === 'a5-receiver') {
    return a5.probe(ch, req);
  }
  if (controlId === IDENTIFY_CONTROL && modelId === 'legacy-keyboard-receiver') {
    return g87.probe(ch, req);
  }
  if (
    controlId === IDENTIFY_CONTROL &&
    (modelId === 'legacy-keyboard-usb-06' || modelId === 'legacy-keyboard-usb-09')
  ) {
    return byWired.probe(ch, req);
  }
  if (g3V2.supports(modelId)) {
    return g3V2.run(ch, req);
  }
  if (g7Max.supports(modelId)) {
    return g7Max.run(ch, req);
  }
  if (controlId === IDENTIFY_CONTROL && modelId === 'qhw-keyboard-receiver') {
    return qhwKeyboard.probe(ch, req);
  }
  if (glwKeyboard.supports(modelId)) {
    return glwKeyboard.run(ch, req);
  }
  if (qhwKeyboard.supports(modelId)) {
    return qhwKeyboard.run(ch, req);
  }
  if (byWired.supports(modelId)) {
    return byWired.run(ch, req);
  }
  if (a5.supports(modelId)) {
    return a5.run(ch, req);
  }
  if (g87.supports(modelId)) {
    return g87.run(ch, req);
  }
  return hubMouse.dispatch(ch, req);
}
