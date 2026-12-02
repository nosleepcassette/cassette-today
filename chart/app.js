/* app.js (chart page): form -> chart -> wheel + tables + chart code + get-it-read block.
   No network calls except this site's own files. */
{
/* ---------- pay + shop settings: edit these, nothing else needs touching ----------
   venmo: the username without the @. Empty = Venmo buttons fall back to ko-fi.
   etsy: one listing URL per tier/bundle id. Empty = the button opens the shop front. */
const PAY = {
  venmo: "keaghoul",
  kofi: "https://ko-fi.com/nosleepcassette",
  shop: "https://nosleepcassette.etsy.com",
  email: "bitch@cassette.help",
  etsy: { t1: "", t2: "", t3: "", newclient: "", crisis: "", poly: "", saturn: "" },
};
// same copy and prices as about.html
const TIERS = [
  { id: "t1", name: "tier 1 · the quick hit", price: 5, time: "15 minutes",
    what: "Current sky snapshot (top 3 transits) plus a single tarot card or a single hexagram. One paragraph, fast and direct." },
  { id: "t2", name: "tier 2 · the deep dive", price: 12, time: "1 hour",
    what: "Natal essentials (Sun, Moon, Ascendant, Venus, Mars), top 5 current transits, and a 3-card spread or a full I Ching cast. A 1-page synthesis for your question. Add-ons: +$5 full natal table, +$5 I Ching and tarot combo, +$3 PDF." },
  { id: "t3", name: "tier 3 · the oracle report", price: 25, time: "24 hours, PDF",
    what: "Full natal table, top 10 transits, Celtic cross, I Ching with relating hexagram, and a monthly forecast. 3 to 5 pages. Add-ons: +$10 weekly transit breakdown, +$15 yearly overview." },
];
const BUNDLES = [
  { id: "newclient", name: "new client special", price: 10, time: "reg. $17",
    what: "A deep dive with the full natal table included. A strong introduction to your chart and where you are right now." },
  { id: "crisis", name: "crisis support", price: 30, time: "reg. $36",
    what: "Three deep dives in one week, three different questions, 4-hour turnaround. For when things are actually a lot." },
  { id: "poly", name: "polycule / relationship special", price: 25, time: "reg. $35",
    what: "Natal analyses for two people plus a joint divination reading. Additional charts $10 each (send one code per person)." },
  { id: "saturn", name: "saturn return special", price: 30, time: "",
    what: "Your Saturn return window: natal Saturn, exact conjunction dates, what's being restructured and what's being built." },
];

const $ = id => document.getElementById(id), esc = BF.esc, W = WHEEL;
let CH = null, F = null, LOOK = "dark";
const theme = () => { const cs = getComputedStyle(document.documentElement);
  return { accent: cs.getPropertyValue("--accent").trim() || "#ffb000", fg: cs.getPropertyValue("--fg").trim() || "#e9feff", bg: cs.getPropertyValue("--bg").trim() || "#05070a" }; };
const draw = () => { $("wheel").className = LOOK === "ink" ? "ink" : ""; $("wheel").innerHTML = W.svg(CH, { mode: LOOK, ...theme() }); };

/* ---------- chart code: NSC1|date|time|lat|lon|tz|name|, then the placements for a human ---------- */
const pos = r => `${r.d}${r.sign.slice(0, 3)}${String(r.m).padStart(2, "0")}${r.rx ? "R" : ""}`;
function chartCode() {
  const pl = W.placements(CH).map(r => `${r.n === "Ascendant" ? "Asc" : r.n === "Midheaven" ? "MC" : r.n} ${pos(r)}`).join(" · ");
  return `NSC1|${BF.pack(F)}|\n${pl}${CH.timeKnown ? "" : " · (no birth time: solar chart)"}`;
}

function render(f) {
  F = f; CH = BF.buildChart(f);
  const rows = W.placements(CH), by = Object.fromEntries(rows.map(r => [r.n, r]));
  $("who").textContent = f.name || "your chart";
  const when = `${f.date}${f.time ? " " + f.time : ""} · ${f.lat.toFixed(3)}, ${f.lon.toFixed(3)} · ${f.tz}`;
  $("whosub").textContent = CH.timeKnown ? when : when + " · no birth time, so this is a solar chart (Sun on the Ascendant, equal houses)";
  draw();

  // the big three
  const b3 = [["Sun", "☉", "sun"], ["Moon", "☽", "moon"]].map(([n, g, w]) => { const r = by[n];
    return `<div><span class="g">${g}</span>${esc(r.sign)} ${w} <small>${r.d}°${String(r.m).padStart(2, "0")}' · house ${r.house}</small></div>`; });
  if (CH.timeKnown) { const a = by.Ascendant; b3.push(`<div><span class="g" style="font-family:VT323">AC</span>${esc(a.sign)} rising <small>${a.d}°${String(a.m).padStart(2, "0")}'</small></div>`); }
  $("big3").innerHTML = b3.join("");

  // element / mode balance, strongest highlighted
  const bal = W.balance(CH), cell = (o) => { const mx = Math.max(...Object.values(o));
    return Object.entries(o).map(([k, v]) => `<div class="${v === mx ? "hi" : ""}"><b>${v}</b>${k}</div>`).join(""); };
  $("bale").innerHTML = cell(bal.e); $("balm").innerHTML = cell(bal.m);
  $("balnote").textContent = "Counts the ten planets, Sun to Pluto.";

  $("pltab").innerHTML = `<thead><tr><th></th><th>body</th><th>sign</th><th class="n">degree</th><th class="n">house</th><th>element</th><th>mode</th><th></th></tr></thead><tbody>` +
    rows.map(r => `<tr><td class="g">${r.g.length > 1 ? `<span style="font-family:VT323">${r.g}</span>` : r.g + String.fromCharCode(0xFE0E)}</td><td>${r.n}</td><td><span class="g">${r.sg}${String.fromCharCode(0xFE0E)}</span> ${r.sign}</td><td class="n">${r.d}°${String(r.m).padStart(2, "0")}'</td><td class="n">${r.house ?? ""}</td><td>${r.elem}</td><td>${r.mode}</td><td>${r.rx ? "retrograde" : ""}</td></tr>`).join("") + `</tbody>`;

  $("houses").innerHTML = CH.cusps.map((c, i) => { const s = Math.floor(W.norm(c) / 30), [d, m] = W.dm(c);
    return `<div><i>${W.ROMAN[i]}</i><span class="g">${W.SG[s]}${String.fromCharCode(0xFE0E)}</span> ${d}°${String(m).padStart(2, "0")}' ${W.SIGN[s].slice(0, 3)}</div>`; }).join("");

  const asp = W.aspects(CH);
  $("asptab").innerHTML = asp.length ? `<thead><tr><th>aspect</th><th class="n">orb</th><th>kind</th></tr></thead><tbody>` + asp.map(a =>
    `<tr><td>${a.a} ${a.name} ${a.b}</td><td class="n">${a.orb.toFixed(1)}°</td><td>${({ conjunct: "blend", opposite: "tension", square: "friction", trine: "flow", sextile: "opening" })[a.name]}</td></tr>`).join("") + `</tbody>` : "";

  $("code").value = chartCode(); $("codenote").textContent = "";
  payButtons();
  $("tobeat").href = "../beat/" + BF.hashFor(f);
  $("result").style.display = "block";
  $("result").scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ---------- get it read: pay buttons + prefilled email ---------- */
function venmoUrl(t) {
  if (!PAY.venmo) return PAY.kofi;
  const note = `${t.name} (${(F && F.name) || "chart"})`;
  return `https://venmo.com/${encodeURIComponent(PAY.venmo)}?txn=pay&amount=${t.price}&note=${encodeURIComponent(note)}`;
}
function payButtons() {
  const row = t => `<div class="tier"><div><span class="nm">${esc(t.name)}</span> · <span class="pr">$${t.price}</span>${t.time ? ` <span class="tt">· ${esc(t.time)}</span>` : ""}</div>
    <div class="row"><a class="btn sm" href="${esc(venmoUrl(t))}" target="_blank" rel="noopener">${PAY.venmo ? "Venmo" : "ko-fi"} $${t.price}</a><a class="btn ghost sm" href="${esc(PAY.etsy[t.id] || PAY.shop)}" target="_blank" rel="noopener">Etsy</a></div>
    <p>${esc(t.what)}</p></div>`;
  $("paywith").textContent = PAY.venmo ? "Venmo" : "ko-fi";
  $("tiers").innerHTML = TIERS.map(row).join(""); $("bundles").innerHTML = BUNDLES.map(row).join("");
  const body = `Tier: \nPaid as (name on the payment): \nMy question: \n\nChart code:\n${$("code").value}\n`;
  $("mail").href = `mailto:${PAY.email}?subject=${encodeURIComponent("reading: " + ((F && F.name) || "my chart"))}&body=${encodeURIComponent(body)}`;
}
$("copycode").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("code").value); $("codenote").textContent = "copied"; }
  catch (e) { $("code").select(); $("codenote").textContent = "selected: copy it from the box"; }
});

