"use strict";
const $ = (id) => document.getElementById(id);
const fmt = (t) => {
  const n = Math.round(t * 100);
  return (
    String(Math.floor(n / 6000)).padStart(2, "0") + ":" + ((n % 6000) / 100).toFixed(2).padStart(5, "0")
  );
};
let pending = null,
  data = null,
  analysis = null,
  regions = null,
  mix = null,
  checked = [],
  selected = -1,
  mode = "mid",
  busy = false;
let audio = null,
  node = null,
  gain = null,
  start = 0,
  offset = 0,
  pos = 0,
  end = 0,
  playing = false,
  plotLeft = 50;
let worker;
const rate = Parcel.rate;
function job() {
  let a, d;
  self.onmessage = (e) => {
    const oldA = a,
      oldD = d;
    try {
      const v = e.data,
        res = {};
      if (v.left) {
        a = Parcel.analyze(v.left, v.right);
        res.analysis = { M: a.M, S: a.S, mid: a.mid, frames: a.frames };
      }
      if (v.loss != null) {
        d = Parcel.detect(a, v.loss, v.gate);
        res.d = d;
      }
      const ids = v.ids || d.list.map((q) => q.id);
      res.render = Parcel.render(a, d, ids);
      res.ids = ids;
      self.postMessage(res);
    } catch (e) {
      a = oldA;
      d = oldD;
      self.postMessage({ error: e.message });
    }
  };
}
function block(on) {
  busy = on;
  for (const b of document.querySelectorAll("button:not(#about,#close),select,#regions input"))
    b.disabled = on;
  $("status").textContent = on ? "正在本机处理…" : "";
}
function prepare() {
  const code = $("engine").textContent + "\n(" + job.toString() + ")()";
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  worker = new Worker(url);
  URL.revokeObjectURL(url);
  worker.onerror = () => {
    block(false);
    $("status").textContent = "无法启动后台分析，请将单文件下载到本机后打开。";
  };
  worker.onmessage = (e) => {
    block(false);
    if (e.data.error) {
      pending = null;
      $("status").textContent = e.data.error;
      return;
    }
    if (e.data.analysis) {
      data = pending;
      pending = null;
      analysis = e.data.analysis;
      $("dashboard").hidden = false;
      pos = 0;
      mode = "mid";
    }
    if (e.data.d) {
      regions = e.data.d;
      selected = regions.list.length ? 0 : -1;
    }
    checked = e.data.ids;
    mix = e.data.render;
    $("track").textContent = data.name;
    render();
  };
}
function send(msg) {
  stop();
  block(true);
  worker.postMessage(msg);
}
function thresholds() {
  return { loss: +$("threshold").value, gate: +$("gate").value };
}
function load(left, right, name) {
  if (!left.length || left.length !== right.length || left.length > rate * 60)
    throw Error("请使用 60 秒以内的双声道录音。");
  pending = { left, right, name, duration: left.length / rate };
  $("loop").checked = false;
  send({ left, right, ...thresholds() });
}
function demo() {
  load(...example(), "GLASS STEPS　/　内置示例　·　12.00 s");
}
function position() {
  if (playing) {
    pos = Math.min(end, offset + audio.currentTime - start);
  }
  return pos;
}
function stop() {
  position();
  if (node) {
    node.onended = null;
    node.stop();
    node.disconnect();
    node = null;
  }
  playing = false;
  $("play").textContent = "▶　播放";
}
function interval() {
  const q = regions?.list[selected];
  return $("loop").checked && q
    ? [Math.max(0, q.start - 0.12), Math.min(data.duration, q.end + 0.12)]
    : [0, data.duration];
}
function play() {
  if (busy || !mix) return;
  stop();
  if (!audio) {
    audio = new AudioContext({ sampleRate: rate });
    gain = audio.createGain();
    gain.connect(audio.destination);
  }
  audio.resume();
  const [lo, hi] = interval();
  if (pos < lo || pos >= hi - 0.001) pos = lo;
  const tracks = mode === "stereo" ? [data.left, data.right] : [mode === "mid" ? analysis.mid : mix[mode]];
  const buffer = audio.createBuffer(tracks.length, tracks[0].length, rate);
  tracks.forEach((v, i) => buffer.copyToChannel(v, i));
  gain.gain.value = +$("volume").value * (mode === "stereo" ? 1 : mix.scale);
  node = audio.createBufferSource();
  node.buffer = buffer;
  node.connect(gain);
  start = audio.currentTime;
  offset = pos;
  end = hi;
  playing = true;
  node.onended = () => {
    playing = false;
    node.disconnect();
    node = null;
    if ($("loop").checked && selected >= 0) {
      pos = interval()[0];
      play();
    } else {
      pos = end;
      $("play").textContent = "▶　播放";
      cursor();
    }
  };
  node.start(0, pos, hi - pos);
  $("play").textContent = "Ⅱ　暂停";
  animate();
}
function seek(to) {
  const active = playing;
  stop();
  pos = to;
  cursor();
  if (active) play();
}
let raf;
function animate() {
  cancelAnimationFrame(raf);
  cursor();
  if (playing) raf = requestAnimationFrame(animate);
}
function cursor() {
  if (!data) return;
  $("clock").textContent = fmt(position());
  $("cursor").style.left =
    plotLeft + (Math.max(0, $("spectrum").clientWidth - plotLeft) * pos) / data.duration + "px";
}
function plot() {
  if (!mix || !analysis || $("dashboard").hidden) return;
  const c = $("spectrum"),
    g = c.getContext("2d"),
    w = c.clientWidth,
    h = c.clientHeight;
  const D = Math.max(1, window.devicePixelRatio || 1);
  c.width = Math.round(w * D);
  c.height = Math.round(h * D);
  g.scale(D, D);
  const rows = Parcel.NB;
  const { M, S, frames } = analysis;
  const active = new Set(checked),
    selectedId = regions.list[selected]?.id;
  plotLeft = w < 600 ? 35 : 48;
  const W = w - plotLeft,
    H = h - 21;
  const pic = document.createElement("canvas");
  pic.width = frames;
  pic.height = rows;
  const pg = pic.getContext("2d"),
    pixels = pg.createImageData(frames, rows);
  for (let t = 0; t < frames; t++)
    for (let b = 0; b < rows; b++) {
      const id = t * rows + b,
        r = regions.state[id];
      const val = Math.min(1, Math.max(0, (Parcel.db(M[id] + S[id]) + 84) / 66));
      const j = 4 * ((rows - 1 - b) * frames + t);
      const rgb = r
        ? active.has(r)
          ? [225 + 30 * val, 70 + 122 * val, 35 + 36 * val]
          : [177, 124, 101]
        : [8 + 93 * val ** 2, 20 + 191 * val, 29 + 214 * val];
      pixels.data[j] = rgb[0];
      pixels.data[j + 1] = rgb[1];
      pixels.data[j + 2] = rgb[2];
      pixels.data[j + 3] = 255;
    }
  pg.putImageData(pixels, 0, 0);
  const hop = (Parcel.H / (rate * data.duration)) * W;
  g.imageSmoothingEnabled = false;
  g.save();
  g.beginPath();
  g.rect(plotLeft, 0, W, H);
  g.clip();
  g.drawImage(pic, plotLeft - 1.5 * hop, 0, frames * hop, H);
  g.restore();
  g.font = "11px Consolas,monospace";
  g.fillStyle = "#a8bec8";
  for (const b of [3, 11, 19, 27, 35, 43]) {
    const hz = (Parcel.low(b) * rate) / Parcel.N,
      y = ((rows - b) * H) / rows;
    g.fillText(hz < 1000 ? Math.round(hz) : (hz / 1000).toFixed(1) + "k", 0, y);
    g.fillStyle = "#94c1d52b";
    g.fillRect(plotLeft, y, W, 1);
    g.fillStyle = "#a8bec8";
  }
  const marks = w > 670 ? 10 : 5;
  for (let j = 0; j <= marks; j++) {
    const x = plotLeft + (W * j) / marks;
    g.fillStyle = "#94c1d51c";
    g.fillRect(x, 0, 1, H);
    g.fillStyle = "#a8bec8";
    g.textAlign = j === marks ? "right" : j === 0 ? "left" : "center";
    g.fillText(((data.duration * j) / marks).toFixed(1) + "s", x, h - 4);
  }
  if (selectedId) {
    const q = regions.list[selected],
      x = plotLeft + (q.f0 - 1.5) * hop,
      y = ((rows - 1 - q.b1) * H) / rows;
    g.lineWidth = 1.5;
    g.strokeStyle = "#fff1c1";
    g.strokeRect(x - 3, y - 4, (q.f1 - q.f0 + 1) * hop + 6, ((q.b1 - q.b0 + 1) * H) / rows + 8);
  }
  cursor();
}
function summarize() {
  const v = mix.summary[selected];
  $("detail").textContent = v
    ? `片段 ${selected + 1}　·　${v.applied ? "补偿系数 " + v.gain.toFixed(3) : "已取消补偿"}　·　实测 ${v.before.toFixed(2)} dB → ${v.after.toFixed(2)} dB。`
    : "当前未选中片段，普通单声道和补偿后波形一致。";
  $("regions")
    .querySelectorAll(".row")
    .forEach((el, i) => el.classList.toggle("on", i === selected));
}
function sourceButtons() {
  for (const el of document.querySelectorAll("[data-mode]"))
    el.setAttribute("aria-pressed", mode === el.dataset.mode);
}
function render() {
  const list = mix.summary;
  $("count").textContent = list.length;
  $("toggle").disabled = $("loop").disabled = !list.length;
  if (!list.length) $("loop").checked = false;
  $("toggle").textContent = checked.length ? "全部取消" : "全部补偿";
  $("info").textContent =
    "48 kHz　·　2048 FFT　/　已选 " +
    checked.length +
    " 段" +
    (regions.omitted ? "　另有 " + regions.omitted + " 段未列出" : "");
  $("duration").textContent = "DURATION　" + fmt(data.duration);
  $("regions").innerHTML = list
    .map(
      (v, i) =>
        `<div class="row" data-index="${i}"><span><input type="checkbox" aria-label="补偿第 ${i + 1} 段" ${v.applied ? "checked" : ""}></span><button>${v.start.toFixed(2)}–${v.end.toFixed(2)}</button><span>${Math.round(v.low)}–${Math.round(v.high)}</span><strong>${v.before.toFixed(1)}</strong><b>${v.after.toFixed(1)}</b></div>`,
    )
    .join("");
  $("meter").style.setProperty("--percent", 100 * (1 - mix.outside) + "%");
  $("gain").textContent =
    `公共增益 ${(20 * Math.log10(mix.scale)).toFixed(2)} dB。` +
    (checked.length
      ? `补偿轨时频能量有 ${(100 * mix.outside).toFixed(2)}% 落在所选区域之外。`
      : "没有启用补偿。");
  sourceButtons();
  summarize();
  plot();
}
$("regions").onclick = (e) => {
  if (busy) return;
  const el = e.target.closest("[data-index]");
  if (!el) return;
  selected = +el.dataset.index;
  const q = regions.list[selected];
  if (e.target.tagName === "INPUT") {
    const ids = new Set(checked);
    if (e.target.checked) ids.add(q.id);
    else ids.delete(q.id);
    send({ ids: [...ids] });
  } else {
    $("loop").checked = true;
    seek(interval()[0]);
    summarize();
    plot();
  }
};
$("toggle").onclick = () => send({ ids: checked.length ? [] : regions.list.map((q) => q.id) });
$("loop").onchange = () => seek(interval()[0]);
$("play").onclick = () => (playing ? stop() : play());
$("rewind").onclick = () => seek(interval()[0]);
$("volume").oninput = () => {
  if (gain) gain.gain.value = +$("volume").value * (mode === "stereo" ? 1 : mix.scale);
};
$("sources").onclick = (e) => {
  const next = e.target.dataset.mode;
  if (!next) return;
  mode = next;
  sourceButtons();
  if (playing) play();
};
$("spectrum").onclick = (e) => {
  if (busy) return;
  $("loop").checked = false;
  const c = $("spectrum"),
    x = e.clientX - c.getBoundingClientRect().left;
  seek(Math.max(0, Math.min(1, (x - plotLeft) / (c.clientWidth - plotLeft))) * data.duration);
};
$("threshold").onchange = $("gate").onchange = () => {
  $("loop").checked = false;
  send(thresholds());
};
function download(suffix, blob) {
  const el = document.createElement("a");
  el.href = URL.createObjectURL(blob);
  el.download = "PhaseParcel-" + suffix;
  el.click();
  setTimeout(() => URL.revokeObjectURL(el.href), 6000);
}
function wav(name, track) {
  download(name + ".wav", new Blob([Parcel.wav(track, mix.scale)], { type: "audio/wav" }));
}
$("mix").onclick = () => wav("mix", mix.after);
$("dry").onclick = () => wav("mono", analysis.mid);
$("stem").onclick = () => wav("patch", mix.patch);
$("report").onclick = () =>
  download(
    "report.json",
    new Blob(
      [
        JSON.stringify(
          {
            version: 1,
            rate,
            samples: data.left.length,
            ...thresholds(),
            scale: mix.scale,
            outside: mix.outside,
            omitted: regions.omitted,
            regions: mix.summary,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
$("open").onclick = () => $("file").click();
$("file").onchange = async (e) => {
  const item = e.target.files[0];
  if (!item) return;
  stop();
  block(true);
  try {
    if (item.size > 64 * 1024 * 1024) throw Error("音频文件不能超过 64 MiB。");
    const decoder = new OfflineAudioContext(2, 1, rate);
    const input = await decoder.decodeAudioData(await item.arrayBuffer());
    if (input.numberOfChannels !== 2 || input.length > 60 * rate)
      throw Error("仅支持双声道音频，时长不超过 60 秒。");
    load(input.getChannelData(0), input.getChannelData(1), item.name);
  } catch (err) {
    block(false);
    $("status").textContent = "导入失败，保留上一份结果。" + err.message;
  } finally {
    e.target.value = "";
  }
};
$("example").onclick = demo;
$("about").onclick = () => $("guide").showModal();
$("close").onclick = () => $("guide").close();
new ResizeObserver(plot).observe($("spectrum"));
prepare();
demo();
