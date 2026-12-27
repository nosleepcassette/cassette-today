/* app.js: the page. Form -> chart (chart.js) -> hits (natalbeat.js) -> drum machine (rig.js)
   + the wheel, mixer, song, second chart, today's sky, tap-to-play, downloads and the clip.
   No network calls except loading this site's own files. */
{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STY = ["tape", "blowout", "static"];
const ELC = ["#ff8a3d", "#c8d64a", "#8ee6c0", "#7fb4ff"];               // fire earth air water
const VC = { kick: "#ffb000", kick2: "#ff5a36", snare: "#ffe27a", rev: "#ffe27a", hat: "#8ee6c0", ohat: "#8ee6c0", tick: "#7fb4ff",
  keys: "#ff8fd0", bass: "#ff8fd0", tom: "#c8d64a", crash: "#e9feff", stutter: "#c8d64a", wash: "#7fb4ff", sub: "#ff5a36" };
const RING = { wash: .22, sub: .26, kick: .30, kick2: .34, bass: .38, stutter: .42, snare: .46, rev: .50, tom: .54, keys: .58, tick: .62, ohat: .66, hat: .70, crash: .74 };
const PL = { Sun: "Su", Moon: "Mo", Mercury: "Me", Venus: "Ve", Mars: "Ma", Jupiter: "Ju", Saturn: "Sa", Uranus: "Ur", Neptune: "Ne", Pluto: "Pl", Node: "No", Lilith: "Li" };

/* ---------- birth form lives in birthform.js (shared with /chart) ---------- */
const readForm = BF.readForm, buildChart = BF.buildChart;

/* ---------- state ---------- */
let CH = null, AN = null, F1 = null, AN2 = null, F2 = null, NAME2 = "", LINKS = [], SKY = [], parts = [], actx = null, T = null, flashes = [], due = [], pairing = false, D = null;
const SONG = () => [["intro", 4, 12], ["verse", 8, 42], ["drop", 8, 85], ["verse", 8, 42], ["drop", 8, 100], ["outro", 4, 12]].map(([name, bars, busy]) => ({ name, bars, busy }));
const st = { start: "tape", kit: "tape", grid: 12, bpm: 90, busy: 60, loose: 0, dirt: 0, tone: 100, space: 0, noise: 0, wobble: 0,
  vol: Object.fromEntries(Rig.CHANNELS.map(c => [c[0], 0])), mute: {}, solo: {}, songOn: false, song: SONG(), sel: 0, two: false, balance: 50, sky: false, taps: [], rec: false };
const KNOBS = [
  ["bpm", "speed", 50, 200, v => `${v} bpm`],
  ["busy", "simple to busy", 0, 100, () => { const n = Rig.flat(parts, { ...st, songOn: false, busy: busyNow() }).length / 8; return `${Math.round(n)} hits a bar`; }],
  ["loose", "tight to loose", 0, 100, v => v ? `up to ${Math.round(v / 100 * 240000 / st.bpm / st.grid)} ms late` : "on the grid"],
  ["dirt", "dirt", 0, 100, v => `+${(20 * Math.log10(1 + 13 * (v / 100) ** 2)).toFixed(0)} dB drive`],
  ["tone", "dark to bright", 0, 100, v => { const f = 700 * 2 ** (v / 100 * 4.8); return f > 19000 ? "open" : `cuts above ${f < 1000 ? Math.round(f) + " Hz" : (f / 1000).toFixed(1) + " kHz"}`; }],
  ["space", "space", 0, 100, v => `${v}%`], ["noise", "noise", 0, 100, v => `${v}%`], ["wobble", "wobble", 0, 100, v => `${v}%`]];
const busyNow = () => st.songOn ? st.song[st.sel].busy : st.busy;

function make(f, link) {
  stop(); $("err").textContent = "";
  F1 = f; CH = buildChart(f); AN = NB.analyse(CH); AN2 = F2 = null; Rig.forget();
  Object.assign(st, { mute: {}, solo: {}, songOn: false, song: SONG(), sel: 0, two: false, balance: 50, sky: false, taps: [], rec: false });
  for (const k in st.vol) st.vol[k] = 0;
  $("who").textContent = f.name || "your chart";
  $("whosub").textContent = `${NB.SIGN_NAMES[AN.rising]} rising${CH.timeKnown ? "" : " (solar chart, no birth time)"}, ruled by ${AN.ruler}. Starts on ${AN.native}, from your chart's strongest element.`;
  const R = NB.reading(AN, Object.fromEntries(STY.map(s => [s, NB.compose(AN, s)])));
  $("read").innerHTML = (CH.timeKnown ? "" : `<p>No birth time, so this is a solar chart: your Sun sits on the Ascendant and the houses run in equal 30° steps from it. Your Moon could be up to ~6° off. Add a time for the real thing.</p>`)
    + R.paras.map(p => `<p>${esc(p)}</p>`).join("") + `<ul>${R.extra.map(a => `<li>${esc(a)}</li>`).join("")}</ul>`;
  $("result").style.display = "block"; $("tochart").href = "../chart/" + BF.hashFor(f);
  start(AN.native); if (link) applyLink(link);
  $("result").scrollIntoView({ behavior: "smooth", block: "start" });
}
/* tape, blowout and static are starting points: they set the kit, grid and every knob, then it's yours */
function start(s) {
  st.start = s; Object.assign(st, Rig.STARTS[s]); st.bpm = Math.round(tempo(s)); compose(); useKit(st.kit);
}
const tempo = s => { const a = NB.compose(AN, s).bpm; return AN2 ? (a + NB.compose(AN2, s).bpm) / 2 : a; };

/* ---------- parts: you, the second person, today's sky, your taps ---------- */
function compose() {
  D = NB.compose(AN, st.start, { grid: st.grid }); LINKS = [];
  parts = [{ who: 0, comp: D, bars: Rig.byBar(D.events) }];
  if (AN2) {
    const c = NB.compose(AN2, st.start, { grid: st.grid, asc: AN.asc, second: true });
    LINKS = touch(AN.P, AN2.P, 3).slice(0, 6);
    for (const l of LINKS) {                                   // where the charts touch, both drums land together in the middle
      const own = (cp, p) => cp.events.filter(e => e.planet === p && e.why.startsWith(p + " ") && /\d/.test(e.why[p.length + 1]));
      const mine = own(D, l.a), theirs = own(c, l.b);
      mine.forEach((m, i) => { const o = theirs[i]; if (!o || o.both) return; m.both = o.both = true; o.s = m.s; o.f = m.f; o.t = m.t; m.vel = o.vel = 1; m.need = o.need = Math.min(m.need, o.need, .2); o.why = m.why = tagOf(l); });
    }
    parts.push({ who: 1, comp: c, bars: Rig.byBar(c.events) });
  }
  SKY = [];
  if (st.sky) {
    const now = CHART.chart(new Date(), +F1.lat, +F1.lon).P; SKY = touch(now, AN.P, 2).slice(0, 5);
    const ev = []; for (const l of SKY) for (let b = 0; b < 8; b++) for (let k = 0; k < l.n; k++) {
      const lon = now[l.a] + k * 360 / l.n, p = place(lon);
      ev.push({ bar: b, ...p, voice: NB.VOICE[l.a], vel: k ? .5 : .85, planet: l.a, pan: -Math.cos((lon - AN.asc) * Math.PI / 180), pitch: Math.floor(NB.norm(lon) / 30), need: 0, h: 1, why: tagOf(l) }); }
    parts.push({ who: 2, comp: D, bars: Rig.byBar(ev) });
  }
  parts.push({ who: 3, comp: D, bars: Rig.byBar(st.taps.map(e => ({ ...e, ...regrid(e) }))) });
  drawWheel(); lists(); refresh();
}
const place = lon => { const x = NB.norm(lon - Math.floor(AN.asc / 30) * 30) / 360 * st.grid, s = Math.floor(x); return { t: x / st.grid, s, f: x - s }; };
const regrid = e => { const x = e.at * st.grid, s = Math.floor(x + 1e-9); return { t: e.at, s, f: Math.max(0, x - s) }; };
function touch(P, Q, orb) {                                      // aspects from one set of planets to another, tightest first
  const out = [];
  for (const a of NB.PLANETS) for (const b of NB.PLANETS) for (const [name, ang, n] of NB.ASPECTS) { if (n > 4) continue;
    const o = Math.abs(NB.sep(P[a], Q[b]) - ang); if (o <= orb) out.push({ a, b, name, n, orb: o }); }
  out.sort((x, y) => x.orb - y.orb); const A = new Set(), B = new Set();
  return out.filter(l => !A.has(l.a) && !B.has(l.b) && A.add(l.a) && B.add(l.b));
}
const tagOf = l => SKY.includes(l) || st.sky && !LINKS.includes(l) ? `today: ${l.a} ${l.name} your ${l.b} (orb ${l.orb.toFixed(1)}°)` : `your ${l.a} ${l.name} ${NAME2} ${l.b} (orb ${l.orb.toFixed(1)}°)`;
function lists() {
  $("links").innerHTML = LINKS.map(l => `<li>${esc(tagOf(l))}</li>`).join("") || (AN2 ? "<li>No close contacts between these two charts, so the beats just run side by side.</li>" : "");
  $("skylist").innerHTML = SKY.map(l => `<li>${esc(tagOf(l))}: ${esc(NB.VOICE[l.a])}${l.n > 1 ? ` ${l.n} times a bar` : ""}</li>`).join("") || (st.sky ? "<li>Nothing in today's sky is within 2° of your planets, so the beat is the same as your birth chart.</li>" : "");
  $("balrow").hidden = !AN2; $("unpair").hidden = !AN2; $("pair").textContent = AN2 ? "change the second chart" : "add a second chart";
  $("sky").setAttribute("aria-pressed", st.sky); $("who").textContent = (F1.name || "your chart") + (AN2 ? ` + ${NAME2.replace(/^their$/, "them").replace(/'s$/, "")}` : "");
}

/* ---------- controls ---------- */
const press = (list, cur, data, name = x => x) => list.map(x => `<button type="button" data-${data}="${x}" aria-pressed="${x === cur}">${name(x)}</button>`).join("");
$("knobs").innerHTML = KNOBS.map(([k, n, lo, hi]) => `<label class="knob"><span>${n}</span><output id="o-${k}"></output><input type="range" id="k-${k}" min="${lo}" max="${hi}" step="1"></label>`).join("");
$("mix").innerHTML = Rig.CHANNELS.map(([p]) => { const n = p === "Asc" ? "Rising" : p[0].toUpperCase() + p.slice(1);
  return `<div class="strip" data-p="${p}"><button type="button" class="hear" title="Hear it"><b>${n}</b><span></span></button><input type="range" min="-30" max="8" step="1" aria-label="${n} volume"><button type="button" class="m" aria-label="Mute ${n}">M</button><button type="button" class="s" aria-label="Solo ${n}">S</button></div>`; }).join("");
const strips = Object.fromEntries([...document.querySelectorAll(".strip")].map(el => [el.dataset.p, el]));
function refresh() {                                             // put the state on the page and into the running machine
  $("tabs").innerHTML = press(STY, st.start, "s", x => x + (AN.native === x ? '<span class="n">native</span>' : ""));
  $("kits").innerHTML = press(Object.keys(Rig.KITS), st.kit, "kit", x => ({ tape: "tape synth", blowout: "808 synth", static: "static synth", commander: "Hip Commander", rainbow: "Rainbow Collage", drives: "Drive Array" }[x]));
  $("grids").innerHTML = press([12, 16, 48], st.grid, "grid", x => ({ 12: "12 triplet", 16: "16 straight", 48: "48 free" }[x]));
  for (const [k, , , , f] of KNOBS) { const v = k === "busy" ? busyNow() : st[k]; $("k-" + k).value = v; $("o-" + k).textContent = f(v); }
  for (const [p, v] of Rig.CHANNELS) { const [h, r, m, s] = strips[p].children; h.lastChild.textContent = v === "stutter" ? "repeats the last hit" : Rig.soundName(st.kit, v); r.value = st.vol[p]; r.title = `${st.vol[p]} dB`;
    m.setAttribute("aria-pressed", !!st.mute[p]); s.setAttribute("aria-pressed", !!st.solo[p]); }
  $("songon").setAttribute("aria-pressed", st.songOn); $("songrow").hidden = !st.songOn; $("bal").value = st.balance;
  $("secs").innerHTML = st.song.map((x, i) => `<button type="button" data-i="${i}" aria-pressed="${i === st.sel}" style="flex-grow:${x.bars}">${esc(x.name)}<small>${x.bars} bars</small><i style="height:${x.busy}%"></i></button>`).join("");
  $("rec").setAttribute("aria-pressed", st.rec); $("undo").disabled = $("wipe").disabled = !st.taps.length;
  $("meta").innerHTML = `<b>${st.bpm}</b> bpm · ${st.grid} steps<br>${st.songOn ? `${Rig.songBars(st)} bar song, ${clock(Rig.songBars(st) * 240 / st.bpm)}` : `8 bars, ${clock(1920 / st.bpm)} loop`}`;
  scoreTables(); if (T) T.set(st); deckState();
}
const clock = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
function audio() {
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}   // iPhones: play even with the ringer off
  return actx = actx || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
}
async function useKit(k) {
  st.kit = k; $("beat-play").disabled = false; refresh();
  if (Rig.KITS[k] !== "samples") return;
  $("kitnote").textContent = "loading…";
  try { await Rig.loadKit(audio(), k); $("kitnote").textContent = ""; } catch (e) { console.error(e); $("kitnote").textContent = "Couldn't load that kit. Check your connection and tap it again."; }
  refresh();
}
const on = (id, ev, f) => $(id).addEventListener(ev, f), pick = (id, sel, f) => on(id, "click", e => { const b = e.target.closest(sel); if (b) f(b); });
pick("tabs", "[data-s]", b => start(b.dataset.s)); pick("kits", "[data-kit]", b => useKit(b.dataset.kit));
pick("grids", "[data-grid]", b => { st.grid = +b.dataset.grid; compose(); });
on("knobs", "input", e => { const k = e.target.id.slice(2), v = +e.target.value; if (k === "busy" && st.songOn) st.song[st.sel].busy = v; else st[k] = v; refresh(); });
on("mix", "input", e => { st.vol[e.target.closest(".strip").dataset.p] = +e.target.value; refresh(); });
on("mix", "click", e => { const b = e.target.closest("button"); if (!b) return; const p = b.parentNode.dataset.p;
  if (b.className === "hear") return tap(p); const k = b.className === "m" ? "mute" : "solo"; st[k][p] = !st[k][p]; refresh(); });
