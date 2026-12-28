// Sol de la ville : chaussées fusionnées (carrefours arrondis), bordures, trottoirs, marquages,
// passages piétons, ponts, rails, places pavées et pelouses.
import { ClipperLib as CL, earcut } from '../vendor/data.js';
import { hash, clamp } from './geo.js';
import { segDist, EdgeGrid, inside } from './buildings.js';
import { area } from './tiles.js';

export const K = { ASPHALT: 0, PAVER: 1, SIDEWALK: 2, COBBLE: 3, GRAVEL: 4, GRASS: 5, KERB: 6, PAINT: 7, STEEL: 8, CONCRETE: 9, QUAY: 10, YELLOW: 11, ASPHALT2: 12 };
const Q = 100, LEFT = new Set(['GB', 'IE', 'JP', 'AU', 'NZ', 'IN', 'TH', 'ZA', 'HK', 'SG', 'MY', 'ID', 'KE', 'MT', 'CY', 'PK', 'LK', 'JM', 'UG', 'TZ']);
export const leftHand = cc => LEFT.has(cc);

const toC = r => r.map(p => ({ X: Math.round(p[0] * Q), Y: Math.round(p[1] * Q) }));
const fromC = r => r.map(p => [p.X / Q, p.Y / Q]);
const bool = (type, a, b) => {
  const c = new CL.Clipper(), t = new CL.PolyTree(); if (a.length) c.AddPaths(a, CL.PolyType.ptSubject, true); if (b?.length) c.AddPaths(b, CL.PolyType.ptClip, true);
  c.Execute(type, t, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero); return t;
};
const paths = t => CL.Clipper.PolyTreeToPaths(t);
const union = a => paths(bool(CL.ClipType.ctUnion, a)), diff = (a, b) => paths(bool(CL.ClipType.ctDifference, a, b)), inter = (a, b) => paths(bool(CL.ClipType.ctIntersection, a, b));
const off = (a, d, join = CL.JoinType.jtRound) => { if (!a.length) return []; const o = new CL.ClipperOffset(2, 6), r = new CL.Paths(); o.AddPaths(a, join, CL.EndType.etClosedPolygon); o.Execute(r, d * Q); return r; };
function buffer(lines) {                      // lignes [{pts,w}] → polygones
  const by = new Map(); for (const l of lines) { const k = Math.round(l.w * 5); (by.get(k) || by.set(k, []).get(k)).push(toC(l.pts)); }
  const out = [];
  for (const [k, ls] of by) { const o = new CL.ClipperOffset(2, 6), r = new CL.Paths(); o.AddPaths(ls, CL.JoinType.jtRound, CL.EndType.etOpenRound); o.Execute(r, k / 10 * Q); out.push(...r); }
  return out;
}
const polysOf = p => { const o = []; const walk = n => { for (const c of n.Childs()) { if (!c.IsHole()) o.push([fromC(c.Contour()), ...c.Childs().map(h => fromC(h.Contour()))]); walk(c); } }; walk(p); return o; };

export class Ground {                          // maillage du sol : position + matière
  constructor() { this.p = []; this.n = []; this.k = []; this.i = []; this.m = new Map(); }
  vert(x, y, z, n, k) { this.p.push(x, y, z); if (n) this.n.push(n[0], n[1], n[2]); this.k.push(k); return this.k.length - 1; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  pack(ox, oz) {
    const n = this.k.length, pos = new Float32Array(this.p), nr = new Int8Array(n * 4); for (let i = 0; i < n; i++) { pos[i * 3] -= ox; pos[i * 3 + 2] -= oz; for (let k = 0; k < 3; k++) nr[i * 4 + k] = Math.round(this.n[i * 3 + k] * 127); }
    return { n, pos, nr, k: new Uint8Array(this.k), i: n > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i) };
  }
}
// Triangule et plaque un polygone sur le relief, en subdivisant les grandes arêtes (sans fissures).
export function drape(G, poly, dem, dy, kind, maxE = 13) {
  const fl = [], hi = []; poly.forEach((r, i) => { if (i) hi.push(fl.length / 2); for (const q of r) fl.push(q[0], q[1]); });
  const t = earcut(fl, hi), id = new Map(), M2 = maxE * maxE;
  const V = (x, z) => { const k = Math.round(x * 50) * 67108864 + Math.round(z * 50); let v = id.get(k); if (v === undefined) id.set(k, v = G.vert(x, dem.h(x, z) + dy, z, G.nu ? null : dem.normal(x, z), kind)); return v; };
  const st = [];
  for (let i = 0; i < t.length; i += 3) {
    let a = [fl[t[i] * 2], fl[t[i] * 2 + 1]], b = [fl[t[i + 1] * 2], fl[t[i + 1] * 2 + 1]], c = [fl[t[i + 2] * 2], fl[t[i + 2] * 2 + 1]];
    if ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) > 0) [b, c] = [c, b]; st.push([a, b, c]);
  }
  while (st.length) {
    const [a, b, c] = st.pop(), ab = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2, bc = (b[0] - c[0]) ** 2 + (b[1] - c[1]) ** 2, ca = (c[0] - a[0]) ** 2 + (c[1] - a[1]) ** 2, m = Math.max(ab, bc, ca);
    if (m <= M2) { G.i.push(V(a[0], a[1]), V(b[0], b[1]), V(c[0], c[1])); continue; }
    const mid = (p, q) => { const f = p[0] < q[0] || p[0] === q[0] && p[1] < q[1]; const [u, v] = f ? [p, q] : [q, p]; return [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]; };
    if (m === ab) { const q = mid(a, b); st.push([a, q, c], [q, b, c]); } else if (m === bc) { const q = mid(b, c); st.push([a, b, q], [a, q, c]); } else { const q = mid(c, a); st.push([a, b, q], [q, b, c]); }
  }
}

export const lenOf = p => { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; };
export function cutLine(pts, a, b) {          // tronçon entre fractions a et b
  const L = lenOf(pts), s0 = a * L, s1 = b * L, o = []; let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i], l = Math.hypot(q[0] - p[0], q[1] - p[1]), at = t => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    if (s + l >= s0 && s <= s1) { const t0 = clamp((s0 - s) / l, 0, 1), t1 = clamp((s1 - s) / l, 0, 1); if (!o.length) o.push(at(t0)); if (t1 > t0) o.push(at(t1)); }
    s += l;
  }
  return o.length > 1 ? o : null;
}
const invert = iv => { iv = iv.slice().sort((a, b) => a[0] - b[0]); const o = []; let c = 0; for (const [a, b] of iv) { if (a > c + 1e-4) o.push([c, a]); c = Math.max(c, b); } if (c < 1 - 1e-4) o.push([c, 1]); return o; };
export function resample(pts, step) {
  const o = [pts[0]]; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], q = pts[i], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let k = 1; k <= n; k++) o.push([p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]); }
  return o;
}

