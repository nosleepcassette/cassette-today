/* rig.js: the drum machine. Takes the hits compose() worked out from a chart and plays them live,
   so every control changes the sound while it runs. The same signal path renders the downloads.

   hit -> planet's channel (volume, mute, solo) -> dirt -> tone -> wobble -> limiter -> out
                                               \-> space (reverb) -/
   No network calls except loading this site's own kit files. */
const Rig = (() => {
"use strict";
const SR = 44100, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// one channel per planet, in the order the mixer shows them
const CHANNELS = [["Asc", "kick"], ["Sun", "kick"], ["Mars", "kick2"], ["Saturn", "snare"], ["Moon", "ohat"], ["zodiac", "hat"], ["Mercury", "tick"],
  ["Venus", "keys"], ["Node", "bass"], ["Pluto", "sub"], ["Jupiter", "tom"], ["Uranus", "stutter"], ["Neptune", "wash"], ["Lilith", "rev"], ["houses", "cusp"]];
const channelOf = p => p === "MC" ? "Asc" : /^H\d/.test(p) ? "houses" : p;
const KITS = { tape: "synth", blowout: "synth", static: "synth", commander: "samples", rainbow: "samples", drives: "samples" };
// samples are all cut to the same peak, so each part gets a level here (dB)
const TRIM = { kick: 0, kick2: -2, snare: -3, rev: -9, hat: -14, ohat: -13, tick: -12, keys: -10, bass: -5, tom: -6, crash: -14, wash: -12, sub: -4, cusp: -16 };
const STARTS = {
  tape:      { kit: "tape",      grid: 12, busy: 62, loose: 30, dirt: 30, tone: 45, space: 34, noise: 22, wobble: 45 },
  blowout:   { kit: "blowout",   grid: 16, busy: 58, loose: 0,  dirt: 62, tone: 100, space: 12, noise: 0, wobble: 0 },
  static:    { kit: "static",    grid: 48, busy: 90, loose: 65, dirt: 75, tone: 90, space: 45, noise: 70, wobble: 10 },
};

/* ---------- sounds ---------- */
let kitIndex = null; const kitAudio = {}, cache = new Map();
async function loadKit(ctx, id) {
  if (KITS[id] !== "samples" || kitAudio[id]) return;
  const get = async u => { const r = await fetch(u); if (!r.ok) throw Error(u + " " + r.status); return r; };
  kitIndex = kitIndex || await (await get("kits/kits.json")).json();
  const raw = await (await get(`kits/${id}.flac`)).arrayBuffer();
  kitAudio[id] = await new Promise((ok, no) => ctx.decodeAudioData(raw, ok, no));
}
const soundName = (kit, voice) => kitIndex && kitIndex[kit] && kitIndex[kit][voice] ? kitIndex[kit][voice][2] : voice === "cusp" ? "click" : voice;
const buffer = y => { const b = new AudioBuffer({ length: Math.max(1, y.length), numberOfChannels: 1, sampleRate: SR }); b.copyToChannel(y, 0); return b; };
function sound(kit, e, comp, who) {              // -> [{ buf, rate, gain }]
  if (KITS[kit] === "samples") {
    if (!kitAudio[kit]) return [];
    const k = `${kit}|${e.voice}`;
    if (!cache.has(k)) { const c = kitIndex[kit][e.voice]; if (!c) return [];
      const all = kitAudio[kit], ratio = all.sampleRate / SR, at = Math.round(c[0] * ratio), n = Math.round(c[1] * ratio);
      const b = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: all.sampleRate }); b.copyToChannel(all.getChannelData(0).subarray(at, at + n), 0); cache.set(k, b); }
    const buf = cache.get(k), gain = 10 ** ((TRIM[e.voice] ?? -6) / 20);
    if (e.voice === "keys" && kit === "rainbow") return comp.chord.map(c => ({ buf, rate: 2 ** ((c - 5) / 12), gain: gain * .7 }));
    if (e.voice === "bass" && kit !== "drives") return [{ buf, rate: 2 ** (((e.pitch ?? 0) - 5) / 12), gain }];
    return [{ buf, rate: 1, gain }];
  }
  const k = `${kit}|${e.voice}|${e.planet}|${e.pitch}|${who}`;
  if (!cache.has(k)) cache.set(k, buffer(NB.makeSynth(kit, NB.hash32(k)).hit({ ...e, vel: 1 }, null, comp)));
  return [{ buf: cache.get(k), rate: 1, gain: .8 }];
}
const forget = () => { for (const k of cache.keys()) if (KITS[k.split("|")[0]] === "synth") cache.delete(k); };