on("bal", "input", e => { st.balance = +e.target.value; refresh(); });
on("sky", "click", () => { st.sky = !st.sky; compose(); });

/* ---------- song mode ---------- */
on("songon", "click", () => { st.songOn = !st.songOn; if (T) play(); refresh(); });
pick("secs", "[data-i]", b => { st.sel = +b.dataset.i; refresh(); });
const NAMES = ["intro", "verse", "drop", "break", "outro"];
pick("secedit", "[data-do]", b => { const x = st.song[st.sel], d = b.dataset.do;
  if (d === "name") x.name = NAMES[(NAMES.indexOf(x.name) + 1) % NAMES.length];
  if (d === "less") x.bars = Math.max(1, x.bars > 4 ? x.bars - 4 : x.bars - 1);
  if (d === "more") x.bars = Math.min(32, x.bars < 4 ? x.bars + 1 : x.bars + 4);
  if (d === "add" && st.song.length < 12) { st.song.splice(st.sel + 1, 0, { ...x }); st.sel++; }
  if (d === "cut" && st.song.length > 1) { st.song.splice(st.sel, 1); st.sel = Math.min(st.sel, st.song.length - 1); }
  refresh(); });

/* ---------- second chart ---------- */
function pairMode(yes) { pairing = yes; $("go").textContent = yes ? "add their chart" : "make my beat"; $("pairnote").hidden = !yes; }
on("pair", "click", () => { pairMode(true); for (const id of ["nm", "pl", "lat", "lon"]) $(id).value = ""; BF.DATE.set(""); BF.TIME.set(""); $("notime").checked = false; $("hint").textContent = "";
  $("form").scrollIntoView({ behavior: "smooth", block: "start" }); });