// Prépare le réseau d'une tuile : largeurs réelles entre façades, trottoirs, ponts, carrefours.
// Hauteur minimale d'un tablier au-dessus d'un plan d'eau : plus la rive est loin, plus le pont est haut (Golden Gate ≈ 50 m, pont de ville ≈ 8 m).
// Ne dépend que du lieu, donc deux tuiles voisines trouvent la même hauteur.
export function tirant(water, dem, box) {
  const P = []; for (const w of water) { const E = []; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const r of w.poly) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; E.push(a[0], a[1], b[0], b[1]); x0 = Math.min(x0, a[0]); x1 = Math.max(x1, a[0]); z0 = Math.min(z0, a[1]); z1 = Math.max(z1, a[1]); } P.push({ poly: w.poly, E, b: [x0, z0, x1, z1] }); }
  const bord = (a, b, i) => { const k = i ? [box[1], box[3]] : [box[0], box[2]]; return Math.abs(a - b) < .5 && (a < k[0] + 1 || a > k[1] - 1); }; // arête due au découpage de la tuile
  return (x, z) => { for (const p of P) { if (x < p.b[0] || x > p.b[2] || z < p.b[1] || z > p.b[3] || !inside(p.poly[0], x, z) || p.poly.slice(1).some(h => inside(h, x, z))) continue; let d = 700; for (let i = 0; i < p.E.length; i += 4) { const a = p.E; if (Math.min(a[i], a[i + 2]) - x > d || x - Math.max(a[i], a[i + 2]) > d || Math.min(a[i + 1], a[i + 3]) - z > d || z - Math.max(a[i + 1], a[i + 3]) > d) continue; if (bord(a[i], a[i + 2], 0) || bord(a[i + 1], a[i + 3], 1)) continue; d = Math.min(d, segDist(x, z, a[i], a[i + 1], a[i + 2], a[i + 3])[0]); } return dem.water(x, z) + 4 + Math.min(46, d * .08); } return -1e9; };
}
// Croisements sans carrefour : l'une des deux routes passe au-dessus. La carte le dit (pont, niveau) ; sinon c'est celle dont le terrain se creuse dessous.
// Le tablier est ensuite prolongé jusqu'au vrai haut du talus, au besoin sur le tronçon suivant : une voie rapide ne plonge plus à côté de son pont.
const LIBRE = 5.3; // du sol de la route du dessous au-dessus du tablier
function croisements(roads, dem) {
  const G = new EdgeGrid(32), M = 1e9; for (const r of roads) { r.len = lenOf(r.pts); r.sous = []; r.dessus = []; if (r.len < 1 || !(r.drive || r.rail || r.fl.bridge.length || r.doute)) continue; let s = 0; for (let i = 1; i < r.pts.length; i++) { const p = r.pts[i - 1], q = r.pts[i]; G.add(p[0], p[1], q[0], q[1], { r, s }); s += Math.hypot(q[0] - p[0], q[1] - p[1]); } r.iv = r.fl.bridge.map(v => [v[0] * r.len, v[1] * r.len]); }
  for (const r of roads) if (r.cls === 'service' && r.level >= 2 && r.iv) { r.fl.tunnel = [[0, 1]]; r.fl.bridge = []; r.iv = []; } // rampes d'un parking à étages
  const at = (r, s) => { s = clamp(s, 0, r.len); for (let i = 1; i < r.pts.length; i++) { const p = r.pts[i - 1], q = r.pts[i], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (s <= l || i === r.pts.length - 1) return [p[0] + (q[0] - p[0]) * s / l, p[1] + (q[1] - p[1]) * s / l, (q[0] - p[0]) / l, (q[1] - p[1]) / l]; s -= l; } };
  const H = (r, s) => { const p = at(r, s); return dem.h(p[0], p[1]); }, creux = (r, s) => { const h = H(r, s); let a = -M, b = -M; for (let d = 10; d <= 45; d += 7) { if (s - d >= 0) a = Math.max(a, H(r, s - d)); if (s + d <= r.len) b = Math.max(b, H(r, s + d)); } return Math.min(a, b) - h; };
  const dans = (l, s, m = 4) => l.some(v => s > v[0] - m && s < v[1] + m), niv = (r, s) => Math.max(r.niv.length ? 0 : r.level, ...r.niv.filter(v => s >= v[0] * r.len - 3 && s <= v[1] * r.len + 3).map(v => v[2])), vu = new Set();
  for (const l of G.m.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const e = l[i], f = l[j], A = e[4].r, B = f[4].r; if (A === B) continue; const ax = e[2] - e[0], az = e[3] - e[1], bx = f[2] - f[0], bz = f[3] - f[1], d = ax * bz - az * bx, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), sin = Math.abs(d) / (la * lb); if (sin < .2) continue;
    const t = ((f[0] - e[0]) * bz - (f[1] - e[1]) * bx) / d, u = ((f[0] - e[0]) * az - (f[1] - e[1]) * ax) / d; if (t < 0 || t > 1 || u < 0 || u > 1) continue; const x = e[0] + ax * t, z = e[1] + az * t, k = Math.round(x * 4) + '/' + Math.round(z * 4); if (vu.has(k)) continue; vu.add(k);
    if (A.con.some((c, n) => A.cp[n] && B.con.includes(c) && Math.hypot(A.cp[n][0] - x, A.cp[n][1] - z) < 18)) continue; // vrai carrefour
    const sa = e[4].s + t * la, sb = f[4].s + u * lb; if (dans(A.fl.tunnel.map(v => [v[0] * A.len, v[1] * A.len]), sa) || dans(B.fl.tunnel.map(v => [v[0] * B.len, v[1] * B.len]), sb)) continue;
    if (A.cls === 'service' && B.cls === 'service') continue; const na = niv(A, sa), nb = niv(B, sb), pa = dans(A.iv, sa) || A.doute && creux(A, sa) > 1.6, pb = dans(B.iv, sb) || B.doute && creux(B, sb) > 1.6; let haut = 0; if (Math.min(na, nb) < 0 && !pa && !pb && Math.max(creux(A, sa), creux(B, sb)) < 1.6) continue; // galerie enterrée : rien à enjamber
    if (pa !== pb) haut = pa ? 1 : -1; else if (na !== nb) haut = Math.sign(na - nb); else if (pa) haut = A.rank >= B.rank ? 1 : -1; else if (Math.max(A.rank, B.rank) >= 5 || A.rail || B.rail) { const ca = creux(A, sa), cb = creux(B, sb); if (Math.max(ca, cb) > 2.4 && Math.abs(ca - cb) > 1.5) haut = ca > cb ? 1 : -1; }
    if (!haut) continue; const [D, sd, S, ss] = haut > 0 ? [A, sa, B, sb] : [B, sb, A, sa], m = (S.w / 2 + (S.rail ? 1.5 : 2.5)) / Math.max(.45, sin); D.iv.push([clamp(sd - m, 0, D.len), clamp(sd + m, 0, D.len)]); D.sous.push([x, z, S.w / 2 / Math.max(.5, sin) + 1.2, sd, S, ss]); S.dessus.push([ss, D.w / 2 / Math.max(.45, sin)]);
  }
  const bouts = new Map(); for (const r of roads) if (r.iv && r.con.length > 1) for (const e of [0, 1]) { const c = r.con[e ? r.con.length - 1 : 0], p = r.cp[e ? r.con.length - 1 : 0], q = r.pts[e ? r.pts.length - 1 : 0]; if (p && Math.hypot(p[0] - q[0], p[1] - q[1]) < 2) (bouts.get(c) || bouts.set(c, []).get(c)).push([r, e]); }
  const suite = (r, e) => { const c = r.con[e ? r.con.length - 1 : 0], [, , tx, tz] = at(r, e ? r.len : 0), sg = e ? 1 : -1; let b = null, bs = .9; for (const [q, f] of bouts.get(c) || []) { if (q === r || q.rail !== r.rail || !!q.drive !== !!r.drive) continue; const [, , ux, uz] = at(q, f ? q.len : 0), k = (tx * ux + tz * uz) * sg * (f ? -1 : 1) + (q.name === r.name ? .05 : 0) - (q.sub !== r.sub ? .05 : 0); if (k > bs) { bs = k; b = [q, f]; } } return b; };
  const plus = [], parcours = (r, s, e, max, stop) => { let q = r, sg = e ? 1 : -1, d = 0, h = H(q, s); const pas = [[q, s, 0, h]]; while (d < max && !stop?.(pas, d)) { let n = s + sg * 3; if (n < 0 || n > q.len) { const w = suite(q, sg > 0 ? 1 : 0); if (!w) break; q = w[0]; sg = w[1] ? -1 : 1; n = w[1] ? q.len : 0; } s = n; d += 3; pas.push([q, s, d, h = H(q, s)]); } return pas; };
  const etend = (r, v, e, f) => { if (f[0] === r) { v[e] = f[1]; return; } v[e] = e ? r.len : 0; let w = [r, e]; for (let k = 0; k < 6; k++) { w = suite(w[0], w[1]); if (!w) break; const [q2, e2] = w; if (q2 === f[0]) { plus.push([q2, e2 ? [f[1], q2.len] : [0, f[1]]]); break; } plus.push([q2, [0, q2.len]]); w = [q2, e2 ? 0 : 1]; } };
  for (const r of roads) if (r.iv && (r.rank >= 8 || r.rail && !/tram|light_rail|subway/.test(r.cls))) { // une voie rapide n'a pas de creux court et profond : la carte a oublié l'ouvrage, sauf si elle passe elle-même sous une route
    const tu = r.fl.tunnel.map(v => [v[0] * r.len, v[1] * r.len]); for (let s = 10; s < r.len - 10; s += 6) if (!dans(r.iv, s, 12) && !dans(tu, s, 70) && !r.dessus.some(d => Math.abs(d[0] - s) < 60) && creux(r, s) > 1.7) r.iv.push([s - 3, s + 3]);
  }
  for (const r of roads) if (r.iv?.length) {
    r.iv.sort((a, b) => a[0] - b[0]); const O = []; for (const v of r.iv) { const p = O[O.length - 1]; if (p && v[0] - p[1] < 14) p[1] = Math.max(p[1], v[1]); else O.push(v.slice()); } r.iv = O; const vite = r.rank >= 8 || r.rail, max = vite ? 45 : r.rank >= 5 ? 30 : r.drive ? 16 : 8, seuil = vite ? .06 : .11;
    for (const v of O) {
      const bas = r.sous.filter(c => c[3] > v[0] - 2 && c[3] < v[1] + 2), haut = [0, 0];
      for (const e of [0, 1]) { // on remonte le talus
        let dernier = 0; const pas = parcours(r, v[e], e, max, (p, d) => { const n = p.length; if (n > 1 && (p[n - 1][3] - p[n - 2][3]) / 3 > seuil) dernier = d + 2; return d - dernier >= 14; });
        let f = null; for (const p of pas) if (p[2] <= dernier + 1.5) f = p; haut[e] = pas[0][3]; if (!dernier || f[3] - pas[0][3] < .5) continue; haut[e] = f[3]; etend(r, v, e, f);
      }
      if (vite || r.rank >= 4) { let besoin = 0; for (const c of bas) besoin = Math.max(besoin, dem.h(c[0], c[1]) + LIBRE * (c[4].iv?.length && dans(c[4].iv, c[5], 0) ? 1.8 : 1) - Math.min(haut[0], haut[1])); if (besoin > .4) for (const e of [0, 1]) { const D = Math.min(60, besoin / .06) - Math.min(...bas.map(c => Math.abs(c[3] - v[e]))); if (D > 3 && v[e] > 0 && v[e] < r.len) { const pas = parcours(r, v[e], e, D); etend(r, v, e, pas[pas.length - 1]); } } } // terrain trop plat dessous : il faut une rampe
    }
  }
  for (const [r, v] of plus) r.iv.push(v);
  for (const r of roads) if (r.iv) { r.iv.sort((a, b) => a[0] - b[0]); const O = []; for (const v of r.iv) { const p = O[O.length - 1]; if (p && v[0] - p[1] < 10) p[1] = Math.max(p[1], v[1]); else if (v[1] - v[0] > .3) O.push(v); } r.fl.bridge = O.map(v => [v[0] < 2 ? 0 : v[0] / r.len, r.len - v[1] < 2 ? 1 : v[1] / r.len]); r.iv = null; }
}
export function prepareRoads(roads, grid, dem, cc, eau = () => -1e9) {
  croisements(roads, dem);
  // la carte oublie parfois le pont sur quelques mètres (pied des tours, bord de tuile) : on bouche s'il y a de l'eau dessous
  for (const r of roads) if (r.fl.bridge.length) {
    const L = lenOf(r.pts), eauA = t => { const c = cutLine(r.pts, Math.max(0, t - 1e-4), Math.min(1, t + 1e-4)); return !!c && eau(c[0][0], c[0][1]) > -1e8; }, I = r.fl.bridge.map(v => [v[0], v[1]]).sort((a, b) => a[0] - b[0]), O = [];
    for (const v of I) { const p = O[O.length - 1], g = p ? (v[0] - p[1]) * L : 0; if (p && (g < 3 || g < 160 && eauA((p[1] + v[0]) / 2))) p[1] = Math.max(p[1], v[1]); else O.push(v); }
    if (O[0][0] > 0 && O[0][0] * L < 80 && eauA(0)) O[0][0] = 0; const f = O[O.length - 1]; if (f[1] < 1 && (1 - f[1]) * L < 80 && eauA(1)) f[1] = 1; r.fl.bridge = O;
  }
  const node = new Map(); // carrefours
  for (const r of roads) if (r.drive && r.sub !== 'driveway' && r.sub !== 'parking_aisle') r.con.forEach((c, i) => { let n = node.get(c); if (!n) node.set(c, n = { n: 0, w: 0 }); n.n += i === 0 || i === r.con.length - 1 ? 1 : 2; n.w = Math.max(n.w, r.w); });
  const surf = [], bridges = [], NA = cc === 'US' || cc === 'CA' || cc === 'AU', WMAX = { primary: [19, 16], secondary: [16, 14], tertiary: [11.5, 9.5], residential: NA ? [11, 10] : [9.4, 7.6], unclassified: NA ? [11, 10] : [9, 7.4], trunk: [20, 14] };
  // autres voies et rives : bornent l'élargissement d'une chaussée
  const rg = new EdgeGrid(24); roads.forEach((r, i) => { if ((r.drive || r.rail || r.cls === 'cycleway') && !r.fl.tunnel.length) for (let k = 1; k < r.pts.length; k++) rg.add(r.pts[k - 1][0], r.pts[k - 1][1], r.pts[k][0], r.pts[k][1], i); });
  const groups = new Map();
  for (let ri = 0; ri < roads.length; ri++) { const r = roads[ri];
    const iv = [...r.fl.bridge, ...r.fl.tunnel]; r.urban = 0; r.sl = r.sr = 0;
    const full = lenOf(r.pts); r.len = full; if (full < 1) continue;
    if (r.drive) {
      const dl = [], dr = [], ol = [], or = [], n = Math.max(1, Math.floor(full / 9)); let hits = 0; const S = resample(r.pts, Math.max(4, full / n));
      for (let i = 0; i < S.length; i++) {
        const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l; let L = 40, R = 40;
        grid.near(S[i][0], S[i][1], 22, e => { // distance perpendiculaire à la façade
          const ex = e[2] - e[0], ez = e[3] - e[1], d = nx * ez - nz * ex; if (Math.abs(d) < 1e-6) return;
          const px = e[0] - S[i][0], pz = e[1] - S[i][1], t = (px * ez - pz * ex) / d, u = (px * nz - pz * nx) / d; if (u < 0 || u > 1) return; if (t > 0) R = Math.min(R, t); else L = Math.min(L, -t);
        });
        let L2 = 44, R2 = 44; rg.near(S[i][0], S[i][1], 22, e => {
          if (e[4] === ri) return; const ex = e[2] - e[0], ez = e[3] - e[1], d = nx * ez - nz * ex, el = Math.hypot(ex, ez); if (Math.abs(d) < .85 * el) return;
          const px = e[0] - S[i][0], pz = e[1] - S[i][1], t = (px * ez - pz * ex) / d, u = (px * nz - pz * nx) / d; if (u < 0 || u > 1 || Math.abs(t) < 1) return; if (t > 0) R2 = Math.min(R2, t); else L2 = Math.min(L2, -t);
        });
        ol.push(L2); or.push(R2); dl.push(L); dr.push(R); if (L < 25) hits++; if (R < 25) hits++;
      }
      const q = (a, f) => a.slice().sort((x, y) => x - y)[Math.floor((a.length - 1) * f)];
      r.urban = hits / (2 * S.length); const lq = q(dl, .2), rq = q(dr, .2), covered = lq < 1 && rq < 1;
      if (!covered) { const av = Math.min(lq, rq) * 2 - 1.6; if (av < r.w && r.fl.bridge.length === 0) r.w = Math.max(2.9, av); }
      r.cap = 1e9; const mx = WMAX[r.cls]; if (mx && !r.wr && !covered && r.urban > .45 && r.sub !== 'link' && !r.fl.bridge.length) {
        const wk = r.rank >= 7 ? 5 : r.rank >= 6 ? 4.2 : 2.6, fr = (d, o) => Math.min(q(d, .35) - wk, q(o, .35) / 2 - .4); r.cap = Math.max(r.w, 2 * Math.min(fr(dl, ol), fr(dr, or))); const w = clamp(r.cap, r.w, mx[r.oneway ? 1 : 0]), k = r.name + '|' + r.cls + '|' + (r.oneway ? 1 : 0);
        let g = groups.get(k); if (!g) groups.set(k, g = { s: 0, l: 0, m: [] }); g.s += w * full; g.l += full; g.m.push(r); r.w = w; r.dq = [q(dl, .5), q(dr, .5)];
      }
      const side = r.cls !== 'motorway' && r.cls !== 'trunk' && r.cls !== 'track' && (r.cls !== 'service' || r.urban > 0.6) && r.urban > 0.3 && r.sub !== 'parking_aisle' && r.sub !== 'driveway';
      if (side) { const sw = d => clamp(d - r.w / 2 + 0.4, 1.2, r.rank >= 6 ? 5 : 3.6); r.sl = sw(q(dl, .5)); r.sr = sw(q(dr, .5)); if (r.w < 3.4 && r.cls !== 'service') { r.sl = Math.min(r.sl, 1.4); r.sr = Math.min(r.sr, 1.4); } }
    }
    r.iv = iv;
  }
  // même rue, même largeur d'un pâté de maisons à l'autre
  for (const [k, g] of groups) if (k[0] !== '|') for (const r of g.m) { const w = Math.min(g.s / g.l, r.cap); if (r.sl) { r.sl = clamp(r.dq[0] - w / 2 + .4, 1.2, r.rank >= 6 ? 5 : 3.6); r.sr = clamp(r.dq[1] - w / 2 + .4, 1.2, r.rank >= 6 ? 5 : 3.6); } r.w = w; }
  // stationnement : seulement là où il reste la place de se croiser, à cheval sur le trottoir s'il est assez large. pk = [emprise à gauche, à droite, part sur le trottoir]
  for (const r of roads) { r.pk = null; if (!r.drive || !r.sl || r.rank > 6 || r.sub === 'driveway' || r.sub === 'parking_aisle' || r.fl.bridge.length || r.urban < .3) continue; const sl = Math.min(r.sl, r.sr), e = sl >= 2.5 ? 1 : sl >= 1.9 ? .6 : 0, k = 2.02 - e, libre = r.oneway ? 3.1 : 5.3; if (r.w - 2 * k >= libre && hash(r.seed * 91, 5) < .6) r.pk = [k, k, e]; else if (r.w - k >= libre) r.pk = r.seed < .5 ? [0, k, e] : [k, 0, e]; }
  for (const r of roads) for (const c of r.drive ? r.con : []) { const n = node.get(c); if (n) n.w = Math.max(n.w, r.w); }
  for (const r of roads) { const iv = r.iv; if (!iv) continue;
    for (const [a, b] of invert(iv)) { const p = cutLine(r.pts, a, b); if (p) surf.push({ r, pts: p, a, b, w: r.w }); }
    for (const [a, b] of r.fl.bridge) { const p = cutLine(r.pts, a, b); if (p) bridges.push({ r, pts: p, a, b, w: r.w }); }
  }
  // ponts : altitude interpolée entre les culées, continue d'un tronçon à l'autre. Trois passes : un pont peut en enjamber un autre
  const bn = new Map(), key = p => Math.round(p[0]) * 1048576 + Math.round(p[1]), P = .075, noeud = (b, p) => { const k = key(p); let n = bn.get(k); if (!n) bn.set(k, n = { h: dem.h(p[0], p[1]), m: eau(p[0], p[1]), fix: false, l: [], p }); n.l.push(b); return n; };
  const pose = b => { b.L = lenOf(b.pts); b.n0 = noeud(b, b.pts[0]); b.n1 = noeud(b, b.pts[b.pts.length - 1]); (b.r.bb ??= []).push(b); }, ancre = new Set(); for (const s of surf) { ancre.add(key(s.pts[0])); ancre.add(key(s.pts[s.pts.length - 1])); } bridges.forEach(pose);
  for (const n of bn.values()) { const k = key(n.p); n.fix = n.l.length === 1 || ancre.has(k); if (n.l.length > 1 && n.fix) { const D = n.l.map(b => { const a = b.n0 === n ? 0 : b.pts.length - 1, p = b.pts[a], q = b.pts[a ? a - 1 : 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; }); if (D.some((u, i) => D.some((v, j) => j > i && u[0] * v[0] + u[1] * v[1] < -.85))) n.fix = false; /* le pont continue tout droit */ } if (!n.fix) n.h = Math.max(n.h, n.m); }
  const dessous = c => { for (const b of c[4].bb || []) if (b.prof && c[5] > b.a * c[4].len - 1 && c[5] < b.b * c[4].len + 1) { let m = 1e9, y = 0; for (const p of b.prof) { const d = Math.abs(p[3] - c[5] + b.a * c[4].len); if (d < m) { m = d; y = p[2]; } } return y; } return dem.h(c[0], c[1]); };
  for (let passe = 0; passe < 3; passe++) {
    for (const r of new Set(bridges.map(b => b.r))) for (const c of r.sous || []) c[6] = dessous(c) + LIBRE;
    for (const n of bn.values()) { n.cap = n.fix ? n.h : 1e9; n.k = n.m; if (!n.fix) for (const b of n.l) for (const c of b.r.sous || []) n.k = Math.max(n.k, c[6] - P * Math.max(0, Math.hypot(n.p[0] - c[0], n.p[1] - c[1]) - c[2] - 5)); }
    for (let it = 0; it < 12; it++) for (const b of bridges) { const p = b.L * .1; b.n0.cap = Math.min(b.n0.cap, b.n1.cap + p); b.n1.cap = Math.min(b.n1.cap, b.n0.cap + p); }
    for (let it = 0; it < 60; it++) for (const n of bn.values()) if (!n.fix) { let s = 0, w = 0; for (const b of n.l) { const o = b.n0 === n ? b.n1 : b.n0, k = 1 / Math.max(1, b.L); s += o.h * k; w += k; } n.h = Math.max(Math.min(Math.max(s / w, n.k), n.cap), Math.min(n.m, n.cap + 3)); }
    for (let k = 0; k < 4; k++) { // une bretelle qui quitte le pont en descend en pente douce
      const neuf = []; for (let i = surf.length - 1; i >= 0; i--) { const q = surf[i]; if (!q.r.drive && !q.r.rail) continue; for (const e of [0, 1]) { const p = q.pts[e ? q.pts.length - 1 : 0], n = bn.get(key(p)); if (!n || n.fix) continue; const h = n.h - dem.h(p[0], p[1]); if (h < .25) continue; const L = lenOf(q.pts), l = Math.max(12, h / .06), t = l > L - 4 ? 1 : l / L, u = q.b - q.a, a = e ? q.b - u * t : q.a, z = e ? q.b : q.a + u * t; neuf.push({ r: q.r, pts: cutLine(q.pts, e ? 1 - t : 0, e ? 1 : t), a, b: z, w: q.w }); if (t === 1) surf.splice(i, 1); else { const r = cutLine(q.pts, e ? 0 : t, e ? 1 - t : 1); surf[i] = { ...q, pts: r, a: e ? q.a : z, b: e ? a : q.b }; } break; } }
      if (!neuf.length) break; for (const b of neuf) if (b.pts) { bridges.push(b); pose(b); for (const n of [b.n0, b.n1]) if (n.l.length === 1) n.fix = true; }
    }
    for (const b of bridges) {
      const R = resample(b.pts, 6); let s = 0; const Q = b.prof = R.map((p, i) => { if (i) s += Math.hypot(p[0] - R[i - 1][0], p[1] - R[i - 1][1]); return [p[0], p[1], 0, s]; }); let clear = -1e9;
      for (const p of Q) { p[2] = b.n0.h + (b.n1.h - b.n0.h) * p[3] / Math.max(1, s); const g = dem.h(p[0], p[1]); clear = Math.max(clear, p[2] - g); p[2] = Math.max(p[2], g); }
      { const m = Q.map(p => p[2]); for (let i = 1; i < Q.length; i++) m[i] = Math.max(m[i], m[i - 1] - P * (Q[i][3] - Q[i - 1][3])); for (let i = Q.length - 2; i >= 0; i--) m[i] = Math.max(m[i], m[i + 1] - P * (Q[i + 1][3] - Q[i][3])); Q.forEach((p, i) => { p[2] = Math.max(p[2], Math.min(m[i], b.n0.h + .1 * p[3], b.n1.h + .1 * (s - p[3]))); }); } // pas de bosse au sommet du talus
      if (b.L > 40) { const m = Q.map(p => Math.min(eau(p[0], p[1]), Math.max(b.n0.h, p[2]) + .1 * p[3] + 1e-3, Math.max(b.n1.h, p[2]) + .1 * (s - p[3]) + 1e-3)); for (let i = 1; i < Q.length; i++) m[i] = Math.max(m[i], m[i - 1] - .07 * (Q[i][3] - Q[i - 1][3])); for (let i = Q.length - 2; i >= 0; i--) m[i] = Math.max(m[i], m[i + 1] - .07 * (Q[i + 1][3] - Q[i][3])); Q.forEach((p, i) => { const k = Math.min(b.n0.h + .1 * p[3], b.n1.h + .1 * (s - p[3])); p[2] = Math.max(p[2], Math.min(m[i], k)); clear = Math.max(clear, p[2] - dem.h(p[0], p[1])); }); }
      // assez haut pour passer dessous : le tablier se bombe, en pente douce depuis ses deux bouts
      if (b.r.sous?.length) { const m = Q.map(p => { let h = -1e9; for (const c of b.r.sous) if (Math.hypot(p[0] - c[0], p[1] - c[1]) < c[2] + 5) h = Math.max(h, c[6]); return h; }); for (let i = 1; i < Q.length; i++) m[i] = Math.max(m[i], m[i - 1] - P * (Q[i][3] - Q[i - 1][3])); for (let i = Q.length - 2; i >= 0; i--) m[i] = Math.max(m[i], m[i + 1] - P * (Q[i + 1][3] - Q[i][3])); Q.forEach((p, i) => { p[2] = Math.max(p[2], Math.min(m[i], b.n0.h + P * p[3], b.n1.h + P * (s - p[3]))); clear = Math.max(clear, p[2] - dem.h(p[0], p[1])); }); }
      b.flat = clear < 1.2 && b.L < 45;      // petit pont : traité comme une route normale
    }
  }
  for (let k = 0, ch = true; ch && k < 8; k++) { ch = false; for (const n of bn.values()) if (n.l.length > 1 && n.l.some(b => !b.flat)) for (const b of n.l) if (b.flat) { b.flat = false; ch = true; } } // un pont se traite d'un seul tenant
  for (const b of bridges) if (b.flat) surf.push({ r: b.r, pts: b.pts, a: b.a, b: b.b, w: b.w });
  return { surf, bridges: bridges.filter(b => !b.flat), node };
}

const hitBox = (p, w, B, m) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); } m += w; return x1 > B[0] - m && x0 < B[2] + m && z1 > B[1] - m && z0 < B[3] + m; };
const PAVED = /paving|sett|cobble|unhewn/, LOOSE = /unpaved|gravel|dirt|ground|earth|grass|sand|compacted|fine_gravel|mud/;

