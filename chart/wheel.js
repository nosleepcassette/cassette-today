/* wheel.js: the house chart wheel as SVG, ported from natal-print/src/build.py.
   Same geometry as the printed chart: Ascendant at 9 o'clock, zodiac counter-clockwise,
   element fills (fire hatch, earth solid, air plain, water dots), degree ticks, Porphyry
   cusps, aspect lines inside, planet glyphs pushed apart so none overlap.
   Two looks: "dark" (site colours) and "ink" (black on white, for printing).
   Also: placements, houses, aspects and element/mode balance as plain data. */
(() => {
const norm = x => ((x % 360) + 360) % 360;
const VS = String.fromCharCode(0xFE0E);          // "text style, not emoji" selector after each glyph
const SIGN = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
const SG = [..."♈♉♊♋♌♍♎♏♐♑♒♓"];
const ELEM = ["fire", "earth", "air", "water"], MODE = ["cardinal", "fixed", "mutable"];
const BODY = [["Sun", "☉"], ["Moon", "☽"], ["Mercury", "☿"], ["Venus", "♀"], ["Mars", "♂"], ["Jupiter", "♃"],
  ["Saturn", "♄"], ["Uranus", "♅"], ["Neptune", "♆"], ["Pluto", "♇"], ["Node", "☊"], ["Lilith", "⚸"]];
const PLANETS = BODY.slice(0, 10).map(b => b[0]);
const ROMAN = "I II III IV V VI VII VIII IX X XI XII".split(" ");
// aspect: angle, orb (Sun/Moon get +2), how it's drawn
const ASP = [["conjunct", 0, 8], ["opposite", 180, 8], ["trine", 120, 7], ["square", 90, 7], ["sextile", 60, 5]];

const signOf = l => Math.floor(norm(l) / 30);
function dm(l) { l = norm(l) % 30; let d = Math.floor(l), m = Math.round((l - d) * 60); if (m === 60) { m = 0; d++; } return [d, m]; }
function houseOf(l, cusps) {
  for (let i = 0; i < 12; i++) if (norm(l - cusps[i]) < norm(cusps[(i + 1) % 12] - cusps[i])) return i + 1;
  return 1;
}
function aspects(ch) {
  const out = [];
  for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) {
    const a = PLANETS[i], b = PLANETS[j], sep = Math.abs(((ch.P[a] - ch.P[b] + 540) % 360) - 180);
    const bonus = (i < 2 || j < 2) ? 2 : 0;
    for (const [name, ang, orb] of ASP) { const o = Math.abs(sep - ang); if (o <= orb + bonus) { out.push({ a, b, name, orb: o }); break; } }
  }
  return out.sort((x, y) => x.orb - y.orb);
}
function placements(ch) {
  const rows = BODY.map(([n, g]) => ({ n, g, l: ch.P[n] }));
  if (ch.timeKnown) rows.push({ n: "Ascendant", g: "AC", l: ch.P.Asc }, { n: "Midheaven", g: "MC", l: ch.P.MC });
  return rows.map(r => { const s = signOf(r.l), [d, m] = dm(r.l);
    return { ...r, sign: SIGN[s], sg: SG[s], d, m, house: r.g.length > 1 ? null : houseOf(r.l, ch.cusps),
      elem: ELEM[s % 4], mode: MODE[s % 3], rx: !!(ch.R && ch.R[r.n]) }; });
}
function balance(ch) {      // the ten planets only, like the print
  const e = { fire: 0, earth: 0, air: 0, water: 0 }, m = { cardinal: 0, fixed: 0, mutable: 0 };
  for (const p of PLANETS) { const s = signOf(ch.P[p]); e[ELEM[s % 4]]++; m[MODE[s % 3]]++; }
  return { e, m };
}

// colours per look. Dark mode reads the site theme's accent so the wheel matches the page.
function palette(mode, accent, fg, bg) {
  if (mode === "ink") return { bg: "#ffffff", line: "#000", lineOp: 1, minor: "#777", text: "#000", halo: "#fff", hn: "#444",
    earth: "#e4e4e4", earthOp: 1, hatch: "#9a9a9a", hatchOp: 1, dots: "#8a8a8a", dotsOp: 1, disc: "#fff",
    hard: "#000", soft: "#333", sext: "#000", dot: "#000" };
  return { bg: bg || "#05070a", line: accent, lineOp: .75, minor: accent, text: fg, halo: bg || "#05070a", hn: accent,
    earth: accent, earthOp: .13, hatch: accent, hatchOp: .45, dots: accent, dotsOp: .55, disc: bg || "#05070a",
    hard: "#ff6b4a", soft: "#7fb4ff", sext: "#8ee6c0", dot: fg };
}

/* svg(chart, {mode, accent, fg, bg, fontCss, background})
   fontCss: optional @font-face rules to embed (used for PNG export, where page fonts don't reach) */
function svg(ch, o = {}) {
  const C = palette(o.mode || "dark", o.accent || "#ffb000", o.fg || "#e9feff", o.bg);
  const R_OUT = 300, R_ZOD = 252, R_PL = 214, R_DEG = 180, R_HN = 142, R_IN = 126, S = R_OUT + 52;
  const AC = ch.P.Asc, f = v => v.toFixed(2);
  const pt = (l, r) => { const a = (180 + l - AC) * Math.PI / 180; return [r * Math.cos(a), -r * Math.sin(a)]; };
  const out = [], add = s => out.push(s);
  const ln = (l0, r0, l1, r1, attrs) => { const [x0, y0] = pt(l0, r0), [x1, y1] = pt(l1, r1); add(`<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" ${attrs}/>`); };
  const LS = `stroke="${C.line}" stroke-opacity="${C.lineOp}"`;

  add(`<defs><style>${o.fontCss || ""}
    text{font-family:VT323,monospace;text-anchor:middle;dominant-baseline:central;fill:${C.text};paint-order:stroke;stroke:${C.halo};stroke-width:4px;stroke-linejoin:round}
    .g{font-family:"NSC Astro","Noto Sans Symbols","Segoe UI Symbol","Apple Symbols",sans-serif}
    .sg{font-size:21px}.pg{font-size:24px}.pd{font-size:20px}.pm{font-size:16px;fill-opacity:.8}.rx{font-size:13px}.hn{font-size:18px;fill:${C.hn}}.angl{font-size:25px}</style>
  <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="${C.hatch}" stroke-opacity="${C.hatchOp}" stroke-width="1.2"/></pattern>
  <pattern id="dots" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.1" fill="${C.dots}" fill-opacity="${C.dotsOp}"/></pattern></defs>`);
  if (o.background) add(`<rect x="${-S}" y="${-S}" width="${2 * S}" height="${2 * S}" fill="${C.bg}"/>`);

  // zodiac ring: one annular wedge per sign, filled by element, glyph in a disc at mid-ring
  const FILL = { fire: `fill="url(#hatch)"`, earth: `fill="${C.earth}" fill-opacity="${C.earthOp}"`, air: `fill="none"`, water: `fill="url(#dots)"` };
  for (let i = 0; i < 12; i++) {
    const a0 = i * 30, a1 = a0 + 30, [ox0, oy0] = pt(a0, R_OUT), [ox1, oy1] = pt(a1, R_OUT), [ix1, iy1] = pt(a1, R_ZOD), [ix0, iy0] = pt(a0, R_ZOD);
    add(`<path d="M${f(ox0)},${f(oy0)} A${R_OUT},${R_OUT} 0 0 0 ${f(ox1)},${f(oy1)} L${f(ix1)},${f(iy1)} A${R_ZOD},${R_ZOD} 0 0 1 ${f(ix0)},${f(iy0)} Z" ${FILL[ELEM[i % 4]]} ${LS} stroke-width="1"/>`);
    const [gx, gy] = pt(a0 + 15, (R_OUT + R_ZOD) / 2);
    add(`<circle cx="${f(gx)}" cy="${f(gy)}" r="15" fill="${C.disc}"/><text x="${f(gx)}" y="${f(gy)}" class="g sg">${SG[i]}${VS}</text>`);
  }
  // degree ticks on the inner edge of the zodiac: long every 10, medium every 5
  for (let d = 0; d < 360; d++) ln(d, R_ZOD, d, R_ZOD - (d % 10 === 0 ? 11 : d % 5 === 0 ? 7 : 3.5), `${LS} stroke-width="${d % 5 === 0 ? .9 : .5}"`);
  add(`<circle r="${R_OUT}" fill="none" ${LS} stroke-width="1.2"/><circle r="${R_ZOD}" fill="none" ${LS} stroke-width="1.2"/><circle r="${R_IN}" fill="none" ${LS} stroke-width="1"/>`);

  // house cusps; the four angles heavy and labelled outside the ring (only when the birth time is known)
  const ANG = { 0: "AC", 3: "IC", 6: "DC", 9: "MC" };
  ch.cusps.forEach((l, i) => {
    const heavy = ch.timeKnown && i in ANG;
    ln(l, R_IN, l, heavy ? R_OUT + 14 : R_ZOD - 12, `${LS} stroke-width="${heavy ? 2.6 : .9}"`);
    if (heavy) { const [lx, ly] = pt(l, R_OUT + 32); add(`<text x="${f(lx)}" y="${f(ly)}" class="angl">${ANG[i]}</text>`); }
    const nxt = ch.cusps[(i + 1) % 12], [hx, hy] = pt(l + norm(nxt - l) / 2, R_HN);
    add(`<text x="${f(hx)}" y="${f(hy)}" class="hn">${ROMAN[i]}</text>`);
  });

  // aspect lines, under the glyphs. hard = solid, trine = dashed, sextile = dotted (conjunctions have no line)
  const STY = { square: `stroke="${C.hard}" stroke-width="1.9"`, opposite: `stroke="${C.hard}" stroke-width="1.9"`,
    trine: `stroke="${C.soft}" stroke-width="1.2" stroke-dasharray="7 3.5"`, sextile: `stroke="${C.sext}" stroke-width="1.6" stroke-dasharray="0.1 4" stroke-linecap="round"` };
  for (const a of aspects(ch)) { if (a.name === "conjunct") continue;
    ln(ch.P[a.a], R_IN, ch.P[a.b], R_IN, STY[a.name]);
    for (const p of [a.a, a.b]) { const [x, y] = pt(ch.P[p], R_IN); add(`<circle cx="${f(x)}" cy="${f(y)}" r="2" fill="${C.dot}"/>`); } }

  // planets: relax crowded glyphs apart (9 degrees minimum), leader line back to the true spot
  const names = BODY.map(b => b[0]), disp = Object.fromEntries(names.map(n => [n, ch.P[n]]));
  const GAP = 10;
  for (let it = 0; it < 200; it++) {
    let moved = false; const ord = [...names].sort((a, b) => norm(disp[a]) - norm(disp[b]));
    for (let i = 0; i < ord.length; i++) { const a = ord[i], b = ord[(i + 1) % ord.length], gap = norm(disp[b] - disp[a]);
      if (gap < GAP) { const push = (GAP - gap) / 2 + .01; disp[a] -= push; disp[b] += push; moved = true; } }
    if (!moved) break;
  }
  for (const [n, g] of BODY) {
    const l = ch.P[n], [d, m] = dm(l);
    ln(l, R_ZOD, l, R_ZOD - 14, `stroke="${C.text}" stroke-width="2"`);
    ln(l, R_ZOD - 14, disp[n], R_PL + 11, `stroke="${C.minor}" stroke-opacity=".8" stroke-width=".6"`);
    // glyph, then degrees and minutes stacked toward the centre, so labels stay as narrow as the glyph.
    // text is wider than it is tall, so near the horizon the three spread further apart
    const side = Math.abs(pt(disp[n], 1)[0]);
    const [gx, gy] = pt(disp[n], R_PL + 8 * side), [dx, dy] = pt(disp[n], R_DEG + 8 + 8 * side), [mx, my] = pt(disp[n], R_DEG - 12 + side);
    // NSC Astro has no Sun, and browsers place a borrowed one differently, so it's drawn
    if (n === "Sun") add(`<circle cx="${f(gx)}" cy="${f(gy)}" r="10" fill="${C.halo}"/><circle cx="${f(gx)}" cy="${f(gy)}" r="7.6" fill="none" stroke="${C.text}" stroke-width="1.7"/><circle cx="${f(gx)}" cy="${f(gy)}" r="1.5" fill="${C.text}"/>`);
    else add(`<text x="${f(gx)}" y="${f(gy)}" class="g pg">${g}${VS}</text>`);
    add(`<text x="${f(dx)}" y="${f(dy)}" class="pd">${d}°</text>`);
    add(`<text x="${f(mx)}" y="${f(my)}" class="pm">${String(m).padStart(2, "0")}'${ch.R && ch.R[n] ? `<tspan class="g rx">℞</tspan>` : ""}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-S} ${-S} ${2 * S} ${2 * S}" role="img" aria-label="Natal chart wheel">${out.join("")}</svg>`;
}
window.WHEEL = { svg, placements, aspects, balance, houseOf, SIGN, SG, BODY, ELEM, MODE, ROMAN, dm, norm };
})();