on("nopair", "click", async () => { pairMode(false); await BF.fill(BF.pack(F1)); $("result").scrollIntoView({ behavior: "smooth", block: "start" }); });
on("unpair", "click", () => { AN2 = F2 = null; st.two = false; st.bpm = Math.round(tempo(st.start)); compose(); });
function setSecond(f) { F2 = f; AN2 = NB.analyse(buildChart(f)); NAME2 = f.name ? f.name + "'s" : "their"; st.two = true; st.bpm = Math.round(tempo(st.start)); Rig.forget(); compose(); }

/* ---------- play it yourself: tap a planet on the wheel (or its name in the mixer) ---------- */
async function tap(p) {
  const c = audio(); await c.resume(); const v = Rig.CHANNELS.find(x => x[0] === p)[1], lon = AN.P[p] ?? AN.asc;
  const e = { bar: 0, voice: v, planet: p, vel: 1, pan: 0, pitch: Math.floor(NB.norm(lon) / 30), need: 0, who: 3, why: `you, on ${p}`, comp: D };
  if (T) { Rig.play(T.rig, st, e, c.currentTime + .004, 240 / st.bpm);
    if (st.rec) { const x = T.pos(), abs = Math.floor(x); let b = (st.songOn ? Rig.section(st, abs).bar : abs) % 8, at = x - abs;
      if (st.loose < 50) { at = Math.round(at * st.grid) / st.grid; if (at >= 1) { at = 0; b = (b + 1) % 8; } }
      st.taps.push({ ...e, comp: undefined, bar: b, at, need: 0 }); due.push({ skip: abs, b, at }); parts[parts.length - 1].bars = Rig.byBar(st.taps.map(q => ({ ...q, ...regrid(q) }))); refresh(); } }
  else { const r = Rig.build(c, st); r.out.connect(c.destination); Rig.play(r, { ...st, noise: 0 }, e, c.currentTime + .01, 240 / st.bpm); setTimeout(() => r.out.disconnect(), 3000); }
  flashes.push({ e, x: lon, born: performance.now() });
}
on("wh", "pointerdown", e => { const g = e.target.closest("[data-pad]"); if (g) tap(g.dataset.pad); });
on("rec", "click", () => { st.rec = !st.rec; if (st.rec && !T) play(); refresh(); });
on("undo", "click", () => { st.taps.pop(); compose(); }); on("wipe", "click", () => { st.taps = []; compose(); });

