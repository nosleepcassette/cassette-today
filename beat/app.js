/* app.js: the page. Form -> chart (chart.js) -> three beats rendered in a
   worker (natalbeat.js) -> wheel + playback + downloads. No network calls
   except loading this site's own files. */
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

/* ---------- rendering (worker) ---------- */
let worker = null, jobId = 0;
const pending = {};
function renderStyle(chart, style, onProg) {
  if (!worker) { worker = new Worker("worker.js");
    worker.onmessage = ({ data }) => { const p = pending[data.id]; if (!p) return;
      if (data.progress != null && !data.done) p.prog(data.progress); else { delete pending[data.id]; p.res(data); } }; }
  const id = ++jobId;
  return new Promise(res => { pending[id] = { res, prog: onProg || (() => {}) }; worker.postMessage({ id, chart, style }); });
}

/* ---------- state ---------- */
let CH = null, AN = null, COMPS = null, sty = null, AUD = {}, actx = null, src = null, t0 = 0, D = null, flashes = [], last = -1, loopLen = 0;
async function make(f) {
  stop(); $("err").textContent = "";
  CH = buildChart(f); AN = NB.analyse(CH);
  COMPS = Object.fromEntries(STY.map(s => [s, NB.compose(AN, s)]));
  sty = AN.native; AUD = {};
  $("who").textContent = f.name || "your chart";
  $("whosub").textContent = `${NB.SIGN_NAMES[AN.rising]} rising${CH.timeKnown ? "" : " (solar chart, no birth time)"}, ruled by ${AN.ruler}. Native style: ${AN.native}.`;
  const R = NB.reading(AN, COMPS);
  $("read").innerHTML = (CH.timeKnown ? "" : `<p>No birth time, so this is a solar chart: your Sun sits on the Ascendant and the houses run in equal 30° steps from it. Your Moon could be up to ~6° off. Add a time for the real thing.</p>`)
    + R.paras.map(p => `<p>${esc(p)}</p>`).join("") + `<ul>${R.extra.map(a => `<li>${esc(a)}</li>`).join("")}</ul>`;
  $("result").style.display = "block";
  $("tochart").href = "../chart/" + BF.hashFor(f);
  show(sty);
  $("result").scrollIntoView({ behavior: "smooth", block: "start" });
  for (const s of [AN.native, ...STY.filter(x => x !== AN.native)]) {     // native first, others queued behind it
    const r = await renderStyle(CH, s, p => { if (s === sty) $("meta").innerHTML = metaHtml(`<span class="busy">rendering ${Math.round(p * 100)}%</span>`); });
    AUD[s] = r; if (s === sty) show(s);
  }
}
const metaHtml = extra => `<b>${esc(sty)}</b> · <b>${COMPS[sty].bpm}</b> bpm · ${COMPS[sty].grid} steps<br>${extra || ""}`;
function tabs() {
  $("tabs").innerHTML = STY.map(s => `<button type="button" data-s="${s}" aria-pressed="${s === sty}">${s}${AN.native === s ? '<span class="n">native</span>' : ""}</button>`).join("");
}
function show(s) {
  const wasPlaying = !!src; stop(); sty = s; tabs(); D = COMPS[s]; drawWheel(); hand(0);
  const ready = !!AUD[s];
  for (const id of ["beat-play", "dlwav"]) $(id).disabled = !ready;
  $("dlmid").disabled = $("dljson").disabled = false;
  $("meta").innerHTML = metaHtml(ready ? `${AUD[s].sec.toFixed(0)} s loop` : `<span class="busy">rendering…</span>`);
  // before playback the log lists bar 1, so the box is never empty
  $("log").innerHTML = D.events.filter(e => e.bar === 0 && e.voice !== "hat" && e.voice !== "cusp").slice(0, 14)
    .map(e => `<div class="idle"><i style="color:${VC[e.voice] || "#e9feff"}">${esc(e.voice)}</i>${esc(e.why)}</div>`).join("");
  $("barinfo").textContent = "bar 1 of 8, before you press play";
  scoreTables(); deckState();
  if (ready && wasPlaying) play();
}
$("tabs").addEventListener("click", e => { const b = e.target.closest("[data-s]"); if (b) show(b.dataset.s); });

