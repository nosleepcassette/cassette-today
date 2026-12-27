/* when.js: birth date and time fields you can type into any way you like, with a tap picker
   as the other option. Replaces the browser's own date wheels on /beat and /chart.
   WHEN.date("aug 29 1990") -> "1990-08-29", WHEN.time("2:30p") -> "14:30", null if it can't tell. */
const WHEN = (() => {
const MON = "January February March April May June July August September October November December".split(" ");
const pad = n => String(n).padStart(2, "0"), days = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const year = s => { const n = +s; if (s.length > 2) return n; const now = new Date().getFullYear() % 100; return n > now ? 1900 + n : 2000 + n; };
function date(raw) {
  const s = raw.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1"); let y, m, d;
  const word = /[a-z]{3,}/.exec(s), n = s.match(/\d+/g) || [];
  if (word) { m = MON.findIndex(x => x.toLowerCase().startsWith(word[0].slice(0, 3))) + 1; if (!m || n.length !== 2) return null;
    if (n[0].length > 2) [y, d] = n; else [d, y] = n; }
  else if (n.length === 1 && n[0].length === 8) { const x = n[0]; if (/^(1[89]|20|21)/.test(x) && +x.slice(4, 6) <= 12) [y, m, d] = [x.slice(0, 4), x.slice(4, 6), x.slice(6)]; else [m, d, y] = [x.slice(0, 2), x.slice(2, 4), x.slice(4)]; }
  else if (n.length === 3) { if (n[0].length === 4) [y, m, d] = n; else { [m, d, y] = n; if (+m > 12) [m, d] = [d, m]; } }   // 8/29/90, or 29/8/90 when it can only be day first
  else return null;
  if (String(y).length === 3 || String(y).length === 1) return null;
  y = year(String(y)); m = +m; d = +d;
  return y >= 1800 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= days(y, m) ? `${y}-${pad(m)}-${pad(d)}` : null;
}
function time(raw) {
  const s = raw.trim().toLowerCase().replace(/\./g, ""); if (s === "noon") return "12:00"; if (s === "midnight") return "00:00";
  const x = /^(\d{1,2})(?:[:\s]?(\d{2}))?\s*(a|p)?m?$/.exec(s); if (!x) return null;
  let h = +x[1]; const mi = +(x[2] || 0); if (!x[2] && !x[3]) return null;
  if (x[3]) { if (h < 1 || h > 12) return null; h = h % 12 + (x[3] === "p" ? 12 : 0); }
  return h < 24 && mi < 60 ? `${pad(h)}:${pad(mi)}` : null;
}
const sayDate = v => { const [y, m, d] = v.split("-").map(Number); return `${MON[m - 1]} ${d}, ${y}`; };
const sayTime = v => { const [h, m] = v.split(":").map(Number); return `${h % 12 || 12}:${pad(m)} ${h < 12 ? "am" : "pm"}`; };
const css = `.when{position:relative}.when .wrow{display:flex}.when .wrow input{flex:1;min-width:0}
.when .wrow button{font:inherit;font-size:17px;padding:0 12px;min-height:44px;background:none;color:var(--accent);border:1px solid var(--border);border-left:0;cursor:pointer}
.when .wrow button[aria-expanded=true]{background:var(--accent);color:#050505}
.when .say{font-size:15px;min-height:1.4em;color:var(--dim)}.when .say.no{color:#ff6b4a}
.when .pick{border:1px solid var(--accent);background:#070707;padding:8px;display:grid;gap:8px}.when .pick[hidden]{display:none}
.when .cells{display:grid;gap:4px}.when .cells button{font:inherit;font-size:17px;min-height:42px;padding:0;background:rgba(255,255,255,.05);color:var(--fg);border:1px solid transparent;cursor:pointer}
.when .cells button[aria-pressed=true]{background:var(--accent);color:#050505}.when .back{grid-column:1/-1}
.when button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}`;
function field(input, kind) {
  const isDate = kind === "date", parse = isDate ? date : time, say = isDate ? sayDate : sayTime;
  input.type = "text"; input.autocomplete = "off"; input.setAttribute("autocapitalize", "off"); input.spellcheck = false; input.placeholder = isDate ? "8/29/1990 or aug 29 1990" : "2:30 pm or 14:30";
  const box = document.createElement("div"), row = document.createElement("div"), btn = document.createElement("button"), note = document.createElement("div"), pick = document.createElement("div");
  box.className = "when"; row.className = "wrow"; note.className = "say"; note.id = input.id + "-say"; note.setAttribute("aria-live", "polite"); pick.className = "pick"; pick.hidden = true;
  btn.type = "button"; btn.textContent = "pick"; btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-label", isDate ? "Pick the date" : "Pick the time"); input.setAttribute("aria-describedby", note.id);
  input.before(box); row.append(input, btn); box.append(row, note, pick);
  let part = {}, step = "decade";
  const get = () => parse(input.value);
  const show = strict => { const v = get(), txt = input.value.trim(); note.classList.toggle("no", !!(txt && !v && strict)); note.textContent = !txt || v && say(v) === txt ? "" : v ? say(v) : strict ? (isDate ? "Can't read that date. Try 8/29/1990." : "Can't read that time. Try 2:30 pm.") : ""; };
  const set = v => { input.value = v ? say(v) : ""; show(true); };
  const fire = () => input.dispatchEvent(new Event("change", { bubbles: true }));
  const cells = (list, cols, cur) => `<div class="cells" style="grid-template-columns:repeat(${cols},1fr)">${list.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`).join("")}</div>`;
  const range = (a, n, k = 1) => Array.from({ length: n }, (_, i) => a + i * k);
  function draw() {
    if (isDate) {
      const back = (to, t) => `<div class="cells"><button type="button" class="back" data-go="${to}">◀ ${t}</button></div>`;
      pick.innerHTML = step === "decade" ? cells(range(1900, 13, 10).map(y => [y, y + "s"]), 4, part.y ? Math.floor(part.y / 10) * 10 : "")
        : step === "year" ? back("decade", part.dec + "s") + cells(range(part.dec, 10).map(y => [y, y]), 5, part.y)
        : step === "month" ? back("year", part.y) + cells(MON.map((m, i) => [i + 1, m.slice(0, 3)]), 4, part.m)
        : back("month", `${MON[part.m - 1]} ${part.y}`) + cells(range(1, days(part.y, part.m)).map(d => [d, d]), 7, part.d);
    } else pick.innerHTML = cells([["am", "am"], ["pm", "pm"]], 2, part.ap).replace('class="cells"', 'class="cells" data-k="ap"') + cells(range(1, 12).map(h => [h, h]), 6, part.h).replace('class="cells"', 'class="cells" data-k="h"')
      + cells(range(0, 12, 5).map(m => [m, ":" + pad(m)]), 6, part.mi).replace('class="cells"', 'class="cells" data-k="mi"') + `<div class="cells" style="grid-template-columns:1fr 1fr 1fr"><button type="button" data-nudge="-1">− 1 min</button><button type="button" data-nudge="1">+ 1 min</button><button type="button" data-done>done</button></div>`;
  }
  function open(yes) {
    pick.hidden = !yes; btn.setAttribute("aria-expanded", yes); if (!yes) return; const v = get();
    if (isDate) { part = {}; step = "decade"; if (v) { [part.y, part.m, part.d] = v.split("-").map(Number); part.dec = Math.floor(part.y / 10) * 10; step = "day"; } }
    else { const [h, m] = (v || "12:00").split(":").map(Number); part = { ap: h < 12 ? "am" : "pm", h: h % 12 || 12, mi: m }; if (!v) set("12:00"); }
    draw();
  }
  btn.onclick = () => open(pick.hidden);
  pick.onclick = e => {
    const b = e.target.closest("button"); if (!b) return; const v = b.dataset.v;
    if (isDate) {
      if (b.dataset.go) step = b.dataset.go;
      else if (step === "decade") { part.dec = +v; step = "year"; } else if (step === "year") { part.y = +v; step = "month"; } else if (step === "month") { part.m = +v; step = "day"; }
      else { part.d = +v; set(`${part.y}-${pad(part.m)}-${pad(part.d)}`); fire(); open(false); btn.focus({ preventScroll: true }); return; }
      return draw();
    }
    if ("done" in b.dataset) { open(false); btn.focus({ preventScroll: true }); return; }
    if (b.dataset.nudge) { let t = (part.h % 12 + (part.ap === "pm" ? 12 : 0)) * 60 + part.mi + +b.dataset.nudge; t = (t + 1440) % 1440; part = { ap: t < 720 ? "am" : "pm", h: Math.floor(t / 60) % 12 || 12, mi: t % 60 }; }
    else { const k = b.parentNode.dataset.k; part[k] = k === "ap" ? v : +v; }
    set(`${pad(part.h % 12 + (part.ap === "pm" ? 12 : 0))}:${pad(part.mi)}`); fire(); draw();
  };
  box.addEventListener("keydown", e => { if (e.key === "Escape" && !pick.hidden) { open(false); btn.focus(); e.stopPropagation(); } });
  input.addEventListener("input", () => { show(false); if (!pick.hidden) open(false); }); input.addEventListener("change", () => show(true));
  return { get, set };
}
function init() { const s = document.createElement("style"); s.textContent = css; document.head.append(s); }
return { date, time, sayDate, sayTime, field, init };
})();
if (typeof module !== "undefined") module.exports = WHEN;