/* ---------- the score: where each body lands in bar 1, in real units ---------- */
function scoreTables() {
  const G = D.grid, q = 1 - st.loose / 100, bar = 240 / st.bpm, o = Math.floor(AN.asc / 30) * 30;
  const angVel = { 1: 1, 4: 1, 7: 1, 10: 1, 2: .85, 5: .85, 8: .85, 11: .85 };
  const panTxt = x => Math.abs(x) < .05 ? "C" : (x < 0 ? "L " : "R ") + Math.round(Math.abs(x) * 100);
  const rows = [["Asc", AN.asc, "kick"], ...Object.entries(NB.VOICE).map(([p, v]) => [p, AN.P[p], v])].map(([p, lon, v]) => {
    const isAsc = p === "Asc";
    const t = isAsc ? 0 : (((lon - o) % 360) + 360) % 360 / 360, slot = Math.floor(t * G), frac = t * G - slot;
    const vel = isAsc ? 1 : (angVel[AN.house[p]] ?? .72);
    const pan = isAsc ? -.8 : -Math.cos(((lon - AN.asc) % 360) * Math.PI / 180) * .8;
    return [t, `<tr><td>${esc(p)}</td><td>${isAsc ? NB.fmt(o) : NB.fmt(lon)}</td><td>${isAsc ? "1" : AN.house[p]}</td><td>${esc(v)}</td><td class="n">${slot + 1}/${G}</td><td class="n">${(frac * (1 - q) / G * bar * 1000).toFixed(0)} ms</td><td class="n">${(20 * Math.log10(vel)).toFixed(1)} dB</td><td class="n">${panTxt(pan)}</td></tr>`];
  }).sort((a, b) => a[0] - b[0]).map(r => r[1]).join("");
  $("score").innerHTML = `<thead><tr><th>body</th><th>position</th><th>house</th><th>drum</th><th class="n">step</th><th class="n">late by</th><th class="n">level</th><th class="n">pan</th></tr></thead><tbody>${rows}</tbody>`;
  const nb = D.phrase.length;
  const asp = AN.aspects.slice(0, 10).map(a => {
    const tag = a.n === 1 ? `flam: ${a.a} conjunct ${a.b} (` : `${a.a} ${a.name} ${a.b} (`;
    const bars = new Set(D.events.filter(e => e.why.startsWith(tag)).map(e => e.bar)).size;
    return `<tr><td>${esc(a.a)} ${esc(a.name)} ${esc(a.b)}</td><td class="n">${a.orb.toFixed(2)}°</td><td>${esc(NB.VOICE[a.carrier])} (${esc(a.carrier)})</td><td class="n">${a.n === 1 ? "flam" : a.n + " per bar"}</td><td class="n">${bars} of ${nb} bars</td></tr>`;
  }).join("");
  $("asp").innerHTML = asp ? `<thead><tr><th>aspect</th><th class="n">orb</th><th>repeated drum</th><th class="n">hits</th><th class="n">plays in</th></tr></thead><tbody>${asp}</tbody>` : "";
}