export function buildGround(net, base, dem, B, cc, junction, bList) {
  const G = new Ground(), M = new Ground(), box = [toC([[B[0], B[1]], [B[2], B[1]], [B[2], B[3]], [B[0], B[3]]])], inB = (x, z) => x >= B[0] && x < B[2] && z >= B[1] && z < B[3];
  const segs = net.surf.filter(s => hitBox(s.pts, s.w, B, 12)), dr = segs.filter(s => s.r.drive);
  const loose = s => LOOSE.test(s.r.surf) || s.r.cls === 'track' && !/paved|asphalt/.test(s.r.surf), pav = s => PAVED.test(s.r.surf);
  const lots = base.parking.filter(p => hitBox(p.ring, 0, B, 4)).map(p => ({ p, c: [toC(p.ring), ...p.holes.map(toC)] }));
  // chaussée
  const large = [toC([[B[0] - 8, B[1] - 8], [B[2] + 8, B[1] - 8], [B[2] + 8, B[3] + 8], [B[0] - 8, B[3] + 8]])], ici = p => p.length ? inter(p, large) : p; // tout est d'abord réduit au morceau : les longues routes coûtaient cher
  let asph = ici([...buffer(dr.filter(s => !loose(s) && !pav(s))), ...lots.flatMap(l => l.c)]); asph = off(off(asph, 2.6), -2.6);
  let pave = buffer(dr.filter(pav)); if (pave.length) pave = diff(off(off(ici(pave), 2), -2), asph);
  let dirt = buffer(dr.filter(loose)); if (dirt.length) dirt = diff(ici(dirt), [...asph, ...pave]);
  const hard = union([...asph, ...pave]);
  // trottoirs : jusqu'aux façades quand la rue est étroite
  let side = buffer(dr.filter(s => s.r.sl).map(s => ({ pts: s.pts, w: s.w + Math.min(s.r.sl, s.r.sr) * 2 })));
  for (const s of dr) if (s.r.sl && Math.abs(s.r.sl - s.r.sr) > 0.7) { const d = (s.r.sl - s.r.sr) / 2, P = s.pts, o = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] + (b[1] - a[1]) / l * d, p[1] - (b[0] - a[0]) / l * d]; }); side.push(...buffer([{ pts: o, w: s.w + s.r.sl + s.r.sr }])); }
  const water = base.water.filter(w => hitBox(w.poly[0], 0, B, 2)).flatMap(w => ici(w.poly.map(toC)));
  side = side.length ? diff(off(off(ici(side), 2), -2), [...hard, ...dirt, ...water]) : [];
  // places et rues piétonnes
  const ped = [...buffer(segs.filter(s => s.r.cls === 'pedestrian').map(s => ({ pts: s.pts, w: Math.max(s.w, 6) }))), ...base.areas.filter(a => a.k === 1 && (a.c === 'pedestrian' || a.c === 'plaza') && hitBox(a.poly[0], 0, B, 2)).flatMap(a => a.poly.map(toC))];
  const plaza = ped.length ? diff(ici(ped), [...hard, ...dirt, ...side, ...water]) : [];
  const near = s => s.r.sub === 'sidewalk' || s.r.sub === 'crosswalk';
  let way = buffer(segs.filter(s => s.r.walk && s.r.cls !== 'pedestrian' && s.r.cls !== 'steps' && !near(s))); way = way.length ? diff(ici(way), [...hard, ...dirt, ...side, ...plaza, ...water]) : [];
  const GR = /^(grass|garden|park|flowerbed|village_green|recreation_ground|cemetery|golf_course|meadow|dog_park|playground|pitch|grave_yard|forest|wood|scrub|heath|shrubbery)$/;
  let green = base.areas.filter(a => a.k > 0 && GR.test(a.c) && hitBox(a.poly[0], 0, B, 2)).flatMap(a => a.poly.map(toC));
  green = green.length ? diff(ici(green), [...hard, ...dirt, ...side, ...plaza, ...way, ...water]) : [];
  const lay = (p, dy, k, e) => { if (p.length) for (const poly of polysOf(bool(CL.ClipType.ctIntersection, p, box))) drape(G, poly, dem, dy, k, e); };
  lay(off(asph, .14), 0, K.ASPHALT); lay(off(pave, .12), .005, K.COBBLE); lay(dirt, 0.01, K.GRAVEL); lay(side, 0.13, K.SIDEWALK); lay(off(plaza, .12), 0.03, K.PAVER); lay(off(way, .1), 0.02, K.ASPHALT2); lay(green, 0.05, K.GRASS);
  // bordures : liseré granit + face verticale
  if (side.length) {
    const rim = inter(diff(off(hard, 0.17), hard), side); lay(rim, 0.137, K.KERB, 20);
    const eN = new EdgeGrid(6); for (const r of side) { const p = fromC(r); p.forEach((a, i) => { const b = p[(i + 1) % p.length]; eN.add(a[0], a[1], b[0], b[1], 1); }); }
    for (const r of inter(hard, box)) {
      const p = fromC(r);
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.03) continue; const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        const bord = (Math.abs(a[0] - b[0]) < 0.02 && (Math.abs(a[0] - B[0]) < 0.03 || Math.abs(a[0] - B[2]) < 0.03)) || (Math.abs(a[1] - b[1]) < 0.02 && (Math.abs(a[1] - B[1]) < 0.03 || Math.abs(a[1] - B[3]) < 0.03)); if (bord) continue;
        let near1 = false; eN.near(mx, mz, 0.1, e => { if (!near1 && segDist(mx, mz, e[0], e[1], e[2], e[3])[0] < 0.06) near1 = true; }); if (!near1) continue;
        // intérieur de la chaussée à gauche (aire positive) : la face regarde la chaussée
        const s = area(p) > 0 ? 1 : 1, nx = -(b[1] - a[1]) / L * s, nz = (b[0] - a[0]) / L * s, ya = dem.h(a[0], a[1]), yb = dem.h(b[0], b[1]), n = [nx, 0, nz];
        G.quad(G.vert(a[0], ya - .02, a[1], n, K.KERB), G.vert(b[0], yb - .02, b[1], n, K.KERB), G.vert(b[0], yb + .137, b[1], n, K.KERB), G.vert(a[0], ya + .137, a[1], n, K.KERB));
      }
    }
  }
  // champ extérieur des trottoirs : sans lui on verrait le vide dessous
  if (side.length) { const hN = new EdgeGrid(6); for (const r of hard) { const p = fromC(r); p.forEach((a, i) => { const b = p[(i + 1) % p.length]; hN.add(a[0], a[1], b[0], b[1], 1); }); }
    for (const r of inter(side, box)) { const p = fromC(r); for (let i = 0; i < p.length; i++) { const a0 = p[i], b0 = p[(i + 1) % p.length], L0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]); if (L0 < .05) continue; const mx = (a0[0] + b0[0]) / 2, mz = (a0[1] + b0[1]) / 2; if (Math.abs(mx - B[0]) < .03 || Math.abs(mx - B[2]) < .03 || Math.abs(mz - B[1]) < .03 || Math.abs(mz - B[3]) < .03) continue; let pres = false; hN.near(mx, mz, .1, e => { if (!pres && segDist(mx, mz, e[0], e[1], e[2], e[3])[0] < .06) pres = true; }); if (pres) continue;
      const S = resample([a0, b0], 13), n = [(b0[1] - a0[1]) / L0, 0, -(b0[0] - a0[0]) / L0]; for (let q = 1; q < S.length; q++) { const a = S[q - 1], b = S[q], ya = dem.h(a[0], a[1]) + .13, yb = dem.h(b[0], b[1]) + .13; G.quad(G.vert(a[0], ya, a[1], n, K.KERB), G.vert(b[0], yb, b[1], n, K.KERB), G.vert(b[0], yb - .35, b[1], n, K.KERB), G.vert(a[0], ya - .35, a[1], n, K.KERB)); } } } }
  // le reste du sol, cousu aux routes : même relief au même endroit, et il se glisse un peu sous elles
  const land = new Ground(); land.nu = true;
  { const pris = [...off(union([...hard, ...dirt, ...side, ...plaza, ...way]), -.5), ...(green.length ? off(green, -1.5) : []), ...water], carre = (a, b, c, d) => [toC([[a, b], [c, b], [c, d], [a, d]])];
    const coupe = (P, a, b, c, d, n) => { if (!P.length) return; if (!n) { for (const poly of polysOf(bool(CL.ClipType.ctUnion, P))) drape(land, poly, dem, -.05, 0, 13); return; } if (n % 2) { const m = (a + c) / 2; coupe(inter(P, carre(a, b, m, d)), a, b, m, d, n - 1); coupe(inter(P, carre(m, b, c, d)), m, b, c, d, n - 1); } else { const m = (b + d) / 2; coupe(inter(P, carre(a, b, c, m)), a, b, c, m, n - 1); coupe(inter(P, carre(a, m, c, d)), a, m, c, d, n - 1); } };
    coupe(diff(box, pris), B[0], B[1], B[2], B[3], 6);
    const mouille = (x, z) => base.water.some(({ poly: p }) => inside(p[0], x, z) && !p.slice(1).some(h => inside(h, x, z)));
    for (const [a, b] of [[[B[0], B[1]], [B[2], B[1]]], [[B[2], B[1]], [B[2], B[3]]], [[B[2], B[3]], [B[0], B[3]]], [[B[0], B[3]], [B[0], B[1]]]]) { const S = resample([a, b], 12); for (let q = 1; q < S.length; q++) { const u = S[q - 1], v = S[q]; if (mouille((u[0] + v[0]) / 2, (u[1] + v[1]) / 2)) continue; const yu = dem.h(u[0], u[1]) - .06, yv = dem.h(v[0], v[1]) - .06, A = land.vert(u[0], yu, u[1], null, 0), C = land.vert(v[0], yv, v[1], null, 0), D = land.vert(v[0], yv - 4, v[1], null, 0), E = land.vert(u[0], yu - 4, u[1], null, 0); land.quad(A, C, D, E); land.quad(A, E, D, C); } } } // jupe au bord du morceau
  // eau : plan d'eau + quais
  const wat = new Ground();
  for (const w of base.water) {
    if (!hitBox(w.poly[0], 0, B, 1)) continue; const pool = w.pool;
    for (const poly of polysOf(bool(CL.ClipType.ctIntersection, w.poly.map(toC), box))) {
      const lvl = pool ? { h: (x, z) => dem.h(x, z) - 0.12, normal: () => [0, 1, 0] } : { h: (x, z) => w.sea ? 0 : Math.min(dem.water(x, z), dem.h(x, z) - 0.4), normal: () => [0, 1, 0] };
      drape(wat, poly, lvl, 0, 0, 30);
      if (pool) continue;
      for (const rr of poly) { const rg = resample([...rr, rr[0]], 9); for (let i = 0; i + 1 < rg.length; i++) {
        const a = rg[i], b = rg[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .05) continue; const on = (v, w2) => Math.abs(v - w2) < 0.05;
        if (on(a[0], b[0]) && (on(a[0], B[0]) || on(a[0], B[2])) || on(a[1], b[1]) && (on(a[1], B[1]) || on(a[1], B[3]))) continue;
        const n = [-(b[1] - a[1]) / L, 0, (b[0] - a[0]) / L], ya = dem.h(a[0], a[1]), yb = dem.h(b[0], b[1]), da = lvl.h(a[0], a[1]) - 1.5, db = lvl.h(b[0], b[1]) - 1.5;
        G.quad(G.vert(a[0], da, a[1], n, K.QUAY), G.vert(b[0], db, b[1], n, K.QUAY), G.vert(b[0], yb + .1, b[1], n, K.QUAY), G.vert(a[0], ya + .1, a[1], n, K.QUAY));
        const u = [0, 1, 0], k = 0.45, A = [a[0] - n[0] * k, a[1] - n[2] * k], C = [b[0] - n[0] * k, b[1] - n[2] * k]; // couronnement
        G.quad(G.vert(a[0], ya + .1, a[1], u, K.KERB), G.vert(b[0], yb + .1, b[1], u, K.KERB), G.vert(C[0], yb + .1, C[1], u, K.KERB), G.vert(A[0], ya + .1, A[1], u, K.KERB));
      } }
    }
  }
  // marquages
  const rg = new EdgeGrid(24); dr.forEach(s => { for (let i = 1; i < s.pts.length; i++) rg.add(s.pts[i - 1][0], s.pts[i - 1][1], s.pts[i][0], s.pts[i][1], s); });
  const autre = (x, z, s, m = .5) => { let b = false; rg.near(x, z, 9, e => { if (!b && e[4] !== s && segDist(x, z, e[0], e[1], e[2], e[3])[0] < e[4].w / 2 - m) b = true; }); return b; };
  const yel = cc === 'US' || cc === 'CA' ? K.YELLOW : K.PAINT, jn = new EdgeGrid(24); for (const j of junction) jn.add(j[0], j[1], j[0], j[1], j[2]);
  const crossG = new EdgeGrid(24); for (const c of base.crossings) crossG.add(c[0], c[1], c[0], c[1], 0);
  const blocked = (x, z, pad = 1.5) => { let b = false; jn.near(x, z, 14, e => { if (!b && Math.hypot(e[0] - x, e[1] - z) < e[4] / 2 + pad) b = true; }); if (!b) crossG.near(x, z, 5, e => { if (Math.hypot(e[0] - x, e[1] - z) < 3.4) b = true; }); return b; };
  const mark = (x, z, tx, tz, l, w, k) => { const nx = -tz * w / 2, nz = tx * w / 2, ax = x - tx * l / 2, az = z - tz * l / 2, bx = x + tx * l / 2, bz = z + tz * l / 2, V = (a, b) => M.vert(a, dem.h(a, b) + 0.012, b, dem.normal(a, b), k); M.quad(V(ax - nx, az - nz), V(ax + nx, az + nz), V(bx + nx, bz + nz), V(bx - nx, bz - nz)); };
  const walk = (pts, step, fn, o = step / 2) => { let s = 0, nx = o; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], q = pts[i], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1e-6) continue; const tx = (q[0] - p[0]) / l, tz = (q[1] - p[1]) / l; while (nx <= s + l) { const t = nx - s; fn(p[0] + tx * t, p[1] + tz * t, tx, tz); nx += step; } s += l; } };
  for (const s of dr) {
    const r = s.r, w = s.w; if (loose(s) || pav(s) || r.sub === 'driveway' || r.sub === 'parking_aisle' || r.cls === 'service' || r.cls === 'living_street') continue;
    const lanes = Math.max(r.oneway ? 1 : 2, Math.round(w / 3.4)), lw = w / lanes, city = r.urban > 0.3;
    const line = (o, k, len, gap) => walk(s.pts, len + gap, (x, z, tx, tz) => { const X = x - tz * o, Z = z + tx * o; if (inB(X, Z) && !blocked(x, z, 2) && !(Math.abs(o) > w / 2 - .4 && autre(X, Z, s))) mark(X, Z, tx, tz, len, 0.13, k); });
    if (!r.oneway && w >= 5.4 && (r.rank >= 5 || !city)) line(0, yel, r.rank >= 5 ? 3 : 1.6, r.rank >= 5 ? (city ? 3 : 6) : 4.5);
    for (let k = 1; k < lanes; k++) if (r.oneway || k !== lanes / 2) if (r.rank >= 5) line(-w / 2 + k * lw, K.PAINT, 3, 5);
    if (!r.sl && r.rank >= 5) for (const e of [-1, 1]) line(e * (w / 2 - 0.3), K.PAINT, r.rank >= 8 ? 4 : 3, r.rank >= 8 ? 0.01 : 0.02);
  }
  const nearest = (x, z, m) => { let b = null, bd = m; rg.near(x, z, m, e => { const [d, t] = segDist(x, z, e[0], e[1], e[2], e[3]); if (d < bd) { bd = d; const l = Math.hypot(e[2] - e[0], e[3] - e[1]) || 1; b = { s: e[4], d, x: e[0] + (e[2] - e[0]) * t, z: e[1] + (e[3] - e[1]) * t, tx: (e[2] - e[0]) / l, tz: (e[3] - e[1]) / l }; } }); return b; };
  for (const c of base.crossings) {
    if (!inB(c[0], c[1])) continue; const q = nearest(c[0], c[1], 3); if (!q || q.s.w < 3) continue; const w = q.s.w - 0.5, n = Math.max(3, Math.round(w / 1.05));
    for (let i = 0; i < n; i++) { const o = -w / 2 + w * (i + 0.5) / n; mark(q.x - q.tz * o, q.z + q.tx * o, q.tx, q.tz, 2.8, 0.52, K.PAINT); }
  }
  // glissières de sécurité au bord des voies rapides
  const glis = [];
  for (const s of dr) if (s.r.rank >= 8 && s.r.sub !== 'link' || s.r.sub === 'link' && s.r.rank >= 8 && lenOf(s.pts) > 60) for (const e of [-1, 1]) {
    const o = e * (s.w / 2 + .75), R = resample(s.pts, 8), Q = R.map((p, i) => { const a = R[Math.max(0, i - 1)], b = R[Math.min(R.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - (b[1] - a[1]) / l * o, p[1] + (b[0] - a[0]) / l * o]; });
    for (let i = 1; i < Q.length; i++) { const a = Q[i - 1], b = Q[i], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1 || !inB(mx, mz) || [a, b, [mx, mz]].some(p => autre(p[0], p[1], s, -.5)) || blocked(mx, mz, 6)) continue;
      const n = [-(b[1] - a[1]) / l, 0, (b[0] - a[0]) / l], m = [-n[0], 0, -n[2]], ya = dem.h(a[0], a[1]), yb = dem.h(b[0], b[1]), bande = (y0, y1) => { G.quad(G.vert(a[0], ya + y0, a[1], n, K.STEEL), G.vert(b[0], yb + y0, b[1], n, K.STEEL), G.vert(b[0], yb + y1, b[1], n, K.STEEL), G.vert(a[0], ya + y1, a[1], n, K.STEEL)); G.quad(G.vert(a[0], ya + y1, a[1], m, K.STEEL), G.vert(b[0], yb + y1, b[1], m, K.STEEL), G.vert(b[0], yb + y0, b[1], m, K.STEEL), G.vert(a[0], ya + y0, a[1], m, K.STEEL)); };
      bande(.42, .74); glis.push(a[0], a[1], b[0], b[1]);
      for (const t of [0, .5]) { const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, y = ya + (yb - ya) * t, u = [n[2] * .06, -n[0] * .06]; for (const g of [1, -1]) G.quad(G.vert(x - u[0] * g, y, z - u[1] * g, n, K.STEEL), G.vert(x + u[0] * g, y, z + u[1] * g, n, K.STEEL), G.vert(x + u[0] * g, y + .6, z + u[1] * g, n, K.STEEL), G.vert(x - u[0] * g, y + .6, z - u[1] * g, n, K.STEEL)); } }
  }
  // rails
  for (const s of segs) if (s.r.rail && !/subway|abandoned|disused|monorail/.test(s.r.cls)) {
    const tram = /tram|light_rail/.test(s.r.cls); if (!tram) for (const poly of polysOf(bool(CL.ClipType.ctIntersection, buffer([{ pts: s.pts, w: 3.6 }]), box))) drape(G, poly, dem, 0.06, K.GRAVEL);
    walk(resample(s.pts, 5), 4, (x, z, tx, tz) => { if (inB(x, z)) for (const e of [-0.72, 0.72]) { const X = x - tz * e, Z = z + tx * e, hs = tram ? 0.016 : 0.18; const nx = -tz * .045, nz = tx * .045, V = (l, w, h) => { const a = X + tx * l + nx * w, b = Z + tz * l + nz * w; return G.vert(a, dem.h(a, b) + h, b, [0, 1, 0], K.STEEL); }; G.quad(V(-2, -1, hs), V(-2, 1, hs), V(2, 1, hs), V(2, -1, hs)); if (!tram) { G.quad(V(-2, 1, hs), V(-2, 1, 0), V(2, 1, 0), V(2, 1, hs)); G.quad(V(-2, -1, 0), V(-2, -1, hs), V(2, -1, hs), V(2, -1, 0)); } } });
  }
  // ponts
  const decks = [], para = [];
  // deux tabliers côte à côte (voies séparées, trottoir, piste cyclable) : pas de muret entre eux
  const voisin = (b, p, q, n, sg, hw) => { const x = (p[0] + q[0]) / 2 + n[0] * sg * (hw + .9), z = (p[1] + q[1]) / 2 + n[1] * sg * (hw + .9), y = (p[2] + q[2]) / 2; for (const o of net.bridges) { if (o === b) continue; const P = o.prof, W = o.w / 2 + 1.4; for (let i = 1; i < P.length; i++) { const u = P[i - 1], v = P[i]; if (Math.min(u[0], v[0]) - x > W || x - Math.max(u[0], v[0]) > W || Math.min(u[1], v[1]) - z > W || z - Math.max(u[1], v[1]) > W) continue; const [d, t] = segDist(x, z, u[0], u[1], v[0], v[1]); if (d < W && Math.abs(u[2] + (v[2] - u[2]) * t - y) < 1.6) return true; } } return false; };
  for (const b of net.bridges) {
    if (!hitBox(b.pts, b.w, B, 4)) continue; const P = b.prof, r = b.r, walkway = r.drive && r.rank < 9 && r.cls !== 'track', hw = b.w / 2 + (walkway ? 1.6 : r.drive ? 0.8 : 0.3), N = P.map((p, i) => { const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [-(c[1] - a[1]) / l, (c[0] - a[0]) / l]; });
    decks.push({ p: P.map(p => [p[0], p[1], p[2]]), hw });
    const dalle = walkway && r.rank < 8 ? K.SIDEWALK : K.CONCRETE, files = Math.max(1, Math.round(b.w / 3.4)), U = [0, 1, 0], top = r.drive ? K.ASPHALT : r.rail ? K.GRAVEL : K.CONCRETE;
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], c = P[i + 1]; if (!inB((a[0] + c[0]) / 2, (a[1] + c[1]) / 2)) continue; const na = N[i], nc = N[i + 1];
      const V = (e, o, dy, n, k) => { const p = e ? c : a, m = e ? nc : na; return G.vert(p[0] + m[0] * o, p[2] + dy, p[1] + m[1] * o, n, k); };
      const flat = (o0, o1, dy, k) => G.quad(V(0, o0, dy, U, k), V(0, o1, dy, U, k), V(1, o1, dy, U, k), V(1, o0, dy, U, k));
      const wall = (o, y0, y1, sg, k) => { const n = [na[0] * sg, 0, na[1] * sg]; sg > 0 ? G.quad(V(0, o, y1, n, k), V(0, o, y0, n, k), V(1, o, y0, n, k), V(1, o, y1, n, k)) : G.quad(V(0, o, y0, n, k), V(0, o, y1, n, k), V(1, o, y1, n, k), V(1, o, y0, n, k)); };
      flat(-b.w / 2, b.w / 2, 0.02, top);
      for (const sg of [-1, 1]) { const o0 = sg * b.w / 2, o1 = sg * hw; if (voisin(b, a, c, na, sg, hw)) { flat(Math.min(o0, o1 + sg * 1.3), Math.max(o0, o1 + sg * 1.3), r.drive && walkway ? 0.17 : 0.03, dalle); if (walkway) wall(o0, 0, 0.17, -sg, K.KERB); continue; } flat(Math.min(o0, o1), Math.max(o0, o1), 0.17, dalle); wall(o0, 0, 0.17, -sg, K.KERB); const ht = r.rank >= 8 || !r.drive ? .34 : .95; if (r.drive) { const o = o1 - sg * .18; para.push(a[0] + na[0] * o, a[1] + na[1] * o, c[0] + nc[0] * o, c[1] + nc[1] * o, (a[2] + c[2]) / 2); } wall(o1, -1.1, ht, sg, K.CONCRETE); wall(o1 - sg * 0.18, 0.17, ht, -sg, K.CONCRETE); flat(Math.min(o1, o1 - sg * .18), Math.max(o1, o1 - sg * .18), ht, K.CONCRETE);
        if (ht < .5) { const o = o1 - sg * .09; for (const y of [.58, .94]) { wall(o, y, y + .1, sg, K.STEEL); wall(o, y, y + .1, -sg, K.STEEL); } for (const t of [0, .333, .667]) { const x = a[0] + (c[0] - a[0]) * t, z = a[1] + (c[1] - a[1]) * t, y = a[2] + (c[2] - a[2]) * t, m = [na[0] * (1 - t) + nc[0] * t, na[1] * (1 - t) + nc[1] * t], X = x + m[0] * o, Z = z + m[1] * o, w = .05; for (const g of [1, -1]) { const u = m[1] * w * g, v = -m[0] * w * g, N0 = [m[0] * g, 0, m[1] * g]; G.quad(G.vert(X - u, y + .3, Z - v, N0, K.STEEL), G.vert(X + u, y + .3, Z + v, N0, K.STEEL), G.vert(X + u, y + 1.02, Z + v, N0, K.STEEL), G.vert(X - u, y + 1.02, Z - v, N0, K.STEEL)); } } } }
      const dn = [0, -1, 0]; G.quad(V(0, hw, -1.1, dn, K.CONCRETE), V(0, -hw, -1.1, dn, K.CONCRETE), V(1, -hw, -1.1, dn, K.CONCRETE), V(1, hw, -1.1, dn, K.CONCRETE));
      const g = dem.h(a[0], a[1]); const pas = a[2] - g > 25 ? 40 : a[2] - g > 12 ? 12 : a[2] - g > 8 ? 5 : 2; if (i && i % pas === 0 && a[2] - g > 3) for (const o of b.w > 9 ? [-hw * .55, hw * .55] : [0]) { // piles
        const px = a[0] + na[0] * o, pz = a[1] + na[1] * o, R = pas === 2 ? .5 : .8; if (g > -5 && autre(px, pz, null, -1)) continue; for (let k = 0; k < 8; k++) { const t0 = k / 8 * 6.2832, t1 = (k + 1) / 8 * 6.2832, n = [Math.cos((t0 + t1) / 2), 0, Math.sin((t0 + t1) / 2)], vx = (t, y) => G.vert(px + Math.cos(t) * R, y, pz + Math.sin(t) * R, n, K.CONCRETE); G.quad(vx(t1, g - 4), vx(t0, g - 4), vx(t0, a[2] - 1), vx(t1, a[2] - 1)); }
      }
      if (r.drive && b.w > 5.4) { // marquage du tablier : axe, files, rives
        const y = .035, trait = (o, t1, k) => { const mv = (t, d) => M.vert(a[0] + (c[0] - a[0]) * t + na[0] * (o + d), a[2] + (c[2] - a[2]) * t + y, a[1] + (c[1] - a[1]) * t + na[1] * (o + d), U, k); M.quad(mv(0, -.07), mv(0, .07), mv(t1, .07), mv(t1, -.07)); };
        if (!r.oneway) trait(0, .5, yel); if (r.rank >= 5) { for (let q = 1; q < files; q++) if (r.oneway || q !== files / 2) trait(-b.w / 2 + q * b.w / files, .5, K.PAINT); for (const e of [-1, 1]) trait(e * (b.w / 2 - .3), 1, K.PAINT); }
      }
    }
  }
  return { G, M, wat, land, glis, para, decks, nearest, blocked, asph, side, hard, green, ped: [...plaza, ...way], water, lots, dr, segs, inB, walk };
}
export { union, inter, diff, fromC, toC, polysOf, off };
