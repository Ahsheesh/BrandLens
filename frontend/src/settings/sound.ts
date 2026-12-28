// Soft glass notes when a check finishes. Off until someone turns them on in Settings.
import { readFlag, writeFlag } from "./persisted";

const KEY = "bv.sound";
export const soundOn = () => readFlag(KEY, false);
export const setSound = (on: boolean) => writeFlag(KEY, on);

/** Three quiet sine partials, a rising chord: played only when sound is on. */
export function chime(force = false) {
  if (!force && !soundOn()) return;
  const Ctx = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const at = ctx.currentTime + 0.02;
  [660, 988, 1319].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at + i * 0.09);
    gain.gain.exponentialRampToValueAtTime(0.07, at + i * 0.09 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + i * 0.09 + 1.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at + i * 0.09);
    osc.stop(at + i * 0.09 + 1.2);
  });
  setTimeout(() => void ctx.close(), 1800);
}