/* ---------- wheel ---------- */
const C = 250, RR = 230;
const xy = (deg, r) => { const a = (180 + deg - AN.asc) * Math.PI / 180; return [C + RR * r * Math.cos(a), C - RR * r * Math.sin(a)]; };
function drawWheel() {
  const o = Math.floor(AN.asc / 30) * 30; let s = "";
  s += `<circle cx="${C}" cy="${C}" r="${RR}" fill="rgba(0,0,0,.35)" stroke="var(--accent)" stroke-opacity=".6"/><circle cx="${C}" cy="${C}" r="${RR * .8}" fill="none" stroke="var(--border)"/>`;
  for (let i = 0; i < 12; i++) { const [x1, y1] = xy(i * 30, .8), [x2, y2] = xy(i * 30, 1), [tx, ty] = xy(i * 30 + 15, .9);
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--border)"/><text x="${tx}" y="${ty + 6}" fill="${ELC[i % 4]}" font-size="20" text-anchor="middle" font-family="VT323">${NB.SIGNS[i]}</text>`; }
  for (let k = 0; k < 4; k++) { const [x, y] = xy(o + k * 90, .8), [x0, y0] = xy(o + k * 90, .12); s += `<line x1="${x0}" y1="${y0}" x2="${x}" y2="${y}" stroke="var(--border)" stroke-dasharray="3 5"/>`; }
  const [bx, by] = xy(o, 1.05); s += `<text x="${bx}" y="${by + 7}" fill="var(--accent)" font-size="26" font-family="VT323" text-anchor="middle">1</text>`;
  // aspects are wires between the planets (like the NSC sigil); each one lights when its drum hits
  (AN2 ? [] : AN.aspects.slice(0, 10)).forEach(a => { if (AN.P[a.a] == null || AN.P[a.b] == null || a.n === 1) return;
    const [x1, y1] = xy(AN.P[a.a], .8), [x2, y2] = xy(AN.P[a.b], .8);
    s += `<line class="trace${a.n === 2 || a.n === 4 ? " sharp" : ""}" data-tag="${esc(`${a.a} ${a.name} ${a.b} (`)}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${a.n >= 5 ? ' stroke-dasharray="6 5"' : ""}/>`; });
  for (const [p, ab] of Object.entries(PL)) { const lon = AN.P[p], [x, y] = xy(lon, .8), [lx, ly] = xy(lon, .7);
    s += `<circle class="pad" cx="${x}" cy="${y}" r="7"/><circle cx="${x}" cy="${y}" r="2.5" fill="var(--fg)"/><text x="${lx}" y="${ly + 5}" fill="#e9feff" fill-opacity=".75" font-size="15" text-anchor="middle" font-family="VT323">${ab}</text>`; }
  LINKS.forEach(l => { const [x1, y1] = xy(AN.P[l.a], .8), [x2, y2] = xy(AN2.P[l.b], .52); s += `<line class="trace link" data-tag="${esc(tagOf(l))}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; });
  if (AN2) for (const [p, ab] of Object.entries(PL)) { const [x, y] = xy(AN2.P[p], .52), [lx, ly] = xy(AN2.P[p], .43);     // their planets, on an inner ring
    s += `<circle class="pad two" cx="${x}" cy="${y}" r="6"/><text x="${lx}" y="${ly + 5}" fill="var(--side)" font-size="14" text-anchor="middle">${ab}</text>`; }
  for (const p in PL) { const [x, y] = xy(AN.P[p], .8); s += `<circle class="hit" data-pad="${p}" cx="${x}" cy="${y}" r="23"><title>${p}: ${NB.VOICE[p]}</title></circle>`; }
  s += `<g id="fx" pointer-events="none"></g><line id="hand" x1="${C}" y1="${C}" x2="${C}" y2="${C}" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round"/><circle cx="${C}" cy="${C}" r="5" fill="var(--accent)"/>`;
  $("wh").innerHTML = s;
}
function hand(t) { const o = Math.floor(AN.asc / 30) * 30, [x, y] = xy(o + t * 360, .97), h = $("hand"); if (h) { h.setAttribute("x2", x); h.setAttribute("y2", y); } }

/* ---------- playback ---------- */
function play(extra) {
  stop(); const c = audio(); c.resume(); due = [];
  T = Rig.transport(c, () => ({ parts, s: st }), (e, at) => due.push({ e, at }));
  if (extra) T.rig.out.connect(extra);
  $("beat-play").textContent = "STOP"; deckState();
}
function stop() { if (T) T.stop(); T = null; $("beat-play").textContent = "PLAY"; if (AN) deckState(); }
on("beat-play", "click", () => T ? stop() : play());
document.addEventListener("keydown", e => { if (e.key === " " && AN && !e.target.closest("input,button,select,a,summary")) { e.preventDefault(); T ? stop() : play(); } });
const nth = n => n + (["", "st", "nd", "rd"][n] || "th");
function tick() {
  if (AN) {
    if (T) {
      const p = T.pos(), abs = Math.max(0, Math.floor(p)), t = p - abs, total = st.songOn ? Rig.songBars(st) : 8;
      if (p >= 0) {
        hand(t); $("prog").style.width = (p % total) / total * 100 + "%"; deckLine(abs + 1);
        const o = Math.floor(AN.asc / 30) * 30;
        due = due.filter(d => { if (!d.e || d.at > p) return !!d.e; const e = d.e; if (e.voice === "cusp") return false;
          flashes.push({ e, x: o + e.t * 360, born: performance.now() });
          if (e.voice !== "hat") { const el = document.createElement("div"); el.innerHTML = `<i style="color:${VC[e.voice] || "#e9feff"}">${esc(e.voice)}</i>${esc(e.why)}`; $("log").prepend(el); while ($("log").children.length > 14) $("log").lastChild.remove(); }
          return false; });
        const sec = st.songOn ? Rig.section(st, abs) : null, h = D.phrase[(sec ? sec.bar : abs) % 8], plain = (sec ? sec.busy : st.busy) < 30 || h === 1;
        $("barinfo").textContent = `${sec ? `${sec.name}, bar ${sec.bar + 1} of ${sec.bars}` : `bar ${abs % 8 + 1} of 8`}: ${plain ? "your natal chart" : `your ${nth(h)}-harmonic chart (every longitude ×${h})`}`;
      }
    }
    const now = performance.now(); flashes = flashes.filter(f => now - f.born < 500); const k = f => 1 - (now - f.born) / 500;
    for (const w of document.querySelectorAll(".trace")) { const v = Math.max(0, ...flashes.filter(f => f.e.why.startsWith(w.dataset.tag)).map(k)); w.style.strokeOpacity = .38 + .62 * v; w.style.strokeWidth = 1 + 3 * v; }
    for (const p in strips) { const v = Math.max(0, ...flashes.filter(f => Rig.channelOf(f.e.planet) === p).map(f => f.e.vel * k(f))); strips[p].style.setProperty("--lv", v.toFixed(2)); }
    deckMotion(now);
    const fx = $("fx"); if (fx) fx.innerHTML = flashes.map(f => { const [x, y] = xy(f.x, f.e.who === 3 ? .8 : RING[f.e.voice] || .6);
      return `<circle cx="${x}" cy="${y}" r="${4 + 10 * f.e.vel * k(f)}" fill="${VC[f.e.voice] || "#e9feff"}" opacity="${(.25 + .75 * f.e.vel) * k(f)}"/>`; }).join("");
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/* ---------- the NSC-86 plays the beat ----------
   Once there's a chart, the deck's own keys work it: play, stop, and prev/next change the starting point.
   The tape is labelled with the chart, a reel turns once a bar and the meters follow the drums.
   This only overrides the deck on this page; ../deck/deck.js itself isn't changed. */
const deck = { keys: {}, reels: [], meters: [] };
addEventListener("DOMContentLoaded", () => {                     // deck.js is deferred, so its handlers exist by now
  for (const id of ["back", "stop", "play", "forward"]) deck.keys[id] = $(id);
  deck.reels = [...document.querySelectorAll(".tape-door b")]; deck.meters = [...document.querySelectorAll(".meters span")];
  deck.label = document.querySelector(".tape-door span");
});
function deckTake() {
  const k = deck.keys; if (!k.play || deck.on) return; deck.on = true;
  if (window.NSC) NSC.reels = false;                             // the reels follow the beat now, not the idle timer
  const step = by => start(STY[(STY.indexOf(st.start) + by + 3) % 3]);
  const set = (b, name, fn) => { b.title = name; b.setAttribute("aria-label", name); b.onclick = fn; };
  set(k.play, "Play the beat", () => T || play()); set(k.stop, "Stop the beat", stop);
  set(k.back, "Previous starting point", () => step(-1)); set(k.forward, "Next starting point", () => step(1));
  pocket(); addEventListener("resize", pocket);
}
/* On a phone the rack is hidden, so once there's a chart the screen gives up some height and the deck
   sits under it: the cassette on the left, the keys on the right. The art is cut from the wide drawing. */
const small = matchMedia("(max-width:920px),(max-height:540px)");
function pocket() {
  const on = small.matches && innerHeight >= 560, H = 100, W = Math.min(innerWidth - 20, 440), st = document.body.style;
  document.body.classList.toggle("pocket", on); window.nscReserve = on ? H + 8 : 0;
  const door = document.querySelector(".tape-door"), eject = document.querySelector(".transport [data-tapes]");
  for (const [b, fn, name] of [[door, () => T ? stop() : play(), "Play or stop the beat"], [eject, eject0, "Eject: make another chart"]]) {
    b.nsc = b.nsc || { fn: b.onclick, name: b.getAttribute("aria-label") };
    b.onclick = on ? fn : b.nsc.fn; b.setAttribute("aria-label", on ? name : b.nsc.name); b.title = on ? name : b.nsc.name;
  }
  if (window.nscFit) nscFit();
  if (!on) return;
  const a = H / 36, kx = 50 * a + 6, b = (W - kx) / 68, dx = (innerWidth - W) / 2, kh = 18 * b;
  for (const [k, v] of Object.entries({ a, b, dx, kx: dx + kx })) st.setProperty("--" + k, v + "px");
  st.setProperty("--dy", `calc(100dvh - ${48 + H}px)`); st.setProperty("--ky", `calc(100dvh - ${48 + kh}px)`);
  if (!deck.box) {
    const cut = (x, y, w, h) => window.NSCWide.slice(y, y + h).map(row => { let at = 0, out = "";
      for (const [v, s] of row) { const t = s.slice(Math.max(0, x - at), Math.max(0, x + w - at)); at += s.length; if (t) out += `<span style="color:rgb(${v},${v},${v})">${t}</span>`; }
      return out; }).join("\n");
    deck.box = document.createElement("div"); deck.box.id = "pocket"; deck.box.setAttribute("aria-hidden", "true");
    deck.box.innerHTML = `<div class="door"><pre>${cut(270, 69, 50, 18)}</pre></div><div class="keys"><pre>${cut(270, 87, 68, 9)}</pre></div><p></p>`;
    document.getElementById("apparatus").after(deck.box);
  }
  const [dr, ks, p] = deck.box.children;
  const put = (el, x, y, w, h, u) => { el.style.cssText = `left:${x}px;top:${y}px;width:${w * u}px;height:${h * u}px`; el.firstChild.style.transform = `scale(${u / 8})`; };
  put(dr, 0, 0, 50, 36, a); put(ks, kx, H - kh, 68, 18, b); p.style.cssText = `left:${kx + 3 * b}px;top:6px`;
}
function eject0() { stop(); $("form").scrollIntoView({ behavior: "smooth", block: "start" }); }
function deckState() {
  if (!AN) return; deckTake();
  if (deck.label) deck.label.textContent = `${NB.SIGNS[AN.rising].toUpperCase()} \u00a0•\u00a0 ${Math.round(st.bpm)}`;
  if (deck.keys.play) deck.keys.play.setAttribute("aria-pressed", !!T);
  deckLine(T ? 1 : 0);
}
function deckLine(bar) { const sec = st.songOn && T ? Rig.section(st, bar - 1) : null, t = sec ? `${sec.name} ${sec.bar + 1}/${sec.bars}` : bar ? `${st.kit} ${(bar - 1) % 8 + 1}/8` : st.kit; if (deck.box && deck.line !== t) deck.box.lastChild.textContent = deck.line = t; }
function deckMotion(now) {
  if (!T || !(window.deckControls ? deckControls.motion() : true)) return;
  const turn = Math.max(0, T.pos()) * 360;
  deck.reels.forEach(r => r.style.transform = `rotate(${Math.round(turn / 22.5) * 22.5}deg)`);
  const low = /^(kick|kick2|sub|bass|tom)$/;                     // top meter: low drums, bottom meter: the rest
  deck.meters.forEach((m, i) => { const v = Math.max(0, ...flashes.filter(f => low.test(f.e.voice) === (i === 0)).map(f => f.e.vel * (1 - (now - f.born) / 500)));
    m.textContent = "▮".repeat(1 + Math.round(v * 4)); });
}

/* ---------- downloads + share ---------- */
const slug = s => (s || "you").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "you";
const base = () => `natal-beat-${slug(F1.name)}${AN2 ? "-and-" + slug(F2.name || "them") : ""}-${st.kit}-${st.bpm}bpm`;
function save(blob, name) { const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); }
const wav = ([L, R]) => new Uint8Array(NB.toWav(L, R));
async function job(btn, busy, fn) { const b = $(btn), was = b.textContent; b.disabled = true; b.textContent = busy; await new Promise(r => setTimeout(r, 30));
  try { await fn(x => b.textContent = x); } catch (e) { console.error(e); $("sharenote").textContent = "That download failed. Try again, or with a shorter song."; } b.disabled = false; b.textContent = was; }
on("dlwav", "click", () => job("dlwav", "mixing…", async () => { await Rig.loadKit(audio(), st.kit); save(new Blob([wav(await Rig.render(parts, st))], { type: "audio/wav" }), base() + ".wav"); }));
on("dlstems", "click", () => job("dlstems", "splitting…", async say => {
  await Rig.loadKit(audio(), st.kit); const files = [], used = new Set(Rig.flat(parts, st).map(e => Rig.channelOf(e.planet))), list = Rig.CHANNELS.filter(([p]) => used.has(p) && !st.mute[p]);
  for (const [i, [p, v]] of list.entries()) { say(`track ${i + 1} of ${list.length}`); files.push([`${String(i + 1).padStart(2, "0")} ${p === "Asc" ? "rising" : p.toLowerCase()} ${Rig.soundName(st.kit, v)} ${st.bpm}bpm.wav`, wav(await Rig.render(parts, st, p))]); }
  save(zip(files), base() + "-tracks.zip"); $("sharenote").textContent = "Tracks are all the same length, so line them up at bar 1. They're clean: dirt, space and noise stay on the full mix."; }));
on("dlmid", "click", () => save(new Blob([NB.toMidi({ ...D, bpm: st.bpm, events: Rig.flat(parts, st) })], { type: "audio/midi" }), base() + ".mid"));
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
function zip(files) {                                            // plain uncompressed zip
  const out = [], dir = []; let at = 0; const enc = new TextEncoder();
  for (const [name, d] of files) { let c = ~0; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ c >>> 8; c = ~c >>> 0;
    const n = enc.encode(name), mk = (sig, extra) => { const h = new DataView(new ArrayBuffer(extra ? 46 : 30)); let o = 0; const w = (v, s) => { s === 2 ? h.setUint16(o, v, true) : h.setUint32(o, v, true); o += s; };
      w(sig, 4); if (extra) w(20, 2); w(20, 2); w(0x800, 2); w(0, 2); w(0, 2); w(0x5b9b, 2); w(c, 4); w(d.length, 4); w(d.length, 4); w(n.length, 2); w(0, 2); if (extra) { w(0, 2); w(0, 2); w(0, 2); w(0, 4); w(at, 4); } return h.buffer; };
    dir.push(mk(0x02014b50, true), n); out.push(mk(0x04034b50), n, d); at += 30 + n.length + d.length; }
  const size = dir.reduce((s, x) => s + x.byteLength, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...out, ...dir, e.buffer], { type: "application/zip" });
}
// the link carries the birth data plus where you left the machine
const KEYS = ["bpm", "busy", "loose", "dirt", "tone", "space", "noise", "wobble", "balance"];
const linkOf = () => `${BF.hashFor(F1)}${F2 ? "&b2=" + encodeURIComponent(BF.pack(F2)) : ""}&m=${[st.start, st.kit, st.grid, ...KEYS.map(k => st[k]), Rig.CHANNELS.map(([p]) => st.mute[p] ? "m" : st.vol[p] + 30).join("-"), st.songOn ? st.song.map(x => `${x.name}-${x.bars}-${x.busy}`).join("_") : ""].join(".")}`;
function applyLink(h) {
  const b2 = /&b2=([^&]+)/.exec(h), m = /&m=([^&]+)/.exec(h);
  try { if (b2) { const [date, time, lat, lon, tz, name] = decodeURIComponent(b2[1]).split("|"); setSecond(BF.unpack(date, time, lat, lon, tz, name)); } } catch (e) { console.error(e); }
  if (!m) return; const v = m[1].split("."), num = (x, lo, hi, d) => Number.isFinite(+x) ? Math.max(lo, Math.min(hi, +x)) : d;
  if (!STY.includes(v[0]) || !Rig.KITS[v[1]]) return; st.start = v[0]; st.grid = [12, 16, 48].includes(+v[2]) ? +v[2] : 16;
  KEYS.forEach((k, i) => st[k] = k === "bpm" ? num(v[3 + i], 50, 200, 100) : num(v[3 + i], 0, 100, 50));
  (v[12] || "").split("-").forEach((x, i) => { const c = Rig.CHANNELS[i]; if (!c) return; if (x === "m") st.mute[c[0]] = true; else st.vol[c[0]] = num(x, 0, 38, 30) - 30; });
  if (v[13]) { const s = v[13].split("_").slice(0, 12).map(x => x.split("-")).filter(x => NAMES.includes(x[0])).map(([name, b, y]) => ({ name, bars: num(b, 1, 32, 8) | 0 || 8, busy: num(y, 0, 100, 50) })); if (s.length) { st.song = s; st.songOn = true; } }
  compose(); useKit(v[1]);
}
on("share", "click", async () => {
  try { history.replaceState(null, "", linkOf()); await navigator.clipboard.writeText(location.href);
    $("sharenote").textContent = `Link copied, with your settings. Heads up: it contains the birth data${F2 ? " for both of you" : ""}, so share it like you'd share a birthday.`;
  } catch (e) { $("sharenote").textContent = "Couldn't copy here; the link is in the address bar."; }
});

/* ---------- clip: a vertical video of the wheel and the tape, recorded as it plays ---------- */
let clipFile = null;
const canClip = !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
if (!canClip) $("clip").hidden = true;
on("clip", "click", async () => {
  if (clipFile) { const f = clipFile; if (navigator.canShare && navigator.canShare({ files: [f] }) && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ files: [f] }); } catch (e) {} } else save(f, f.name); return; }
  await Rig.loadKit(audio(), st.kit); const c = audio(); await c.resume();
  const type = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find(x => MediaRecorder.isTypeSupported(x)); if (!type) { $("sharenote").textContent = "This browser can't record video."; return; }
  const cv = document.createElement("canvas"); cv.width = 720; cv.height = 1280; const dest = c.createMediaStreamDestination(), bars = Math.max(2, Math.round(15 * st.bpm / 240)), secs = bars * 240 / st.bpm;
  clipDraw(cv, 0); const stream = cv.captureStream(30); dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 }), bits = []; rec.ondataavailable = e => e.data.size && bits.push(e.data);
  $("clip").disabled = true; play(dest); rec.start(500); const mine = T; let raf;
  const end = () => { cancelAnimationFrame(raf); if (rec.state !== "inactive") rec.stop(); if (T === mine) stop(); };
  const loop = () => { if (T !== mine || T.pos() >= bars) return end(); clipDraw(cv, T.pos()); $("clip").textContent = `recording ${Math.max(0, Math.ceil(secs - T.pos() * 240 / st.bpm))}`; raf = requestAnimationFrame(loop); };
  rec.onstop = () => { const ext = type.includes("mp4") ? "mp4" : "webm"; clipFile = new File([new Blob(bits, { type: type.split(";")[0] })], `${base()}.${ext}`, { type: type.split(";")[0] }); $("clip").disabled = false; $("clip").textContent = "save the clip"; $("sharenote").textContent = "Clip ready. It shows the name and the wheel, not the birth date."; };
  loop();
});
const dropClip = () => { if (clipFile) { clipFile = null; $("clip").textContent = "make a clip"; } };
for (const id of ["knobs", "mix", "kits", "tabs", "grids", "secs", "secedit", "sky"]) $(id).addEventListener("pointerdown", dropClip, true);
function clipDraw(cv, p) {
  const g = cv.getContext("2d"), css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim() || "#fff", W = 720, S = 1.28, ox = 40, oy = 300, now = performance.now();
  const at = (deg, r) => { const [x, y] = xy(deg, r); return [ox + x * S, oy + y * S]; }, line = (a, b, c, w = 2, al = 1) => { g.globalAlpha = al; g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.globalAlpha = 1; };
  const ring = (x, y, r, c, w = 2) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); }, text = (s, x, y, f, c, al = "center") => { g.font = f; g.fillStyle = c; g.textAlign = al; g.fillText(s, x, y); };
  g.fillStyle = "#050505"; g.fillRect(0, 0, W, 1280);
  const acc = col("--accent"), side = col("--side"), fg = col("--fg"), name = (F1.name || "natal beat") + (AN2 ? ` + ${F2.name || "them"}` : ""), o = Math.floor(AN.asc / 30) * 30;
  let fs = 110; do { fs -= 6; g.font = `${fs}px "No Sleep Drip"`; } while (g.measureText(name.toUpperCase()).width > 640 && fs > 30);
  [["#ff3030", -4], ["#28e2e2", 4], [fg, 0]].forEach(([c, d]) => text(name.toUpperCase(), W / 2 + d, 210, g.font, c));
  const cx = ox + C * S, cy = oy + C * S; ring(cx, cy, RR * S, acc); ring(cx, cy, RR * .8 * S, col("--accent"), 1);
  for (let i = 0; i < 12; i++) { line(at(i * 30, .8), at(i * 30, 1), acc, 1, .5); const [x, y] = at(i * 30 + 15, .9); text(NB.SIGNS[i], x, y + 8, "24px Phoenix, monospace", ELC[i % 4]); }
  const lit = tag => Math.max(0, ...flashes.filter(f => f.e.why.startsWith(tag)).map(f => 1 - (now - f.born) / 500));
  if (AN2) LINKS.forEach(l => { const v = lit(tagOf(l)); line(at(AN.P[l.a], .8), at(AN2.P[l.b], .52), side, 2 + 5 * v, .4 + .6 * v); });
  else AN.aspects.slice(0, 10).forEach(a => { if (a.n === 1) return; const v = lit(`${a.a} ${a.name} ${a.b} (`); line(at(AN.P[a.a], .8), at(AN.P[a.b], .8), a.n === 2 || a.n === 4 ? acc : side, 2 + 5 * v, .4 + .6 * v); });
  for (const f of flashes) { const [x, y] = at(f.x, RING[f.e.voice] || .6), k = Math.max(0, 1 - (now - f.born) / 500); g.globalAlpha = (.25 + .75 * f.e.vel) * k; g.fillStyle = VC[f.e.voice] || fg; g.beginPath(); g.arc(x, y, 6 + 16 * f.e.vel * k, 0, 7); g.fill(); g.globalAlpha = 1; }
  for (const pl in PL) { const dot = (P, r, c) => { const [x, y] = at(P[pl], r); g.fillStyle = "#050505"; g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); ring(x, y, 10, c, 3); }; dot(AN.P, .8, fg); if (AN2) dot(AN2.P, .52, side); }
  line([cx, cy], at(o + (Math.max(0, p) % 1) * 360, .97), acc, 4);
  // the cassette
  const y0 = 985; g.strokeStyle = acc; g.lineWidth = 4; g.strokeRect(190, y0, 340, 200); g.lineWidth = 2; g.strokeRect(210, y0 + 18, 300, 44); text(`${NB.SIGNS[AN.rising].toUpperCase()}  ${st.bpm} BPM`, W / 2, y0 + 50, "28px Phoenix, monospace", fg);
  for (const x of [275, 445]) { ring(x, y0 + 120, 38, acc, 4); for (let i = 0; i < 3; i++) { const a = p * Math.PI * 2 + i * Math.PI / 3; line([x - 24 * Math.cos(a), y0 + 120 - 24 * Math.sin(a)], [x + 24 * Math.cos(a), y0 + 120 + 24 * Math.sin(a)], fg, 4); } }
  text("cassette.help/beat", W / 2, 1238, "28px Phoenix, monospace", side);
}

/* ---------- submit + deep link ---------- */
on("form", "submit", async e => {
  e.preventDefault(); $("sugg").style.display = "none";
  let f; try { f = readForm(); } catch (m) { $("err").textContent = m; return; }
  $("go").disabled = true;
  try { if (pairing) { setSecond(f); pairMode(false); await BF.fill(BF.pack(F1)); $("result").scrollIntoView({ behavior: "smooth", block: "start" }); }
    else { const h = location.hash, same = /#b=([^&]+)/.exec(h); make(f, same && decodeURIComponent(same[1]) === BF.pack(f) ? h : null); } }
  catch (x) { console.error(x); $("err").textContent = "Something broke building that chart. Check the date and place."; }
  $("go").disabled = false;
});
BF.init("");
}
