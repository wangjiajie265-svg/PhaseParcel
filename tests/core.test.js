"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const P = require("../web/core.js");
const example = require("../web/demo.js");
test("FFT round trip and contiguous non-DC bands", () => {
  const x = Float64Array.from({ length: P.N }, (_, n) => Math.sin(n * 0.7854) + 0.1 * Math.cos(n * 0.0831));
  const y = Float64Array.from(x, (v) => v * 0.37),
    orig = x.slice();
  P.fft(x, y);
  P.fft(x, y, true);
  for (let i = 0; i < P.N; i++) {
    assert.ok(Math.abs(x[i] - orig[i]) < 1e-10);
    assert.ok(Math.abs(y[i] - orig[i] * 0.37) < 1e-10);
  }
  assert.equal(P.low(0), 1);
  for (let i = 0; i < P.NB; i++) {
    assert.ok(P.high(i) > P.low(i));
    if (i) assert.equal(P.low(i), P.high(i - 1));
  }
  assert.equal(P.high(P.NB - 1), P.N / 2 + 1);
});
test("silence, centered, and hard pan remain untouched", () => {
  const s = new Float32Array(39080),
    t = s.map((v, i) => Math.sin(i * 0.12) * 0.5);
  for (const pair of [
    [s, s],
    [t, t],
    [s, t],
    [t, s],
  ]) {
    const input = P.analyze(...pair),
      d = P.detect(input, 6, -72);
    assert.equal(d.list.length, 0);
    const result = P.render(input, d, []);
    assert.deepEqual(input.mid, result.after);
    assert.ok(!result.patch.some(Boolean));
  }
  assert.throws(() => P.analyze([0, NaN], [1, 2]));
  assert.throws(() => P.analyze([], []));
});
test("opposite signals recover at a consistent polarity, including edges", () => {
  const left = Float32Array.from(
    { length: 97177 },
    (_, i) => 0.45 * Math.sin((Math.PI * 2 * 960 * i) / 48000),
  );
  const a = P.analyze(
      left,
      left.map((v) => -v),
    ),
    d = P.detect(a, 12, -55);
  const p = P.render(
    a,
    d,
    d.list.map((v) => v.id),
  );
  assert.ok(a.mid.every((v) => v === 0));
  const error = left.reduce((s, v, i) => s + (v * Math.SQRT1_2 - p.patch[i]) ** 2, 0) / left.length;
  assert.ok(error < 0.00008);
  assert.ok(p.summary.every((q) => q.gain > 0));
});
test("actual output remeasured against separate STFT and additive 16-bit files", () => {
  const input = P.analyze(...example()),
    d = P.detect(input);
  assert.equal(d.list.length, 5);
  const result = P.render(
    input,
    d,
    d.list.map((q) => q.id),
  );
  const measured = P.analyze(result.after, result.after);
  for (const q of result.summary) {
    let v = 0;
    for (let i = 0; i < d.state.length; i++) if (d.state[i] === q.id) v += measured.M[i];
    assert.ok(Math.abs(P.db(v / q.energy) - q.after) < 1e-6);
    assert.ok(q.before < -19 && Math.abs(q.after + 3.0103) < 0.06);
  }
  const files = [input.mid, result.patch, result.after].map((t) => new DataView(P.wav(t, result.scale)));
  for (let i = 44; i < files[0].byteLength; i += 2) {
    const [a, b, c] = files.map((d) => d.getInt16(i, true));
    assert.ok(Math.abs(a + b - c) <= 1);
  }
  assert.ok(result.outside < 0.001);
  const first = P.render(input, d, [1]);
  assert.ok(first.patch.subarray(P.rate * 3).every((v) => v === 0));
  assert.ok(!first.summary[1].applied);
});
test("selected output peak is limited using a shared scale", () => {
  const L = Float32Array.from({ length: 24000 }, (_, i) => Math.sin(i * 0.18) * 2);
  const a = P.analyze(
      L,
      L.map((v) => -v),
    ),
    d = P.detect(a),
    r = P.render(
      a,
      d,
      d.list.map((q) => q.id),
    );
  assert.ok(r.scale < 1);
  for (const t of [a.mid, r.patch, r.after]) assert.ok(t.every((x) => Math.abs(x) * r.scale <= 0.970001));
});