/* ---------- which hits play ----------
   parts = [{ comp, who }], who 0 = you, 1 = the second person, 2 = today's sky, 3 = what you tapped in */
const when = (e, s) => (e.s + e.f * s.loose / 100) / s.grid;                  // loose 0 = on the grid, 100 = on the exact degree
const songBars = s => s.song.reduce((n, x) => n + x.bars, 0);
function section(s, abs) { let b = abs % songBars(s), i = 0; while (b >= s.song[i].bars) b -= s.song[i++].bars; return { i, bar: b, ...s.song[i] }; }
function hitsIn(parts, s, abs) {
  const sec = s.songOn ? section(s, abs) : null, busy = (sec ? sec.busy : s.busy) / 100, bi = (sec ? sec.bar : abs) % 8, out = [];
  for (const p of parts) for (const e of p.bars[busy < .3 && p.who < 2 ? 0 : bi]) {   // below 30% every bar is the plain natal bar
    if (e.need > busy + 1e-9) continue;
    const t = when(e, s); out.push({ ...e, t: t >= 1 ? t - 1 : t, who: p.who, comp: p.comp });
  }
  return out.sort((a, b) => a.t - b.t);
}
const byBar = events => { const b = Array.from({ length: 8 }, () => []); for (const e of events) b[e.bar].push(e); return b; };

/* ---------- signal path ---------- */
function impulse(ctx) { const n = Math.floor(2.2 * ctx.sampleRate), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let a = 1234567 + c * 777, y = 0;
    for (let i = 0; i < n; i++) { a = Math.imul(a ^ a >>> 15, 2246822519) + 0x6D2B79F5 | 0; const w = ((a ^ a >>> 13) >>> 0) / 2147483648 - 1, k = Math.exp(-i / n * 6.9); y += (w - y) * (.25 + .6 * k); d[i] = y * k * .09; } }
  return b; }
function noiseLoop(ctx) { const n = 4 * ctx.sampleRate, b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let a = 99 + c, y = 0;
    for (let i = 0; i < n; i++) { a = Math.imul(a ^ a >>> 15, 2246822519) + 0x6D2B79F5 | 0; const w = ((a ^ a >>> 13) >>> 0) / 2147483648 - 1; y = y * .985 + w * .06; d[i] = y + w * .05; }
    const m = Math.floor(ctx.sampleRate * .05); for (let i = 0; i < m; i++) { const k = i / m; d[n - m + i] = d[n - m + i] * (1 - k) + d[i] * k; } }
  return b; }
function curve(d) { const c = new Float32Array(4097), k = 1 + 13 * d * d, top = Math.tanh(k * 1.2), q = d > .55 ? 40 - 60 * (d - .55) : 0;
  for (let i = 0; i < 4097; i++) { const x = (i / 2048 - 1) * 3; let y = Math.tanh(k * x) / top; if (q) y = .7 * y + .3 * Math.round(y * q) / q; c[i] = y; }
  return c; }
