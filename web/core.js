"use strict";
const Parcel = (() => {
  const N = 2048,
    H = 512,
    NB = 46,
    rate = 48000,
    K = N / 2,
    floorHz = rate / N;
  const window = Float64Array.from({ length: N }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / N));
  const cos = Float64Array.from({ length: K }, (_, k) => Math.cos((Math.PI * k) / K));
  const sin = Float64Array.from({ length: K }, (_, k) => Math.sin((Math.PI * k) / K));
  const db = (x) => 10 * Math.log10(Math.max(1e-12, x));
  const bound = (i) => (i <= 6 ? i + 1 : Math.round(7 * 2 ** ((i - 6) / 5.5)));
  const low = (b) => Math.max(1, bound(b));
  const high = (b) => (b === NB - 1 ? K + 1 : Math.min(K + 1, bound(b + 1)));
  const band = new Int32Array(K + 1);
  for (let b = 0; b < NB; b++) for (let k = low(b); k < high(b); k++) band[k] = b;
  // One complex FFT carries the real mono average and difference signals.
  function fft(a, b, inv = false) {
    for (let i = 1, j = 0; i < N; i++) {
      let h = K;
      for (; j & h; h >>= 1) j ^= h;
      j ^= h;
      if (i < j) {
        const x = a[j],
          y = b[j];
        a[j] = a[i];
        b[j] = b[i];
        a[i] = x;
        b[i] = y;
      }
    }
    for (let n = 2; n <= N; n *= 2) {
      const delta = N / n;
      for (let base = 0; base < N; base += n) {
        for (let j = base, k = 0; j < base + n / 2; j++, k += delta) {
          const p = j + n / 2,
            re = cos[k],
            im = inv ? sin[k] : -sin[k];
          const xr = a[p] * re - b[p] * im,
            xi = a[p] * im + b[p] * re;
          a[p] = a[j] - xr;
          b[p] = b[j] - xi;
          a[j] += xr;
          b[j] += xi;
        }
      }
    }
    if (inv)
      for (let i = 0; i < N; i++) {
        a[i] /= N;
        b[i] /= N;
      }
  }
  const frameStart = (t) => t * H - (N - H);
  function transform(a, b, mid, side, t) {
    const start = frameStart(t);
    for (let j = 0; j < N; j++) {
      const i = start + j;
      a[j] = (mid[i] ?? 0) * window[j];
      b[j] = (side[i] ?? 0) * window[j];
    }
    fft(a, b);
  }
  function analyze(left, right) {
    const len = left.length;
    if (len !== right.length || !len || len > 60 * rate) throw Error("请使用 60 秒以内的双声道音频。");
    const mid = new Float32Array(len),
      side = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      if (
        !Number.isFinite(left[i]) ||
        !Number.isFinite(right[i]) ||
        Math.abs(left[i]) > 32 ||
        Math.abs(right[i]) > 32
      )
        throw Error("音频幅度无效。");
      mid[i] = (left[i] + right[i]) * 0.5;
      side[i] = (left[i] - right[i]) * 0.5;
    }
    const frames = Math.ceil(len / H) + 3,
      size = frames * NB;
    const a = new Float64Array(N),
      b = new Float64Array(N);
    const M = new Float64Array(size),
      S = new Float64Array(size),
      C = new Float64Array(size);
    for (let t = 0; t < frames; t++) {
      transform(a, b, mid, side, t);
      for (let k = 1; k <= K; k++) {
        const mR = (a[k] + a[N - k]) * 0.5,
          mI = (b[k] - b[N - k]) * 0.5;
        const sR = (b[k] + b[N - k]) * 0.5,
          sI = (a[N - k] - a[k]) * 0.5;
        const id = t * NB + band[k],
          factor = (k === K ? 2 : 4) / (N * N);
        M[id] += (mR * mR + mI * mI) * factor;
        S[id] += (sR * sR + sI * sI) * factor;
        C[id] += (mR * sR + mI * sI) * factor;
      }
    }
    return { mid, side, M, S, C, frames, len };
  }
  function detect(a, loss = 12, gate = -56) {
    if (
      !Number.isFinite(loss) ||
      loss < 6 ||
      loss > 40 ||
      !Number.isFinite(gate) ||
      gate > 0 ||
      gate < -100
    )
      throw Error("检测阈值超出范围。");
    const { M, S, C, frames, len } = a;
    const peak = 10 ** (-loss / 10),
      min = 10 ** (gate / 10);
    const state = new Int32Array(M.length),
      queue = new Int32Array(M.length);
    for (let i = 0; i < M.length; i++) {
      const total = M[i] + S[i];
      if (total >= min && M[i] <= peak * total) state[i] = -1;
    }
    const found = [];
    for (let i = 0; i < state.length; i++) {
      if (state[i] !== -1) continue;
      const id = found.length + 1;
      state[i] = id;
      queue[0] = i;
      let n = 1,
        f0 = frames,
        f1 = 0,
        b0 = NB,
        b1 = 0,
        mm = 0,
        ss = 0,
        mc = 0;
      for (let j = 0; j < n; j++) {
        const v = queue[j],
          f = Math.floor(v / NB),
          b = v % NB;
        mm += M[v];
        ss += S[v];
        mc += C[v];
        if (f < f0) f0 = f;
        if (f > f1) f1 = f;
        if (b < b0) b0 = b;
        if (b > b1) b1 = b;
        for (let dt = -1; dt <= 1; dt++)
          for (let shift = -1; shift <= 1; shift++) {
            const bandIndex = b + shift,
              idx = v + dt * NB + shift;
            if (bandIndex >= 0 && bandIndex < NB && state[idx] === -1) {
              state[idx] = id;
              queue[n++] = idx;
            }
          }
      }
      if (f1 - f0 < 4) {
        for (let j = 0; j < n; j++) state[queue[j]] = 0;
        continue;
      }
      // Keep a single side polarity. Take the positive root of ||M+g S||² = (||M||²+||S||²)/2.
      const extra = (ss - mm) * 0.5,
        gain = extra / (Math.sqrt(mc * mc + ss * extra) + mc);
      found.push({
        id,
        f0,
        f1,
        b0,
        b1,
        start: Math.max(0, frameStart(f0) / rate),
        end: Math.min(len, frameStart(f1) + N) / rate,
        low: low(b0) * floorHz,
        high: (high(b1) - 1) * floorHz,
        energy: mm + ss,
        before: db(mm / (mm + ss)),
        gain,
        count: n,
      });
    }
    // Keep the strongest 64 components for a bounded review list.
    const list = found
      .slice()
      .sort((a, b) => b.energy - a.energy)
      .slice(0, 64)
      .sort((a, b) => a.f0 - b.f0);
    const included = new Set(list.map((v) => v.id));
    for (let i = 0; i < state.length; i++) if (!included.has(state[i])) state[i] = 0;
    return { list, state, threshold: loss, gate, omitted: found.length - list.length };
  }
  function peak(...tracks) {
    let v = 0;
    for (const data of tracks) for (let i = 0; i < data.length; i++) v = Math.max(v, Math.abs(data[i]));
    return v;
  }
  function render(a, d, ids) {
    const { frames, len, mid, side, M, S } = a;
    const bins = new Float64Array(M.length);
    const on = new Map(d.list.filter((t) => ids.includes(t.id)).map((q) => [q.id, q.gain]));
    for (let i = 0; i < bins.length; i++) bins[i] = on.get(d.state[i]) || 0;
    const patch = new Float32Array(len),
      after = new Float32Array(len);
    const x = new Float64Array(N),
      y = new Float64Array(N);
    for (let t = 0; t < frames; t++) {
      let touched = false;
      for (let b = 0; b < NB; b++)
        if (bins[t * NB + b]) {
          touched = true;
          break;
        }
      if (!touched) continue;
      const start = frameStart(t);
      for (let j = 0; j < N; j++) {
        x[j] = (side[start + j] ?? 0) * window[j];
        y[j] = 0;
      }
      fft(x, y);
      x[0] = y[0] = 0;
      for (let k = 1; k <= K; k++) {
        const g = bins[t * NB + band[k]];
        x[k] *= g;
        y[k] *= g;
        if (k !== K) {
          x[N - k] *= g;
          y[N - k] *= g;
        }
      }
      fft(x, y, true);
      for (let j = 0; j < N; j++) {
        const i = start + j;
        if (i >= 0 && i < len) patch[i] += (x[j] * window[j]) / 2;
      }
    }
    for (let i = 0; i < len; i++) after[i] = mid[i] + patch[i];
    const scale = Math.min(1, 0.97 / Math.max(1e-12, peak(mid, patch, after)));
    const measured = new Map(d.list.map((q) => [q.id, 0]));
    let leak = 0,
      inside = 0;
    // Reanalyze the synthesized waveform and the patch, not the mask.
    for (let f = 0; f < frames && on.size; f++) {
      transform(x, y, after, patch, f);
      for (let k = 1; k <= K; k++) {
        const factor = (k === K ? 2 : 4) / (N * N),
          id = d.state[f * NB + band[k]];
        const pr = (y[k] + y[N - k]) * 0.5,
          pi = (x[N - k] - x[k]) * 0.5;
        const power = (pr * pr + pi * pi) * factor;
        if (on.has(id)) inside += power;
        else leak += power;
        if (id) {
          const mr = (x[k] + x[N - k]) * 0.5,
            mi = (y[k] - y[N - k]) * 0.5;
          measured.set(id, measured.get(id) + (mr * mr + mi * mi) * factor);
        }
      }
    }
    const summary = d.list.map((v) => ({
      ...v,
      applied: on.has(v.id),
      after: on.size ? db(measured.get(v.id) / v.energy) : v.before,
    }));
    return { patch, after, scale, summary, outside: leak / Math.max(1e-30, leak + inside) };
  }
  function wav(track, scale = 1) {
    const bytes = new ArrayBuffer(44 + track.length * 2),
      view = new DataView(bytes);
    function tag(i, s) {
      for (let j = 0; j < s.length; j++) view.setUint8(i + j, s.charCodeAt(j));
    }
    const short = (i, x) => view.setUint16(i, x, true),
      word = (i, x) => view.setUint32(i, x, true);
    tag(0, "RIFF");
    word(4, bytes.byteLength - 8);
    tag(8, "WAVEfmt ");
    word(16, 16);
    short(20, 1);
    short(22, 1);
    word(24, rate);
    word(28, 2 * rate);
    short(32, 2);
    short(34, 16);
    tag(36, "data");
    word(40, track.length * 2);
    for (let i = 0; i < track.length; i++)
      view.setInt16(44 + 2 * i, Math.round(Math.max(-1, Math.min(1, track[i] * scale)) * 32767), true);
    return bytes;
  }
  return { analyze, detect, render, wav, fft, rate, N, H, NB, low, high, db };
})();
if (typeof module !== "undefined") module.exports = Parcel;
