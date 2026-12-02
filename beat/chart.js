/* chart.js: natal chart from birth data, computed on this device. Planets via astronomy-engine
   (MIT, Don Cross); Ascendant/MC by spherical trig, Porphyry houses, osculating true node,
   mean Lilith. Checked against Swiss Ephemeris: within ~1 arcminute (Lilith ~5'). */
const A = (typeof Astronomy !== "undefined") ? Astronomy : require("astronomy-engine");
const D2R = Math.PI / 180, R2D = 180 / Math.PI, norm = x => ((x % 360) + 360) % 360;
// local wall-clock time in an IANA zone -> UTC Date. Intl knows historical DST rules.
function zonedToUtc(y, mo, d, h, mi, tz) {
  let guess = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(guess)).map(x => [x.type, x.value]));
    const asIf = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    guess += Date.UTC(y, mo - 1, d, h, mi) - asIf;
  }
  return new Date(guess);
}
function eclLon(body, t) {
  if (body === "Sun") return A.SunPosition(t).elon;
  if (body === "Moon") return A.EclipticGeoMoon(t).lon;
  return A.Ecliptic(A.GeoVector(body, t, true)).elon;
}
function trueNode(t) {           // node of the Moon's osculating orbit
  const p = tt => { const m = A.EclipticGeoMoon(tt), r = m.dist;
    return [r * Math.cos(m.lat * D2R) * Math.cos(m.lon * D2R), r * Math.cos(m.lat * D2R) * Math.sin(m.lon * D2R), r * Math.sin(m.lat * D2R)]; };
  const a = p(t.AddDays(-0.01)), b = p(t.AddDays(0.01)), r = p(t);
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
  return norm(Math.atan2(h[0], -h[1]) * R2D);
}
function chart(utcDate, lat, lonE) {
  const t = A.MakeTime(utcDate), T = t.tt / 36525;
  const P = {};
  for (const b of ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]) P[b] = norm(eclLon(b, t));
  P.Node = trueNode(t);
  P.Lilith = norm(83.3532465 + 4069.0137287 * T - 0.01032 * T * T + 180);   // mean lunar apogee (Meeus)
  const eps = (23.4392911 - 0.0130042 * T) * D2R;
  const ramc = norm(A.SiderealTime(t) * 15 + lonE) * D2R, phi = lat * D2R;
  const mc = norm(Math.atan2(Math.sin(ramc), Math.cos(ramc) * Math.cos(eps)) * R2D);
  let asc = norm(Math.atan2(Math.cos(ramc), -(Math.sin(ramc) * Math.cos(eps) + Math.tan(phi) * Math.sin(eps))) * R2D);
  P.Asc = asc; P.MC = mc;
  // retrograde: does the apparent longitude go backwards across one day around birth?
  const R = {};
  for (const b of ["Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]) {
    const d = eclLon(b, t.AddDays(0.5)) - eclLon(b, t.AddDays(-0.5));
    R[b] = ((d + 540) % 360) - 180 < 0;
  }
  // Porphyry: trisect each quadrant between the angles
  const ic = norm(mc + 180), dsc = norm(asc + 180), cusps = [];
  const q = (a, b) => { const span = norm(b - a); return [a, norm(a + span / 3), norm(a + 2 * span / 3)]; };
  cusps.push(...q(asc, ic), ...q(ic, dsc), ...q(dsc, mc), ...q(mc, asc));
  return { P, R, cusps, utc: utcDate.toISOString(), timeKnown: true };
}
// no birth time: a solar chart. Planets at local noon, the Sun on the Ascendant,
// equal houses from there. The Moon can be off by up to ~6.5 degrees either way.
function solarChart(utcNoon, lat, lonE) {
  const c = chart(utcNoon, lat, lonE);
  const asc = c.P.Sun; c.P.Asc = asc; c.P.MC = norm(asc + 270);
  c.cusps = Array.from({ length: 12 }, (_, i) => norm(asc + 30 * i)); c.timeKnown = false;
  return c;
}
const SIGNS = "Ari Tau Gem Can Leo Vir Lib Sco Sag Cap Aqu Pis".split(" ");
const fmt = l => { l = norm(l); let d = Math.floor(l % 30), m = Math.round((l % 1) * 60); if (m === 60) { m = 0; d++; } return `${d}${SIGNS[Math.floor(l / 30)]}${String(m).padStart(2, "0")}`; };
const CHART = { chart, solarChart, zonedToUtc, fmt };
if (typeof module !== "undefined") module.exports = CHART; else self.CHART = CHART;
