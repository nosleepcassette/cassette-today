/* birthform.js: the birth-data form shared by /beat and /chart.
   Offline city search (GeoNames list in cities.json), coordinates + time zone,
   local clock time -> UTC -> chart (chart.js). Both pages use the same element ids:
   nm dt tm pl sugg notime lat lon tz hint form.
   BF.init(base) sets where cities.json lives ("" on /beat, "../beat/" on /chart). */
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let BASE = "", CITY = null;
// strip accents so "sao paulo" finds "São Paulo"
const fold = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// cities.json is ~1.6 MB, so it only loads when someone touches the place box
async function cities() {
  if (CITY) return CITY;
  const j = await (await fetch(BASE + "cities.json")).json();
  CITY = { tz: j.tz, cc: j.cc, rows: j.rows.split("\n").map(l => { const [n, a, c, la, lo, t] = l.split("\t");
    return { n, a, c, lat: +la, lon: +lo, tz: j.tz[+t], k: fold(n) }; }) };
  $("tz").innerHTML = `<option value="">pick a zone</option>` + CITY.tz.map(z => `<option>${esc(z)}</option>`).join("");
  return CITY;
}
const label = c => `${c.n}${c.a ? ", " + c.a : ""}, ${CITY.cc[c.c] || c.c}`;
let sIdx = -1, sList = [];
async function suggest() {
  const q = fold($("pl").value.trim()), box = $("sugg");
  if (q.length < 2) { box.style.display = "none"; $("pl").setAttribute("aria-expanded", "false"); return; }
  await cities();
  // "portland, maine" -> head "portland", tail filters on region/country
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
  $("pl").value = label(c); $("sugg").style.display = "none"; $("pl").setAttribute("aria-expanded", "false");
  $("lat").value = c.lat; $("lon").value = c.lon; $("tz").value = c.tz; updHint();
}

// the date and time boxes take typing or taps; when.js turns either into 1990-08-29 and 14:30
WHEN.init(); const DATE = WHEN.field($("dt"), "date"), TIME = WHEN.field($("tm"), "time");
function readForm() {
  const d = DATE.get(), t = TIME.get(), notime = $("notime").checked;
  const lat = parseFloat($("lat").value), lon = parseFloat($("lon").value), tz = $("tz").value;
  if (!d) throw $("dt").value.trim() ? "Can't read that birth date. Try 8/29/1990." : "Add a birth date.";
  if (!notime && !t) throw $("tm").value.trim() ? "Can't read that birth time. Try 2:30 pm." : "Add a birth time, or tick “I don't know my birth time”.";
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw "Pick a birth place from the list (or enter coordinates).";
  if (Math.abs(lat) > 66) throw "Births above the polar circles break the house math. Try the nearest city below 66°.";
  if (!tz) throw "Pick a time zone.";
  const [y, mo, dd] = d.split("-").map(Number), [hh, mi] = notime ? [12, 0] : t.split(":").map(Number);
  return { y, mo, dd, hh, mi, lat, lon, tz, notime, name: $("nm").value.trim(), date: d, time: notime ? "" : t };
}
function updHint() {
  try { const f = readForm(), u = CHART.zonedToUtc(f.y, f.mo, f.dd, f.hh, f.mi, f.tz);
    const off = (Date.UTC(f.y, f.mo - 1, f.dd, f.hh, f.mi) - u) / 36e5;
    $("hint").textContent = `${f.lat.toFixed(3)}, ${f.lon.toFixed(3)} · ${f.tz} · UTC${off >= 0 ? "+" : ""}${off} at that moment · ${u.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  } catch (e) { $("hint").textContent = ""; }
}
function buildChart(f) {
  const u = CHART.zonedToUtc(f.y, f.mo, f.dd, f.hh, f.mi, f.tz);
  const c = f.notime ? CHART.solarChart(u, f.lat, f.lon) : CHART.chart(u, f.lat, f.lon);
  return { name: f.name || "you", P: c.P, R: c.R || {}, cusps: c.cusps, timeKnown: c.timeKnown };
}

// birth data <-> one pipe-separated string: date|time|lat|lon|tz|name (time empty = unknown).
// The #b= share link and the NSC1 chart code both carry this.
const pack = f => [f.date, f.time, f.lat, f.lon, f.tz, (f.name || "").replace(/[|\n]/g, "/")].join("|");
async function fill(str) {                     // put packed birth data back in the form
  const [d, t, la, lo, tz, nm] = str.split("|");
  if (!/^\d{4}-\d\d-\d\d$/.test(d || "")) throw "bad date";
  DATE.set(d); TIME.set(t || ""); $("notime").checked = !t; $("lat").value = la; $("lon").value = lo; $("nm").value = nm || "";
  await cities(); $("tz").value = tz; $("pl").value = `${(+la).toFixed(3)}, ${(+lo).toFixed(3)}`; updHint();
}
// on load / hash change: #b=... fills the form and submits it
async function fromHash() {
  const m = /#b=([^&]+)/.exec(location.hash); if (!m) return;
  try { await fill(decodeURIComponent(m[1])); $("form").requestSubmit(); } catch (e) {}
}
function unpack(date, time, lat, lon, tz, name) {   // the same data, without going through the form
  if (!/^\d{4}-\d\d-\d\d$/.test(date || "") || !isFinite(+lat) || !isFinite(+lon) || Math.abs(+lat) > 66) throw "bad birth data";
  const [y, mo, dd] = date.split("-").map(Number), [hh, mi] = time ? time.split(":").map(Number) : [12, 0];
  return { y, mo, dd, hh, mi, lat: +lat, lon: +lon, tz, notime: !time, name: (name || "").slice(0, 40), date, time: time || "" };
}
const hashFor = f => `#b=${encodeURIComponent(pack(f))}`;

function init(base) {
  BASE = base || "";
  $("pl").addEventListener("input", suggest);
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
  window.addEventListener("hashchange", fromHash);
  fromHash();
}
window.BF = { init, readForm, buildChart, cities, pack, unpack, fill, DATE, TIME, hashFor, esc };
})();
