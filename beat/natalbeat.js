/* natalbeat.js: a natal chart, read as a drum machine. Browser port of
   engine/natalbeat.py. Pure functions, no network, no LLM, no randomness:
   the only "dice" are hashes of the chart itself, so a chart always makes
   the same beat.

   Pipeline:  analyse(chart) -> compose(A, style) -> render(A, comp) -> {L, R}
              + toMidi(comp), toWav(L, R), reading(A, comps)
   Works in a page (window.NB) and in a Web Worker (self.NB). */
(function (root) {
"use strict";
const SR = 44100;
const SIGNS = "Ari Tau Gem Can Leo Vir Lib Sco Sag Cap Aqu Pis".split(" ");
const SIGN_NAMES = "Aries Taurus Gemini Cancer Leo Virgo Libra Scorpio Sagittarius Capricorn Aquarius Pisces".split(" ");
const ELEMENTS = ["fire", "earth", "air", "water"];      // sign % 4
const MODES = ["cardinal", "fixed", "mutable"];           // sign % 3
const RULER = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"];
const CHALDEAN = ["Saturn", "Jupiter", "Mars", "Sun", "Venus", "Mercury", "Moon"];   // slow -> fast = tempo ladder
// Cousto's cosmic octave: orbital period octaved up into hearing range
const COUSTO = { Sun: 126.22, Moon: 210.42, Mercury: 141.27, Venus: 221.23, Mars: 144.72, Jupiter: 183.58,
  Saturn: 147.85, Uranus: 207.36, Neptune: 211.44, Pluto: 140.25, Node: 136.10, Lilith: 136.10 };
const PLANETS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
const SPEED = ["Moon", "Mercury", "Venus", "Sun", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
// the casting sheet: planet -> drum voice (insertion order matters: it's the event order)
const VOICE = { Sun: "kick", Mars: "kick2", Saturn: "snare", Moon: "ohat", Mercury: "tick", Venus: "keys",
  Jupiter: "tom", Uranus: "stutter", Neptune: "wash", Pluto: "sub", Node: "bass", Lilith: "rev" };
// aspect = circle divided by n. [name, angle, n, orb]
const ASPECTS = [["conjunct", 0, 1, 8], ["opposite", 180, 2, 8], ["trine", 120, 3, 7], ["square", 90, 4, 7],
  ["quintile", 72, 5, 2], ["sextile", 60, 6, 5], ["septile", 360 / 7, 7, 1.5]];
const STYLES = {
  tape:    { grid: 12, q: 0.78, hats: 12, tempo: [66, 94],   phrase: [1, 1, 1, 3, 1, 1, 2, 4] },
  blowout: { grid: 16, q: 1.00, hats: 16, tempo: [116, 164], phrase: [1, 2, 1, 3, 1, 4, 1, 5] },
  static:  { grid: 48, q: 0.35, hats: 0,  tempo: [88, 150],  phrase: [1, 2, 3, 5, 7, 11, 13, 4] },
};
const NATIVE = { fire: "blowout", earth: "tape", water: "tape", air: "static" };

const norm = x => ((x % 360) + 360) % 360;
const pmod = (a, m) => ((a % m) + m) % m;
const r = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
const fmt = lon => { lon = norm(lon); let d = Math.floor(lon % 30), m = Math.round((lon % 1) * 60);
  return `${d}${SIGNS[Math.floor(lon / 30)]}${String(m).padStart(2, "0")}`; };
const parsePos = s => { const m = /(\d+)([A-Za-z]{3})(\d+)/.exec(s);
  return SIGNS.indexOf(m[2][0].toUpperCase() + m[2].slice(1, 3).toLowerCase()) * 30 + +m[1] + +m[3] / 60; };
const pyn = x => Number.isInteger(x) ? x.toFixed(1) : String(x);   // print numbers like Python does (1 -> "1.0")
const sep = (a, b) => { const x = Math.abs(pmod(a - b, 360)); return Math.min(x, 360 - x); };

// FNV-1a + murmur finaliser: a small, well-mixed hash. Same function in the Python engine.
function hash32(str) {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(str)) { h ^= byte; h = Math.imul(h, 0x01000193) >>> 0; }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
const hval = (...parts) => hash32(parts.join("|")) / 4294967295;

/* ---------------------------------------------------------------- 1. analyse
   chart = { name, P: {Sun: deg, ..., Asc, MC}, cusps: [12 deg] } */
function analyse(chart) {
  const P = chart.P, asc = P.Asc, mc = P.MC;
  const cusps = chart.cusps && chart.cusps.length === 12 ? chart.cusps
    : Array.from({ length: 12 }, (_, i) => norm(Math.floor(asc / 30) * 30 + 30 * i));
  const house = lon => { for (let i = 0; i < 12; i++) { const a = cusps[i], b = cusps[(i + 1) % 12];
    if (pmod(lon - a, 360) < pmod(b - a, 360)) return i + 1; } return 1; };
  // big three count triple, personal double, outers half
  const W = { Sun: 3, Moon: 3, Asc: 3, Mercury: 2, Venus: 2, Mars: 2, Jupiter: 1, Saturn: 1, Uranus: .5, Neptune: .5, Pluto: .5 };
  const el = { fire: 0, earth: 0, air: 0, water: 0 }, mo = { cardinal: 0, fixed: 0, mutable: 0 };
  let tot = 0;
  for (const [k, w] of Object.entries(W)) { const s = Math.floor(P[k] / 30); el[ELEMENTS[s % 4]] += w; mo[MODES[s % 3]] += w; tot += w; }
  for (const k in el) el[k] /= tot; for (const k in mo) mo[k] /= tot;
  const aspects = [];
  PLANETS.forEach((a, i) => PLANETS.slice(i + 1).forEach(b => {
    const d = sep(P[a], P[b]);
    for (const [name, ang, n, orb] of ASPECTS) {
      const lim = orb + ((a === "Sun" || a === "Moon" || b === "Sun" || b === "Moon") && n <= 4 ? 1 : 0);
      const o = Math.abs(d - ang);
      if (o <= lim) aspects.push({ a, b, name, n, orb: r(o, 2), tight: r(1 - o / lim, 3),
        carrier: SPEED.indexOf(a) < SPEED.indexOf(b) ? a : b });
    }
  }));
  aspects.sort((x, y) => x.orb - y.orb);
  const rising = Math.floor(asc / 30), ruler = RULER[rising];
  const H = {}; for (const k in P) H[k] = house(P[k]);
  const top = Math.max(...Object.values(el));
  const tied = ELEMENTS.filter(e => Math.abs(el[e] - top) < 1e-9);
  const dominant = tied.includes(ELEMENTS[rising % 4]) ? ELEMENTS[rising % 4] : tied[0];
  const key = fmt(asc) + fmt(P.Sun) + fmt(P.Moon);
  return { name: chart.name || "you", P, asc, mc, cusps, house: H, elements: el, modes: mo, aspects, rising, ruler,
    ruler_pos: P[ruler], dominant, native: NATIVE[dominant], key, seed: hash32(key) };
}

function tempoFor(A, style) {
  const [lo, hi] = STYLES[style].tempo;
  const rung = CHALDEAN.indexOf(A.ruler) + (A.ruler_pos % 30) / 30;
  return r(lo + (hi - lo) * rung / 7, 1);
}

/* ---------------------------------------------------------------- 2. compose */
function compose(A, style) {
  const S = STYLES[style], G = S.grid;
  let q = S.q;
  if (style === "tape") q = q - 0.25 * A.modes.mutable + 0.15 * A.modes.cardinal;   // mutable drags, cardinal pushes
  const bpm = tempoFor(A, style);
  let weak = "fire"; for (const e of ELEMENTS) if (A.elements[e] < A.elements[weak]) weak = e;
  const angVel = { 1: 1, 4: 1, 7: 1, 10: 1, 2: .85, 5: .85, 8: .85, 11: .85 };
  const events = [];
  S.phrase.forEach((h, b) => {
    const origin = Math.floor(norm(A.asc * h) / 30) * 30;       // beat one = start of the rising sign
    const place = lon => {                                     // longitude -> fraction of the bar
      const t = pmod(norm(lon * h) - origin, 360) / 360;
      const slot = Math.floor(t * G), frac = t * G - slot;
      return (slot + frac * (1 - q)) / G;                       // partial snap: the degree becomes drag
    };
    const signPc = lon => Math.floor(norm(lon * h) / 30);      // Aries = C ... Pisces = B
    const add = (lon, voice, vel, planet, why, pitch = null) => events.push({ bar: b, t: r(place(lon), 5), voice,
      vel: r(Math.min(vel, 1), 3), planet, h, pan: r(-Math.cos(norm(lon * h - A.asc * h) * Math.PI / 180), 3), pitch, why });
    add(origin, "kick", 1, "Asc", `downbeat = start of rising sign (${SIGN_NAMES[origin / 30]})`, signPc(origin));
    for (const [p, voice] of Object.entries(VOICE)) {
      const lon = A.P[p], v = angVel[A.house[p]] ?? .72;
      add(lon, voice, v, p, `${p} ${fmt(lon)} house ${A.house[p]}`, signPc(lon));
      if (p === "Saturn") add(lon + 180, "snare", v * .9, p, "Saturn's polar point (backbeat mirror)", signPc(lon + 180));
    }
    for (const a of A.aspects) {                               // aspects -> n-fold polyrhythm
      const car = a.carrier, lon = A.P[car], voice = VOICE[car];
      const gate = hval(A.key, a.a, a.b, a.name, b) * .8;
      if (a.tight < gate) continue;                            // loose aspects only in some bars
      const vel = .3 + .5 * a.tight;
      if (a.n === 1) { add(lon + a.orb * 1.5, voice, vel * .6, car, `flam: ${a.a} conjunct ${a.b} (orb ${pyn(a.orb)})`, signPc(lon)); continue; }
      for (let k = 1; k < a.n; k++)
        add(lon + k * 360 / a.n, voice, vel, car, `${a.a} ${a.name} ${a.b} (orb ${pyn(a.orb)}) -> ${a.n}-fold, copy ${k}`, signPc(lon + k * 360 / a.n));
    }
    if (S.hats) {                                              // hats = the zodiac ticking past
      const occ = new Array(12).fill(0);
      for (const p of PLANETS) occ[Math.floor(pmod(norm(A.P[p] * h) - origin, 360) / 30)]++;
      for (let k = 0; k < S.hats; k++) {
        const seg = Math.floor(k * 12 / S.hats), sgn = (origin / 30 + seg) % 12;
        if (ELEMENTS[sgn % 4] === weak && occ[seg] === 0) continue;
        events.push({ bar: b, t: k / S.hats, voice: "hat", h, vel: r(Math.min(.22 + .2 * occ[seg] + (k % (S.hats / 4) === 0 ? .12 : 0), .9), 3),
          planet: "zodiac", pan: r(.3 * Math.sin(k), 3), pitch: null, why: `${SIGN_NAMES[sgn]} passing (${occ[seg]} planets)` });
      }
    }
    A.cusps.forEach((c, i) => add(c, "cusp", .14 + ([0, 3, 6, 9].includes(i) ? .12 : 0), `H${i + 1}`, `house ${i + 1} cusp ${fmt(c)}`));
    if (b === 0) add(A.mc, "crash", .8, "MC", `Midheaven ${fmt(A.mc)}`);
  });
  events.sort((x, y) => x.bar - y.bar || x.t - y.t);
  const chord = [...new Set(["Sun", "Moon", "Venus"].map(p => Math.floor(A.P[p] / 30)))].sort((a, b) => a - b);
  return { name: A.name, style, bpm, grid: G, q: r(q, 3), phrase: S.phrase, key_pc: Math.floor(A.P.Sun / 30), chord, weak, events };
}

/* ---------------------------------------------------------------- 3. synth
   Every sound is sines + noise, built sample by sample. Filters are RBJ biquads
   (an order-2 Butterworth is exactly an RBJ filter with Q = 1/sqrt 2). */
const NOTE = (pc, oct) => 440 * 2 ** ((pc + 12 * (oct + 1) - 69) / 12);
const octInto = (f, lo, hi) => { while (f > hi) f /= 2; while (f < lo) f *= 2; return f; };
function biquad(x, type, f, Q = Math.SQRT1_2) {
  f = Math.min(f, SR / 2 - 100);
  const w = 2 * Math.PI * f / SR, c = Math.cos(w), al = Math.sin(w) / (2 * Q);
  let b0, b1, b2; const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  if (type === "lp") { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
  else if (type === "hp") { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
  else { b0 = al; b1 = 0; b2 = -al; }                          // band-pass, 0 dB peak
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const o = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = o; y[i] = o;
  }
  return y;
}
const lp = (x, f) => biquad(x, "lp", f), hp = (x, f) => biquad(x, "hp", f);
const bp = (x, lo, hi) => lp(hp(x, lo), hi);
function rng(seed) {                                           // mulberry32 + Box-Muller: seeded gaussian noise
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return { u, g: () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u()) };
}
function makeSynth(style, seed) {
  const R = rng(seed);
  const N = sec => Math.floor(sec * SR);
  const noise = n => { const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = R.g(); return y; };
  const sweep = (n, fn, amp) => { const y = new Float32Array(n); let ph = 0;   // pitch-swept sine
    for (let i = 0; i < n; i++) { const t = i / SR; ph += 2 * Math.PI * fn(t) / SR; y[i] = Math.sin(ph) * amp(t); } return y; };
  function staticHit(e, fpl, pc) {
    const V = e.voice, v = e.vel;
    const dur = { kick: .5, kick2: .4, sub: 1.2, snare: .3, crash: 1.5, wash: .9, keys: .5, tom: .4, rev: .4 }[V] ?? .07;
    const n = N(dur), ns = noise(n), y = new Float32Array(n);
    const f = fpl * 2 ** (pc / 12) * (["kick", "kick2", "sub", "bass"].includes(V) ? .25 : 1);
    for (let i = 0; i < n; i++) { const t = i / SR;
      y[i] = Math.tanh(6 * (ns[i] * Math.sin(2 * Math.PI * f * t) + .5 * Math.sin(Math.PI * f * t))) * Math.exp(-t * 3 / dur) * v * .6; }
    return V === "wash" ? y.reverse() : y;
  }
  function hit(e, A, comp) {
    const s = style, v = e.vel, V = e.voice, fpl = COUSTO[e.planet] ?? 136.10;
    const pc = e.pitch ?? comp.key_pc;
    if (s === "static") return staticHit(e, fpl, pc);
    if (V === "kick" || V === "kick2") {
      if (s === "blowout") {                                   // 808 tuned to the sign it lands in
        const f0 = NOTE(pc, 1), k = V === "kick" ? 5 : 8;
        const y = sweep(N(.6), t => f0 + f0 * 4 * Math.exp(-t * 28), t => Math.exp(-t * k));
        return y.map(x => Math.tanh(6 * x) * .8 * v);
      }
      const f0 = octInto(fpl, 42, 62);
      const y = sweep(N(.45), t => f0 + f0 * 3 * Math.exp(-t * 35), t => Math.exp(-t * 8));
      for (let i = 0; i < 60; i++) y[i] += R.g() * .3;
      return y.map(x => Math.tanh(1.6 * x) * v * (V === "kick" ? 1 : .8));
    }
    if (V === "snare" || V === "rev") {
      const n = N(.35), fb = octInto(fpl, 160, 240);
      const body = new Float32Array(n).map((_, i) => Math.sin(2 * Math.PI * fb * i / SR) * Math.exp(-22 * i / SR));
      let y;
      if (s === "blowout") {
        const ns = bp(noise(n), 800, 9000);
        y = ns.map((x, i) => Math.round(Math.tanh(5 * (x * Math.exp(-9 * i / SR) + .8 * body[i])) * 12) / 12 * v);
      } else {
        const ns = bp(noise(n), 300, 5000).map((x, i) => x * Math.exp(-13 * i / SR));
        const l = lp(ns, 3500); y = l.map((x, i) => (x * 1.6 + .6 * body[i]) * v);
      }
      if (V === "rev") { y.reverse(); for (let i = 0; i < n; i++) y[i] *= (i / n) ** 2; }
      return y;
    }
    if (V === "hat" || V === "ohat") {
      const n = N(V === "ohat" ? .5 : .08), k = V === "ohat" ? 7 : 55;
      return hp(noise(n), s === "tape" ? 7000 : 9000).map((x, i) => x * Math.exp(-k * i / SR) * v * (s === "tape" ? .75 : .6));
    }
    if (V === "tick" || V === "cusp") {
      const n = N(.06), f = octInto(fpl, 1800, 3600), g = V === "tick" ? .5 : .35;
      return new Float32Array(n).map((_, i) => { const t = i / SR;
        return (Math.sin(2 * Math.PI * f * t) * Math.exp(-90 * t) + R.g() * Math.exp(-400 * t) * .3) * v * g; });
    }
    if (V === "tom") {
      const f0 = octInto(fpl, 80, 120);
      return sweep(N(.5), t => f0 * (1 + .5 * Math.exp(-20 * t)), t => Math.exp(-7 * t)).map(x => Math.tanh(2 * x) * v * .6);
    }
    if (V === "crash") return hp(noise(N(2)), 5000).map((x, i) => x * Math.exp(-2.2 * i / SR) * v * .35);
    if (V === "keys") {                                        // Sun-Moon-Venus chord
      const n = N(s === "tape" ? 1.6 : .35), y = new Float32Array(n);
      for (const c of comp.chord) { const f = NOTE(c, 4);
        for (let i = 0; i < n; i++) { const t = i / SR;
          if (s === "tape") y[i] += (Math.sin(2 * Math.PI * f * t) + .25 * Math.sin(4 * Math.PI * f * t) * Math.exp(-6 * t)) * Math.exp(-2.2 * t) * (1 + .15 * Math.sin(10 * Math.PI * t));
          else for (const d of [-.012, 0, .013]) y[i] += 2 * ((f * (1 + d) * t) % 1) - 1; } }
      if (s === "blowout") { const l = lp(y, 2200); return l.map((x, i) => Math.tanh(2 * x) * Math.exp(-7 * i / SR) * v * .22); }
      return y.map(x => x * v * .16);
    }
    if (V === "bass") {
      const f = NOTE(pc, 2), g = s === "tape" ? .55 : .4;
      return new Float32Array(N(.6)).map((_, i) => { const t = i / SR;
        return Math.tanh(1.5 * (Math.sin(2 * Math.PI * f * t) + .2 * Math.sin(4 * Math.PI * f * t))) * Math.exp(-4 * t) * v * g; });
    }
    if (V === "sub") {
      const n = N(s === "tape" ? 1.4 : .8);
      let y = sweep(n, t => 34 + 30 * Math.exp(-3 * t), t => Math.exp(-2 * t));
      if (s === "blowout") { const ns = lp(noise(n), 900); y = y.map((x, i) => Math.tanh(4 * x + ns[i] * Math.exp(-3 * i / SR) * .7)); }
      return y.map(x => x * v * .7);
    }
    if (V === "wash") {                                        // Neptune swells INTO its spot
      const n = N(.9); const l = lp(noise(n), s === "tape" ? 1100 : 4000);
      return l.map((x, i) => x * (i / n) ** 4 * v * .13);
    }
    return new Float32Array(1);
  }
  return { hit, R };
}
// small Freeverb-style reverb (8 combs + 4 allpasses per side); room size from `sec`
function reverb(L, R, sec) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], aps = [556, 441, 341, 225];
  const fb = Math.min(.96, .7 + .09 * sec), damp = .3;
  const side = (x, spread) => {
    const out = new Float32Array(x.length);
    for (const d0 of combs) { const d = d0 + spread, buf = new Float32Array(d); let idx = 0, st = 0;
      for (let i = 0; i < x.length; i++) { const o = buf[idx]; st = o * (1 - damp) + st * damp;
        buf[idx] = x[i] * .015 + st * fb; out[i] += o; if (++idx >= d) idx = 0; } }
    for (const d0 of aps) { const d = d0 + spread, buf = new Float32Array(d); let idx = 0;
      for (let i = 0; i < x.length; i++) { const b = buf[idx], o = -out[i] + b; buf[idx] = out[i] + b * .5; out[i] = o; if (++idx >= d) idx = 0; } }
    return out;
  };
  return [side(L, 0), side(R, 23)];
}

function render(A, comp, minSec = 42, onProgress) {
  const style = comp.style, syn = makeSynth(style, A.seed);
  const bar = 4 * 60 / comp.bpm, nbar = comp.phrase.length;
  const reps = Math.max(1, Math.ceil(minSec / (bar * nbar)));
  const len = Math.floor((bar * nbar * reps + 3) * SR);
  let L = new Float32Array(len), Rt = new Float32Array(len);
  // choke groups: a new hit cuts the last one's tail (808s, open/closed hats)
  const CHOKE = { hat: "hh", ohat: "hh" };
  if (style === "blowout") Object.assign(CHOKE, { kick: "808", kick2: "808", sub: "808" });
  const buses = {}; for (const g of new Set(Object.values(CHOKE))) buses[g] = { l: new Float32Array(len), r: new Float32Array(len), end: 0 };
  const fadeN = Math.floor(.006 * SR), stut = [];
  for (let rep = 0; rep < reps; rep++) {
    for (const e of comp.events) {
      let at = (rep * nbar + e.bar + e.t) * bar;
      if (e.voice === "stutter") { stut.push([at, e.vel]); continue; }
      const y = syn.hit(e, A, comp);
      if (e.voice === "wash" && style !== "static") at -= y.length / SR;
      const i0 = Math.max(0, Math.floor(at * SR)), a = (e.pan * .8 + 1) * Math.PI / 4, gl = Math.cos(a), gr = Math.sin(a);
      const g = CHOKE[e.voice];
      let tl = L, tr = Rt;
      if (g) { const B = buses[g]; tl = B.l; tr = B.r;
        // fade the ringing tail over 6 ms, then silence it up to where it would have ended
        for (let k = i0; k < Math.min(B.end, len); k++) { const f = k - i0 < fadeN ? 1 - (k - i0) / fadeN : 0; tl[k] *= f; tr[k] *= f; }
        B.end = Math.max(B.end, i0 + y.length); }
      for (let k = 0; k < y.length && i0 + k < len; k++) { tl[i0 + k] += y[k] * gl; tr[i0 + k] += y[k] * gr; }
    }
    if (onProgress) onProgress((rep + 1) / (reps + 1));
  }
  for (const g in buses) for (let i = 0; i < len; i++) { L[i] += buses[g].l[i]; Rt[i] += buses[g].r[i]; }
  // Uranus: grab a 1/32 slice right before the hit and machine-gun it
  const sl = Math.floor(bar / 32 * SR);
  for (const [at, v] of stut) { const i = Math.floor(at * SR); if (i - sl < 0) continue;
    const cl = L.slice(i - sl, i), cr = Rt.slice(i - sl, i), n = style === "tape" ? 4 : 8;
    for (let k = 0; k < n; k++) { const j = i + k * sl; if (j + sl > len) break; const w = v * (1 - k / (n + 2));
      for (let m = 0; m < sl; m++) { L[j + m] = L[j + m] * (1 - v) + cl[m] * w; Rt[j + m] = Rt[j + m] * (1 - v) + cr[m] * w; } } }
  // Neptune's house + water sets how wet it gets
  const wet = .18 + ([4, 8, 12].includes(A.house.Neptune) ? .15 : 0) + .1 * A.elements.water;
  const R2 = rng(A.seed + 7);
  const addRev = (sec, amt) => { const [wl, wr] = reverb(L, Rt, sec); for (let i = 0; i < len; i++) { L[i] += wl[i] * amt; Rt[i] += wr[i] * amt; } };
  if (style === "tape") {
    addRev(1.6, wet); L = lp(L, 7500); Rt = lp(Rt, 7500);
    // wow + flutter: read through a wobbling delay line
    const oL = new Float32Array(len), oR = new Float32Array(len);
    for (let i = 0; i < len; i++) { const t = i / SR;
      const p = Math.max(0, i - ((.0018 * Math.sin(2 * Math.PI * .45 * t) + .00025 * Math.sin(2 * Math.PI * 6.1 * t)) * SR + 100));
      const i0 = Math.floor(p), f = p - i0, i1 = Math.min(i0 + 1, len - 1);
      oL[i] = L[i0] * (1 - f) + L[i1] * f; oR[i] = Rt[i0] * (1 - f) + Rt[i1] * f; }
    const hs = .006 * (1 + 2 * A.elements.water);
    const hissL = lp(new Float32Array(len).map(() => R2.g()), 5000), hissR = lp(new Float32Array(len).map(() => R2.g()), 5000);
    const crL = lp(new Float32Array(len).map(() => R2.u() > .9994 ? R2.g() * .15 : 0), 4000), crR = lp(new Float32Array(len).map(() => R2.u() > .9994 ? R2.g() * .15 : 0), 4000);
    for (let i = 0; i < len; i++) { L[i] = Math.tanh(oL[i] * 2) / 1.1 + hissL[i] * hs + crL[i]; Rt[i] = Math.tanh(oR[i] * 2) / 1.1 + hissR[i] * hs + crR[i]; }
  } else if (style === "blowout") {
    addRev(.7, wet * .5); L = hp(L, 28); Rt = hp(Rt, 28);
    for (const ch of [L, Rt]) {
      for (let i = 0; i < len; i++) ch[i] = Math.tanh(ch[i] * 1.8);
      const src = ch.slice();
      for (let i = 0; i < len; i++) { const c = Math.round(src[i - (i % 4)] * 24) / 24;     // 4x downsample + crush
        ch[i] = Math.max(-.92, Math.min(.92, .75 * src[i] + .25 * c)); }
    }
  } else {
    // static: brown-noise wall with the beat cut out of it, plus aspect drones
    let env = new Float32Array(len); for (let i = 0; i < len; i++) env[i] = Math.abs(L[i]) + Math.abs(Rt[i]);
    env = lp(env, 30); const srt = Float32Array.from(env).sort(), p60 = srt[Math.floor(len * .6)] + 1e-9;
    const wall = [0, 1].map(() => { let acc = 0; const w = new Float32Array(len); for (let i = 0; i < len; i++) { acc += R2.g(); w[i] = acc; }
      const h = hp(w, 40); let m = 1e-9; for (const x of h) m = Math.max(m, Math.abs(x)); return h.map(x => x / m); });
    const drone = new Float32Array(len);
    for (const a of A.aspects.slice(0, 8)) { const f = COUSTO[a.carrier] * (a.n % 2 ? 2 : 1);
      for (let i = 0; i < len; i++) { const t = i / SR; const gate = Math.sin(2 * Math.PI * a.n * t / bar) >= 0 ? 1 : 0;
        drone[i] += Math.sin(2 * Math.PI * f * t) * gate * a.tight * .15; } }
    for (let i = 0; i < len; i++) { const d = .35 * (1 - Math.sqrt(Math.min(1, Math.max(0, env[i] / p60))));
      L[i] += wall[0][i] * d + drone[i] * .8; Rt[i] += wall[1][i] * d + drone[i]; }
    addRev(2.5, wet);
    for (let i = 0; i < len; i++) { L[i] = Math.tanh(L[i] * 2.5); Rt[i] = Math.tanh(Rt[i] * 2.5); }
  }
  let m = 1e-9; for (let i = 0; i < len; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(Rt[i]));
  const g = .89 / m; for (let i = 0; i < len; i++) { L[i] *= g; Rt[i] *= g; }
  if (onProgress) onProgress(1);
  return { L, R: Rt, sec: len / SR };
}

/* ---------------------------------------------------------------- 4. exports */
function toWav(L, R) {                                         // 16-bit stereo PCM
  const n = L.length, buf = new ArrayBuffer(44 + n * 4), d = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); d.setUint32(4, 36 + n * 4, true); w(8, "WAVEfmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true);
  d.setUint16(22, 2, true); d.setUint32(24, SR, true); d.setUint32(28, SR * 4, true); d.setUint16(32, 4, true); d.setUint16(34, 16, true);
  w(36, "data"); d.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { d.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); d.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
  return buf;
}
const GM = { kick: 36, kick2: 35, snare: 38, rev: 40, hat: 42, ohat: 46, tick: 37, cusp: 75, tom: 45, crash: 49, sub: 41, wash: 52, stutter: 39 };
function toMidi(comp) {                                        // SMF type 0: drums ch10 (GM), keys ch1, bass ch2; drag kept in ticks
  const msgs = [];
  for (const e of comp.events) {
    const tick = Math.round((e.bar + e.t) * 1920), vel = Math.max(1, Math.round(e.vel * 127));
    const ch = e.voice === "keys" ? 0 : e.voice === "bass" ? 1 : 9;
    const notes = e.voice === "keys" ? comp.chord.map(c => 60 + c) : e.voice === "bass" ? [36 + e.pitch] : [GM[e.voice]];
    const ln = e.voice === "keys" ? 480 : e.voice === "bass" ? 240 : 60;
    for (const n of notes) { msgs.push([tick, 1, 0x90 | ch, n, vel]); msgs.push([tick + ln, 0, 0x80 | ch, n, 0]); }
  }
  msgs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [], vlq = v => { const b = [v & 0x7f]; while ((v >>= 7)) b.unshift((v & 0x7f) | 0x80); return b; };
  const us = Math.round(60e6 / comp.bpm);
  out.push(0, 0xff, 0x51, 3, us >> 16 & 255, us >> 8 & 255, us & 255);
  let last = 0; for (const [t, , st, n, v] of msgs) { out.push(...vlq(t - last), st, n, v); last = t; }
  out.push(0, 0xff, 0x2f, 0);
  const hdr = [77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 1, 224, 77, 84, 114, 107, out.length >>> 24 & 255, out.length >> 16 & 255, out.length >> 8 & 255, out.length & 255];
  return new Uint8Array([...hdr, ...out]);
}

/* ---------------------------------------------------------------- 5. reading
   The "why your beat sounds like this" text, assembled from the chart. No AI. */
function reading(A, comps) {
  const rs = SIGN_NAMES[A.rising], el = A.elements, mo = A.modes, pct = x => Math.round(x * 100);
  const out = [];
  out.push(`You rise in ${rs}, so every bar starts at 0° ${rs} and runs around the wheel from there. ${rs} is ruled by ${A.ruler}, rung ${CHALDEAN.indexOf(A.ruler) + 1} of 7 on the Chaldean ladder (Saturn slowest, Moon fastest), sitting at ${fmt(A.ruler_pos)}. That puts you at ${comps.tape.bpm} bpm on tape, ${comps.blowout.bpm} blown out and ${comps.static.bpm} in static.`);
  const sorted = Object.entries(el).sort((a, b) => b[1] - a[1]);
  const tie = sorted[0][1] - sorted[1][1] < 1e-9;
  out.push(`Element balance (big three counted triple): ${sorted.map(([k, v]) => `${k} ${pct(v)}%`).join(", ")}. ` +
    (tie ? `${sorted[0][0][0].toUpperCase() + sorted[0][0].slice(1)} and ${sorted[1][0]} are dead level, so the tie goes to your rising sign: ${A.dominant}. ` : `${A.dominant[0].toUpperCase() + A.dominant.slice(1)} leads. `) +
    `Your native style is ${A.native.toUpperCase()}. Your thinnest element is ${comps.tape.weak}, so the hats drop out wherever an empty ${comps.tape.weak} sign passes.`);
  const q = comps.tape.q;
  out.push(`Modality: cardinal ${pct(mo.cardinal)}%, fixed ${pct(mo.fixed)}%, mutable ${pct(mo.mutable)}%. On tape that sets the snap to ${q}, ${q < .7 ? "loose and late, leaning back" : q > .8 ? "fairly tight, pushing forward" : "middle of the road"}.`);
  const asp = A.aspects.slice(0, 5).map(a => a.n === 1 ? `${a.a} conjunct ${a.b} (orb ${a.orb}°): a flam on the ${VOICE[a.carrier]}`
    : `${a.a} ${a.name} ${a.b} (orb ${a.orb}°): the ${VOICE[a.carrier]} (${a.carrier}) repeats ${a.n} times around the bar`);
  const origin = Math.floor(A.asc / 30) * 30, tt = p => pmod(A.P[p] - origin, 360) / 360;
  const early = Object.keys(VOICE).filter(p => tt(p) < .125), late = Object.keys(VOICE).filter(p => tt(p) >= .875);
  const extra = [];
  if (early.length) extra.push(`Crowding the downbeat (first eighth of the bar): ${early.join(", ")}. Panned left, where the Ascendant sits on the chart.`);
  extra.push(late.length ? `In the last eighth of the bar, the pickup into the next one: ${late.join(", ")}.` : `Nothing sits in the last eighth of the bar, so there's a gap before each downbeat.`);
  extra.push(`Saturn at ${fmt(A.P.Saturn)} plays the snare there and again at its polar point ${fmt(A.P.Saturn + 180)}.`);
  const NN = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  extra.push(`Keys play your Sun, Moon and Venus signs as pitches (Aries = C, up by semitone): ${comps.tape.chord.map(c => NN[c]).join(" / ")}.`);
  return { paras: out, aspects: asp, extra };
}

root.NB = { SR, SIGNS, SIGN_NAMES, ELEMENTS, VOICE, STYLES, NATIVE, PLANETS, fmt, parsePos, norm, hash32,
  analyse, compose, render, toWav, toMidi, reading };
})(typeof self !== "undefined" ? self : globalThis);
