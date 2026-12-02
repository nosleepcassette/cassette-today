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

/* ---------- places: offline city list, loaded on first use ---------- */
let CITY = null, picked = null;
const fold = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
async function cities() {
  if (CITY) return CITY;
  const j = await (await fetch("cities.json")).json();
  CITY = { tz: j.tz, cc: j.cc, rows: j.rows.split("\n").map(l => { const [n, a, c, la, lo, t] = l.split("\t");
    return { n, a, c, lat: +la, lon: +lo, tz: j.tz[+t], k: fold(n) }; }) };
  const sel = $("tz"); sel.innerHTML = `<option value="">pick a zone</option>` + CITY.tz.map(z => `<option>${esc(z)}</option>`).join("");
  return CITY;
}
const label = c => `${c.n}${c.a ? ", " + c.a : ""}, ${CITY.cc[c.c] || c.c}`;
let sIdx = -1, sList = [];
async function suggest() {
  const q = fold($("pl").value.trim()); const box = $("sugg");
  if (q.length < 2) { box.style.display = "none"; $("pl").setAttribute("aria-expanded", "false"); return; }
  await cities();
  const head = q.split(",")[0].trim(), tail = q.includes(",") ? q.split(",").slice(1).join(",").trim() : "";
  const ok = c => !tail || fold(`${c.a} ${CITY.cc[c.c] || ""} ${c.c}`).includes(tail);
  const pre = [], mid = [];
  for (const c of CITY.rows) {                                  // rows are sorted by population
    if (c.k.startsWith(head) && ok(c)) { pre.push(c); if (pre.length >= 12) break; }
    else if (mid.length < 12 && c.k.includes(head) && ok(c)) mid.push(c);
  }
  sList = pre.concat(mid).slice(0, 12); sIdx = -1;
  box.innerHTML = sList.length ? sList.map((c, i) => `<button type="button" role="option" data-i="${i}">${esc(c.n)} <small>${esc((c.a ? c.a + ", " : "") + (CITY.cc[c.c] || c.c))}</small></button>`).join("")
    : `<div class="hint" style="padding:6px 10px">no match. try the coordinates box below</div>`;
  box.style.display = "block"; $("pl").setAttribute("aria-expanded", "true");
}
function choose(c) {
  picked = c; $("pl").value = label(c); $("sugg").style.display = "none"; $("pl").setAttribute("aria-expanded", "false");
  $("lat").value = c.lat; $("lon").value = c.lon; $("tz").value = c.tz; updHint();
}
$("pl").addEventListener("input", () => { picked = null; suggest(); });
$("pl").addEventListener("focus", () => cities().catch(() => {}));
$("pl").addEventListener("keydown", e => {
  const bs = [...$("sugg").querySelectorAll("button")]; if (!bs.length || $("sugg").style.display === "none") return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sIdx = (sIdx + (e.key === "ArrowDown" ? 1 : -1) + bs.length) % bs.length;
    bs.forEach((b, i) => b.setAttribute("aria-selected", i === sIdx)); bs[sIdx].scrollIntoView({ block: "nearest" }); }
  else if (e.key === "Enter" && sIdx >= 0) { e.preventDefault(); choose(sList[sIdx]); }
  else if (e.key === "Escape") $("sugg").style.display = "none";
});
$("sugg").addEventListener("click", e => { const b = e.target.closest("button[data-i]"); if (b) choose(sList[+b.dataset.i]); });
document.addEventListener("click", e => { if (!e.target.closest(".place")) $("sugg").style.display = "none"; });
for (const id of ["dt", "tm", "lat", "lon", "tz", "notime"]) $(id).addEventListener("change", updHint);