function build(ctx, s) {
  const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const bus = g(), out = g(1), ch = {};
  for (const [p] of CHANNELS) { ch[p] = g(); ch[p].connect(bus); }
  const rig = { ctx, ch, bus, out, last: {}, prev: null };
  const pre = g(), shape = ctx.createWaveShaper(), post = g(), tone = ctx.createBiquadFilter(), wob = ctx.createDelay(.1), wet = g(0), verb = ctx.createConvolver(), lim = ctx.createDynamicsCompressor();
  shape.oversample = "2x"; tone.type = "lowpass"; tone.Q.value = .5; verb.normalize = false; verb.buffer = impulse(ctx);
  lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = .002; lim.release.value = .12;
  bus.connect(pre).connect(shape).connect(post).connect(tone).connect(wob).connect(lim).connect(out);
  bus.connect(verb).connect(wet).connect(pre);
  wob.delayTime.value = .008; const depth = [g(0), g(0)];
  [.45, 6.1].forEach((f, i) => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(depth[i]).connect(wob.delayTime); o.start(); });
  const n = ctx.createBufferSource(), nv = g(0); rig.duck = g(1); n.buffer = noiseLoop(ctx); n.loop = true; n.connect(nv).connect(rig.duck).connect(tone);
  rig.noise = on => { try { on ? n.start() : n.stop(); } catch (e) {} };
  let dirt = -1;
  rig.set = st => { const t = ctx.currentTime, to = (p, v) => t ? p.setTargetAtTime(v, t, .015) : p.value = v;
    const solo = Object.values(st.solo).some(Boolean), d = st.dirt / 100;
    for (const [p] of CHANNELS) to(ch[p].gain, st.mute[p] || (solo && !st.solo[p]) ? 0 : 10 ** (st.vol[p] / 20));
    if (d !== dirt) { dirt = d; shape.curve = curve(d); }
    to(pre.gain, .16); to(post.gain, .8 - .38 * d);
    to(tone.frequency, 700 * 2 ** (st.tone / 100 * 4.8)); to(wet.gain, (st.space / 100) ** 1.5 * 2.4); to(nv.gain, (st.noise / 100) ** 2 * .5);
    to(depth[0].gain, st.wobble / 100 * .0042); to(depth[1].gain, st.wobble / 100 * .0004);
  };
  rig.set(s); return rig;
}
const CHOKE = { hat: "hh", ohat: "hh" }, LOW = /^(kick|kick2|sub|bass)$/;
// one hit -> the bits of sound it takes: { buf, rate, gain, pan, at, cut (stop dead after), grp (choke group) }
function grains(rig, s, e, at, barSec) {
  const side = e.who === 1 ? .55 : e.who === 0 && s.two ? -.55 : null, pan = e.both ? 0 : clamp(side == null ? e.pan * .8 : side + e.pan * .3, -1, 1);
  const people = !s.two || e.both || e.who > 1 ? 1 : e.who ? Math.min(1, s.balance / 50) : Math.min(1, (100 - s.balance) / 50), vel = e.vel * people; if (vel <= 0) return [];
  if (e.voice === "stutter") {                       // Uranus: machine-gun whatever just hit
    const n = s.kit === "tape" ? 4 : 8, sl = barSec / 32, out = [];
    for (let k = 0; k < n; k++) for (const x of rig.prev || []) out.push({ ...x, gain: x.gain * vel * .7 * (1 - k / (n + 2)), pan, at: at + k * sl, cut: sl * .8 });
    return out;
  }
  const snd = sound(s.kit, e, e.comp, e.who), grp = CHOKE[e.voice] || (s.kit === "blowout" && LOW.test(e.voice) && e.voice !== "bass" ? "808" : null);
  if (snd.length && !/^(hat|ohat|cusp|wash)$/.test(e.voice)) rig.prev = snd;
  if (rig.duck && s.noise > 0 && /^(kick|kick2|snare|sub)$/.test(e.voice)) { const d = rig.duck.gain; d.setTargetAtTime(1 - .85 * vel, at, .004); d.setTargetAtTime(1, at + .07, .09); }
  return snd.map(x => ({ ...x, gain: x.gain * vel, pan, grp, at: swells(s, e) ? at - x.buf.duration : at }));
}
function play(rig, s, e, at, barSec) {               // put one hit on the clock
  const { ctx } = rig, to = rig.ch[channelOf(e.planet)]; if (!to) return; const now = ctx.currentTime;
  for (const x of grains(rig, s, e, at, barSec)) {
    if (now - x.at >= x.buf.duration / x.rate) continue;
    const b = ctx.createBufferSource(), g = ctx.createGain(), pan = ctx.createStereoPanner(); b.buffer = x.buf; b.playbackRate.value = x.rate; g.gain.value = x.gain; pan.pan.value = x.pan; b.connect(g).connect(pan).connect(to);
    if (x.grp) { const l = rig.last[x.grp]; if (l) try { l.gain.setTargetAtTime(0, x.at, .003); } catch (y) {} rig.last[x.grp] = g; }
    if (x.at < now) b.start(now, (now - x.at) * x.rate); else b.start(x.at);
    if (x.cut) { g.gain.setTargetAtTime(0, x.at + x.cut, .003); b.stop(x.at + x.cut + .025); }
  }
}
const swells = (s, e) => e.voice === "wash" && KITS[s.kit] === "synth" && s.kit !== "static";   // Neptune swells INTO its spot

