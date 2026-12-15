"use strict";
// An original 12-second stereo test loop. Five short parts have opposite polarity.
function example() {
  const rate = 48000,
    L = new Float32Array(rate * 12),
    R = new Float32Array(rate * 12);
  const tau = 2 * Math.PI;
  function note(t0, duration, hz, amplitude, pan = 0, polarity = 1, decay = 1.8) {
    const start = Math.round(rate * t0),
      length = Math.round(rate * duration);
    for (let i = 0; i < length && i + start < L.length; i++) {
      const t = i / rate,
        x = t / duration;
      const env = Math.min(1, t * 83, (1 - x) * 18) * Math.exp(-x * decay);
      const y = amplitude * Math.sin(tau * hz * t) * env;
      L[start + i] += y * (1 - pan);
      R[start + i] += y * (1 + pan) * polarity;
    }
  }
  const chords = [
    [220, 277.183, 329.628],
    [196, 246.942, 293.665],
    [174.614, 220, 261.626],
    [164.814, 207.652, 246.942],
  ];
  for (let i = 0; i < 8; i++) {
    const [root, third, fifth] = chords[i % 4];
    note(1.5 * i, 1.43, root / 2, 0.125, 0, 1, 1.2);
    for (const [n, h] of [root, third, fifth, third].entries()) {
      note(1.5 * i + 0.375 * n, 0.48, h, 0.09, ((n % 2) - 0.5) * 0.42);
      note(1.5 * i + 0.375 * n, 0.36, h * 2, 0.013, ((n % 2) - 0.5) * 0.34);
    }
  }
  for (const t of [1.1, 5.6, 9.4]) note(t, 1.15, 880, 0.135, 0, -1, 1.45);
  for (const t of [3.3, 7.5]) note(t, 0.95, 1567.98, 0.09, 0.095, -1, 1.6);
  return [L, R];
}
if (typeof module !== "undefined") module.exports = example;
