"use strict";
// Optional raw signed little-endian PCM, mono, 48 kHz. Only counts leave this process.
const fs = require("node:fs");
const P = require("../web/core.js");
const [l, r] = require("../web/demo.js")();
const buffer = fs.readFileSync(process.argv[2]);
const count = Math.min(2_880_000, Math.floor(buffer.length / 2));
const left = new Float32Array(count),
  right = new Float32Array(count);
const voice = new Float32Array(count);
let energy = 0;
for (let i = 0; i < count; i++) {
  const x = buffer.readInt16LE(i * 2) / 32768;
  voice[i] = x;
  energy += x * x;
  const bed = i % l.length;
  left[i] = x + 0.35 * l[bed];
  right[i] = -x + 0.35 * r[bed];
}
const a = P.analyze(left, right);
for (const loss of [6, 9, 12, 18]) {
  const d = P.detect(a, loss, -60);
  const out = P.render(
    a,
    d,
    d.list.map((v) => v.id),
  );
  let dot = 0,
    power = 0,
    error = 0;
  const inv = Math.SQRT1_2;
  for (let i = 0; i < count; i++) {
    dot += voice[i] * out.patch[i];
    power += out.patch[i] ** 2;
    error += (voice[i] * inv - out.patch[i]) ** 2;
  }
  console.log({
    loss,
    regions: d.list.length,
    skipped: d.omitted,
    energy_ratio: power / energy,
    correlation: dot / Math.sqrt(power * energy),
    target_snr: P.db((0.5 * energy) / error),
    outside: out.outside,
  });
}