/* ---------- live transport ---------- */
function transport(ctx, get, onHit) {                // get() -> { parts, s }
  const { s: first } = get(), rig = build(ctx, first); rig.out.connect(ctx.destination); rig.noise(true);
  let t0 = ctx.currentTime + .08, b0 = 0, bpm = first.bpm, cur = 0, curW = 0, timer = null;
  const pos = (t = ctx.currentTime) => b0 + (t - t0) * bpm / 240, timeOf = b => t0 + (b - b0) * 240 / bpm;
  function sweep(from, to, test) {
    const { parts, s } = get();
    for (let bar = Math.max(0, Math.floor(from)); bar <= Math.floor(to); bar++) for (const e of hitsIn(parts, s, bar)) {
      const at = bar + e.t; if (at < from || at >= to || !test(s, e)) continue;
      const t = Math.max(timeOf(at), ctx.currentTime); play(rig, s, e, t, 240 / bpm); onHit(e, at); }
  }
  function tick() {
    const { s } = get(); if (s.bpm !== bpm) { const p = pos(); b0 = p; t0 = ctx.currentTime; bpm = s.bpm; }
    const ahead = document.hidden ? 1.6 : .12, n = pos(ctx.currentTime + ahead), w = pos(ctx.currentTime + ahead + .95);
    if (w > curW) { sweep(curW, w, swells); curW = w; }
    if (n > cur) { sweep(cur, n, (a, b) => !swells(a, b)); cur = n; }
  }
  timer = setInterval(tick, 25); tick();
  return { rig, pos: () => pos(ctx.currentTime - (ctx.outputLatency || 0)), set: s => rig.set(s),
    stop() { clearInterval(timer); rig.out.gain.setTargetAtTime(0, ctx.currentTime, .012); setTimeout(() => { rig.noise(false); rig.out.disconnect(); }, 90); } };
}

/* ---------- downloads: the same path, faster than real time ---------- */
// Hits are mixed here by hand and the mix goes through the signal path once: thousands of little nodes take minutes.
function mixInto(L, R, x, vol, choke) {
  const d = x.buf.getChannelData(0), step = x.rate * x.buf.sampleRate / SR, i0 = Math.round(x.at * SR), n = Math.min(L.length - i0, Math.floor((d.length - 1) / step)), a = (x.pan + 1) * Math.PI / 4, gl = x.gain * vol * Math.cos(a), gr = x.gain * vol * Math.sin(a);
  const end = Math.min(x.cut == null ? Infinity : x.at + x.cut, choke) * SR - i0;
  for (let i = Math.max(0, -i0); i < n; i++) { const q = i * step, j = q | 0; let y = d[j] + (d[j + 1] - d[j]) * (q - j); if (i > end) { const k = Math.exp((end - i) / 132); if (k < .001) break; y *= k; } L[i0 + i] += y * gl; R[i0 + i] += y * gr; }
}
async function render(parts, s, only) {              // a loop: played twice, second pass kept, so tails wrap round
  const bars = s.songOn ? songBars(s) : 8, bar = 240 / s.bpm, n = Math.round(bars * bar * SR), tail = s.songOn ? 3 * SR : 0, pre = s.songOn ? 0 : bars, len = n * (pre ? 2 : 1) + tail;
  const ctx = new OfflineAudioContext(2, len, SR), rig = only ? { ctx, last: {} } : build(ctx, s), solo = Object.values(s.solo).some(Boolean), list = [], next = {};
  for (let b = 0; b < pre + bars; b++) for (const e of hitsIn(parts, s, b)) { const p = channelOf(e.planet), quiet = only ? p !== only : s.mute[p] || (solo && !s.solo[p]);
    for (const x of grains(rig, s, e, (b + e.t) * bar, bar)) if (!quiet) list.push([x, 10 ** (s.vol[p] / 20)]); }
  const mix = ctx.createBuffer(2, len, SR), L = mix.getChannelData(0), R = mix.getChannelData(1); list.sort((a, b) => a[0].at - b[0].at);
  for (let i = list.length - 1; i >= 0; i--) { const [x, v] = list[i]; mixInto(L, R, x, v, x.grp && next[x.grp] != null ? next[x.grp] : Infinity); if (x.grp) next[x.grp] = x.at; }
  const from = len - n - tail;
  if (only) return [L, R].map(c => c.slice(from).map(x => x * .6));
  const src = ctx.createBufferSource(); src.buffer = mix; src.connect(rig.bus); src.start(); rig.out.connect(ctx.destination); rig.noise(true);
  const buf = await ctx.startRendering(); return [buf.getChannelData(0).slice(from), buf.getChannelData(1).slice(from)];
}
function flat(parts, s) { const bars = s.songOn ? songBars(s) : 8, out = []; for (let b = 0; b < bars; b++) for (const e of hitsIn(parts, s, b)) out.push({ ...e, bar: b }); return out; }

return { SR, CHANNELS, channelOf, KITS, STARTS, loadKit, soundName, forget, hitsIn, byBar, when, songBars, section, build, play, transport, render, flat };
})();