/* ---------- birth data -> UTC -> chart ---------- */
function readForm() {
  const d = $("dt").value, t = $("tm").value, notime = $("notime").checked;
  const lat = parseFloat($("lat").value), lon = parseFloat($("lon").value), tz = $("tz").value;
  if (!d) throw "Pick a birth date.";
  if (!notime && !t) throw "Add a birth time, or tick “I don't know my birth time”.";
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw "Pick a birth place from the list (or enter coordinates).";
  if (Math.abs(lat) > 66) throw "Births above the polar circles break the house math. Try the nearest city below 66°.";
  if (!tz) throw "Pick a time zone.";
  const [y, mo, dd] = d.split("-").map(Number), [hh, mi] = notime ? [12, 0] : t.split(":").map(Number);
  return { y, mo, dd, hh, mi, lat, lon, tz, notime, name: $("nm").value.trim() };
}
function updHint() {
  try { const f = readForm(); const u = CHART.zonedToUtc(f.y, f.mo, f.dd, f.hh, f.mi, f.tz);
    const off = (Date.UTC(f.y, f.mo - 1, f.dd, f.hh, f.mi) - u) / 36e5;
    $("hint").textContent = `${f.lat.toFixed(3)}, ${f.lon.toFixed(3)} · ${f.tz} · UTC${off >= 0 ? "+" : ""}${off} at that moment · ${u.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  } catch (e) { $("hint").textContent = ""; }
}
function buildChart(f) {
  const u = CHART.zonedToUtc(f.y, f.mo, f.dd, f.hh, f.mi, f.tz);
  const c = f.notime ? CHART.solarChart(u, f.lat, f.lon) : CHART.chart(u, f.lat, f.lon);
  return { name: f.name || "you", P: c.P, cusps: c.cusps, timeKnown: c.timeKnown };
}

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
  for (const id of ["play", "dlwav"]) $(id).disabled = !ready;
  $("dlmid").disabled = $("dljson").disabled = false;
  $("meta").innerHTML = metaHtml(ready ? `${AUD[s].sec.toFixed(0)} s loop` : `<span class="busy">rendering…</span>`);
  // before playback the log lists bar 1, so the box is never empty
  $("log").innerHTML = D.events.filter(e => e.bar === 0 && e.voice !== "hat" && e.voice !== "cusp").slice(0, 14)
    .map(e => `<div class="idle"><i style="color:${VC[e.voice] || "#e9feff"}">${esc(e.voice)}</i>${esc(e.why)}</div>`).join("");
  $("barinfo").textContent = "bar 1 of 8, before you press play";
  scoreTables();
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
  for (const [p, ab] of Object.entries(PL)) { const lon = AN.P[p], [x, y] = xy(lon, .8), [lx, ly] = xy(lon, .73);
    s += `<circle cx="${x}" cy="${y}" r="4" fill="#e9feff"/><text x="${lx}" y="${ly + 5}" fill="#e9feff" fill-opacity=".75" font-size="15" text-anchor="middle" font-family="VT323">${ab}</text>`; }
  s += `<g id="fx"></g><line id="hand" x1="${C}" y1="${C}" x2="${C}" y2="${C}" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round"/><circle cx="${C}" cy="${C}" r="5" fill="var(--accent)"/>`;
  $("wh").innerHTML = s;
}
function hand(t) { const o = Math.floor(AN.asc / 30) * 30, [x, y] = xy(o + t * 360, .97), h = $("hand"); if (h) { h.setAttribute("x2", x); h.setAttribute("y2", y); } }

/* ---------- playback: Web Audio, looping the whole phrase ---------- */
function play() {
  const a = AUD[sty]; if (!a) return;
  actx = actx || new (window.AudioContext || window.webkitAudioContext)();
  actx.resume();
  const buf = actx.createBuffer(2, a.L.length, NB.SR); buf.copyToChannel(a.L, 0); buf.copyToChannel(a.R, 1);
  const bar = 240 / D.bpm; loopLen = bar * D.phrase.length * Math.max(1, Math.ceil(42 / (bar * D.phrase.length)));
  src = actx.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = 0; src.loopEnd = loopLen;
  src.connect(actx.destination); t0 = actx.currentTime + .05; src.start(t0); last = -1; $("play").textContent = "STOP";
}
function stop() { if (src) { try { src.stop(); } catch (e) {} src = null; } $("play").textContent = "PLAY"; }
$("play").addEventListener("click", () => src ? stop() : play());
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
          if (p > last && p <= pos) { flashes.push({ lon: o + e.t * 360, v: e.voice, a: e.vel, born: performance.now() });
            if (e.voice !== "hat") { const d = document.createElement("div"); d.innerHTML = `<i style="color:${VC[e.voice] || "#e9feff"}">${esc(e.voice)}</i>${esc(e.why)}`;
              $("log").prepend(d); while ($("log").children.length > 14) $("log").lastChild.remove(); } } }
        last = pos;
        $("barinfo").textContent = `bar ${bi + 1} of ${n}: ${D.phrase[bi] === 1 ? "your natal chart" : `your ${D.phrase[bi]}th-harmonic chart (every longitude ×${D.phrase[bi]})`.replace("2th", "2nd").replace("3th", "3rd")}`;
      }
    }
    const now = performance.now(); flashes = flashes.filter(f => now - f.born < 500);
    const fx = $("fx"); if (fx) fx.innerHTML = flashes.map(f => { const [x, y] = xy(f.lon, RING[f.v] || .6), k = 1 - (now - f.born) / 500;
      return `<circle cx="${x}" cy="${y}" r="${4 + 10 * f.a * k}" fill="${VC[f.v] || "#e9feff"}" opacity="${(.25 + .75 * f.a) * k}"/>`; }).join("");
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/* ---------- downloads + share ---------- */
const fname = ext => `natal-beat-${(CH.name || "you").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "you"}-${sty}.${ext}`;
function save(data, type, ext) { const url = URL.createObjectURL(new Blob([data], { type })); const a = document.createElement("a");
  a.href = url; a.download = fname(ext); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); }
$("dlwav").addEventListener("click", () => AUD[sty] && save(NB.toWav(AUD[sty].L, AUD[sty].R), "audio/wav", "wav"));
$("dlmid").addEventListener("click", () => save(NB.toMidi(COMPS[sty]), "audio/midi", "mid"));
$("dljson").addEventListener("click", () => save(JSON.stringify({ chart: Object.fromEntries(Object.entries(AN.P).map(([k, v]) => [k, NB.fmt(v)])), pattern: COMPS[sty] }, null, 1), "application/json", "json"));
$("share").addEventListener("click", async () => {
  try { const f = readForm();
    const h = `#b=${encodeURIComponent([`${f.y}-${String(f.mo).padStart(2, "0")}-${String(f.dd).padStart(2, "0")}`, f.notime ? "" : $("tm").value, f.lat, f.lon, f.tz, f.name].join("|"))}`;
    history.replaceState(null, "", h); await navigator.clipboard.writeText(location.href);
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
async function fromHash() {
  const m = /#b=([^&]+)/.exec(location.hash); if (!m) return;
  try { const [d, t, la, lo, tz, nm] = decodeURIComponent(m[1]).split("|");
    $("dt").value = d; $("tm").value = t || ""; $("notime").checked = !t; $("lat").value = la; $("lon").value = lo; $("nm").value = nm || "";
    await cities(); $("tz").value = tz; $("pl").value = `${(+la).toFixed(3)}, ${(+lo).toFixed(3)}`; updHint(); $("form").requestSubmit();
  } catch (e) {}
}
fromHash(); window.addEventListener("hashchange", fromHash);
}