/* ---------- the score: where each body lands in bar 1, in real units ---------- */
function scoreTables() {
  const G = D.grid, q = D.q, bar = 240 / D.bpm, o = Math.floor(AN.asc / 30) * 30;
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
  AN.aspects.slice(0, 10).forEach(a => { if (AN.P[a.a] == null || AN.P[a.b] == null || a.n === 1) return;
    const [x1, y1] = xy(AN.P[a.a], .8), [x2, y2] = xy(AN.P[a.b], .8);
    s += `<line class="trace${a.n === 2 || a.n === 4 ? " sharp" : ""}" data-tag="${esc(`${a.a} ${a.name} ${a.b} (`)}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${a.n >= 5 ? ' stroke-dasharray="6 5"' : ""}/>`; });
  for (const [p, ab] of Object.entries(PL)) { const lon = AN.P[p], [x, y] = xy(lon, .8), [lx, ly] = xy(lon, .7);
    s += `<circle class="pad" cx="${x}" cy="${y}" r="7"/><circle cx="${x}" cy="${y}" r="2.5" fill="var(--fg)"/><text x="${lx}" y="${ly + 5}" fill="#e9feff" fill-opacity=".75" font-size="15" text-anchor="middle" font-family="VT323">${ab}</text>`; }
  s += `<g id="fx"></g><line id="hand" x1="${C}" y1="${C}" x2="${C}" y2="${C}" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round"/><circle cx="${C}" cy="${C}" r="5" fill="var(--accent)"/>`;
  $("wh").innerHTML = s;
}
function hand(t) { const o = Math.floor(AN.asc / 30) * 30, [x, y] = xy(o + t * 360, .97), h = $("hand"); if (h) { h.setAttribute("x2", x); h.setAttribute("y2", y); } }

/* ---------- playback: Web Audio, looping the whole phrase ---------- */
function play() {
  const a = AUD[sty]; if (!a) return;
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}   // iPhones: play even with the ringer off
  actx = actx || new (window.AudioContext || window.webkitAudioContext)();
  actx.resume();
  const buf = actx.createBuffer(2, a.L.length, NB.SR); buf.copyToChannel(a.L, 0); buf.copyToChannel(a.R, 1);
  const bar = 240 / D.bpm; loopLen = bar * D.phrase.length * Math.max(1, Math.ceil(42 / (bar * D.phrase.length)));
  src = actx.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = 0; src.loopEnd = loopLen;
  src.connect(actx.destination); t0 = actx.currentTime + .05; src.start(t0); last = -1; $("beat-play").textContent = "STOP"; deckState();
}
function stop() { if (src) { try { src.stop(); } catch (e) {} src = null; } $("beat-play").textContent = "PLAY"; deckState(); }
$("beat-play").addEventListener("click", () => src ? stop() : play());
function tick() {
  if (D && AN) {
    const bar = 240 / D.bpm, n = D.phrase.length;
    if (src) {
      const ct = (actx.currentTime - t0) % loopLen; if (ct >= 0) {
        const b = Math.floor(ct / bar), bi = b % n, t = ct / bar - b, pos = b * 1e3 + t * 999;
        hand(t); $("prog").style.width = (ct / loopLen * 100) + "%";
        if (pos < last) last = pos - 1;
        const o = Math.floor(AN.asc / 30) * 30;
        for (const e of D.events) { if (e.bar !== bi || e.voice === "cusp") continue; const p = b * 1e3 + e.t * 999;
          if (p > last && p <= pos) { flashes.push({ lon: o + e.t * 360, v: e.voice, why: e.why, a: e.vel, born: performance.now() });
            if (e.voice !== "hat") { const d = document.createElement("div"); d.innerHTML = `<i style="color:${VC[e.voice] || "#e9feff"}">${esc(e.voice)}</i>${esc(e.why)}`;
              $("log").prepend(d); while ($("log").children.length > 14) $("log").lastChild.remove(); } } }
        last = pos; deckLine(bi + 1);
        $("barinfo").textContent = `bar ${bi + 1} of ${n}: ${D.phrase[bi] === 1 ? "your natal chart" : `your ${D.phrase[bi]}th-harmonic chart (every longitude ×${D.phrase[bi]})`.replace("2th", "2nd").replace("3th", "3rd")}`;
      }
    }
    const now = performance.now(); flashes = flashes.filter(f => now - f.born < 500);
    for (const w of document.querySelectorAll(".trace")) {
      const k = Math.max(0, ...flashes.filter(f => f.why.startsWith(w.dataset.tag)).map(f => 1 - (now - f.born) / 500));
      w.style.strokeOpacity = .38 + .62 * k; w.style.strokeWidth = 1 + 3 * k;
    }
    deckMotion(now);
    const fx = $("fx"); if (fx) fx.innerHTML = flashes.map(f => { const [x, y] = xy(f.lon, RING[f.v] || .6), k = 1 - (now - f.born) / 500;
      return `<circle cx="${x}" cy="${y}" r="${4 + 10 * f.a * k}" fill="${VC[f.v] || "#e9feff"}" opacity="${(.25 + .75 * f.a) * k}"/>`; }).join("");
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/* ---------- the NSC-86 plays the beat ----------
   Once there's a chart, the deck's own keys work it: play, stop, and prev/next change the sound.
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
  const step = by => show(STY[(STY.indexOf(sty) + by + 3) % 3]);
  const set = (b, name, fn) => { b.title = name; b.setAttribute("aria-label", name); b.onclick = fn; };
  set(k.play, "Play the beat", () => src || play()); set(k.stop, "Stop the beat", stop);
  set(k.back, "Previous sound", () => step(-1)); set(k.forward, "Next sound", () => step(1));
  pocket(); addEventListener("resize", pocket);
}
/* On a phone the rack is hidden, so once there's a chart the screen gives up some height and the deck
   sits under it: the cassette on the left, the keys on the right. The art is cut from the wide drawing. */
const small = matchMedia("(max-width:920px),(max-height:540px)");
function pocket() {
  const on = small.matches && innerHeight >= 560, H = 100, W = Math.min(innerWidth - 20, 440), st = document.body.style;
  document.body.classList.toggle("pocket", on); window.nscReserve = on ? H + 8 : 0;
  const door = document.querySelector(".tape-door"), eject = document.querySelector(".transport [data-tapes]");
  for (const [b, fn, name] of [[door, () => src ? stop() : play(), "Play or stop the beat"], [eject, eject0, "Eject: make another chart"]]) {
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
  if (!D) return; deckTake();
  if (deck.label) deck.label.textContent = `${NB.SIGNS[AN.rising].toUpperCase()} \u00a0•\u00a0 ${Math.round(D.bpm)}`;
  if (deck.keys.play) deck.keys.play.setAttribute("aria-pressed", !!src);
  deckLine(src ? 1 : 0);
}
function deckLine(bar) { const t = bar ? `${sty} ${bar}/${D.phrase.length}` : AUD[sty] ? sty : "rendering"; if (deck.box && deck.line !== t) deck.box.lastChild.textContent = deck.line = t; }
function deckMotion(now) {
  if (!src || !(window.deckControls ? deckControls.motion() : true)) return;
  const turn = Math.max(0, actx.currentTime - t0) / (240 / D.bpm) * 360;
  deck.reels.forEach(r => r.style.transform = `rotate(${Math.round(turn / 22.5) * 22.5}deg)`);
  const low = /^(kick|kick2|sub|bass|tom)$/;                     // top meter: low drums, bottom meter: the rest
  deck.meters.forEach((m, i) => { const v = Math.max(0, ...flashes.filter(f => low.test(f.v) === (i === 0)).map(f => f.a * (1 - (now - f.born) / 500)));
    m.textContent = "▮".repeat(1 + Math.round(v * 4)); });
}

/* ---------- downloads + share ---------- */
const fname = ext => `natal-beat-${(CH.name || "you").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "you"}-${sty}.${ext}`;
function save(data, type, ext) { const url = URL.createObjectURL(new Blob([data], { type })); const a = document.createElement("a");
  a.href = url; a.download = fname(ext); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); }
$("dlwav").addEventListener("click", () => AUD[sty] && save(NB.toWav(AUD[sty].L, AUD[sty].R), "audio/wav", "wav"));
$("dlmid").addEventListener("click", () => save(NB.toMidi(COMPS[sty]), "audio/midi", "mid"));
$("dljson").addEventListener("click", () => save(JSON.stringify({ chart: Object.fromEntries(Object.entries(AN.P).map(([k, v]) => [k, NB.fmt(v)])), pattern: COMPS[sty] }, null, 1), "application/json", "json"));
$("share").addEventListener("click", async () => {
  try { history.replaceState(null, "", BF.hashFor(readForm())); await navigator.clipboard.writeText(location.href);
    $("sharenote").textContent = "Link copied. Heads up: it contains the birth data, so share it like you'd share a birthday.";
  } catch (e) { $("sharenote").textContent = "Couldn't copy here; the link is in the address bar."; }
});

/* ---------- submit + deep link ---------- */
$("form").addEventListener("submit", async e => {
  e.preventDefault(); $("sugg").style.display = "none";
  let f; try { f = readForm(); } catch (m) { $("err").textContent = m; return; }
  $("go").disabled = true;
  try { await make(f); } catch (x) { console.error(x); $("err").textContent = "Something broke building that chart. Check the date and place."; }
  $("go").disabled = false;
});
BF.init("");
}