/* ---------- paste a chart code (or a #b= link) to open that chart ---------- */
$("pastego").addEventListener("click", async () => {
  // the code's six fields end with "|", so anything after it (placements, squashed newlines) is ignored
  const v = $("paste").value.trim(), m = /NSC1\|((?:[^|]*\|){5}[^|\n]*)/.exec(v) || /#b=([^&\s]+)/.exec(v);
  if (!m) { $("err").textContent = "That doesn't look like a chart code. It starts with NSC1|"; return; }
  try { const s = m[0].startsWith("#") ? decodeURIComponent(m[1]) : m[1].trim();
    await BF.fill(s); $("err").textContent = ""; $("form").requestSubmit(); }
  catch (e) { $("err").textContent = "Couldn't read that chart code."; }
});

/* ---------- looks, PNG, print, share ---------- */
$("looks").addEventListener("click", e => { const b = e.target.closest("[data-m]"); if (!b || !CH) return; LOOK = b.dataset.m;
  [...$("looks").children].forEach(x => x.setAttribute("aria-pressed", x === b)); draw(); });

// PNG: the page's fonts don't reach an SVG drawn into a canvas, so embed them as data URLs
let FONTCSS = null;
async function fontCss() {
  if (FONTCSS) return FONTCSS;
  const b64 = async u => { const buf = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); };
  FONTCSS = `@font-face{font-family:VT323;src:url(data:font/woff2;base64,${await b64("fonts/vt323.woff2")}) format("woff2")}` +
    `@font-face{font-family:"NSC Astro";src:url(data:font/woff2;base64,${await b64("fonts/astro.woff2")}) format("woff2")}`;
  return FONTCSS;
}
const slug = () => ((F && F.name) || "chart").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "chart";
$("png").addEventListener("click", async () => {
  if (!CH) return; $("png").disabled = true;
  try {
    const svgStr = W.svg(CH, { mode: LOOK, ...theme(), fontCss: await fontCss(), background: true });
    const url = URL.createObjectURL(new Blob([svgStr], { type: "image/svg+xml" }));
    const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
    await new Promise(r => setTimeout(r, 150));          // give the embedded fonts a beat to apply
    const cv = document.createElement("canvas"); cv.width = cv.height = 2400;
    cv.getContext("2d").drawImage(img, 0, 0, 2400, 2400); URL.revokeObjectURL(url);
    cv.toBlob(b => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `natal-chart-${slug()}-${LOOK}.png`;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, "image/png");
  } catch (e) { $("sharenote").textContent = "PNG export didn't work in this browser. Try print, then save as PDF."; }
  $("png").disabled = false;
});
// printing always uses the ink look, then puts the screen look back
let before = null;
window.addEventListener("beforeprint", () => { if (!CH) return; before = LOOK; LOOK = "ink"; draw(); });
window.addEventListener("afterprint", () => { if (before) { LOOK = before; before = null; draw(); } });
$("print").addEventListener("click", () => window.print());
$("share").addEventListener("click", async () => {
  try { history.replaceState(null, "", BF.hashFor(F)); await navigator.clipboard.writeText(location.href);
    $("sharenote").textContent = "Link copied. It contains the birth data, so share it like you'd share a birthday.";
  } catch (e) { $("sharenote").textContent = "Couldn't copy here; the link is in the address bar."; }
});

/* ---------- submit ---------- */
$("form").addEventListener("submit", e => {
  e.preventDefault(); $("sugg").style.display = "none";
  let f; try { f = BF.readForm(); } catch (m) { $("err").textContent = m; return; }
  $("err").textContent = "";
  try { render(f); } catch (x) { console.error(x); $("err").textContent = "Something broke drawing that chart. Check the date and place."; }
});
BF.init("../beat/");
payButtons();
}
