// Relevé laser de l'IGN (LiDAR HD, France) : hauteur de tout ce qui dépasse du sol, au pas d'environ 1 m près de la voiture (0,7 m sur ordinateur), 2,7 m au loin.
// Sert à donner aux bâtiments leur vraie hauteur et leur vraie forme de toit, aux monuments leur silhouette, et aux arbres leur place.
import { earcut } from '../vendor/data.js';
import { hash, clamp } from './geo.js';
import { inside, segDist } from './buildings.js';

const M = 20037508.342789244, FR = [[41.3, 51.1, -5.2, 8.3], [41.3, 43.1, 8.4, 9.6]];
export class Lidar {
  constructor(frame, fin) { this.fin = fin; this.f = frame; this.on = FR.some(b => frame.lat > b[0] && frame.lat < b[1] && frame.lon > b[2] && frame.lon < b[3]); this.m = new Map(); this.bad = 0; }
  // carré [x0, z0, taille] en mètres, lu en n×n points
  async read(x0, z0, s, n) {
    if (!this.on) return null; const f = this.f, X = -M + (f.u0 + x0 / f.s) * 2 * M, Y = M - (f.v0 + z0 / f.s) * 2 * M, S = s / f.s * 2 * M;
    try {
      const r = await fetch(`https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.WGS84G&STYLES=&FORMAT=image/x-bil;bits=32&CRS=EPSG:3857&BBOX=${X},${Y - S},${X + S},${Y}&WIDTH=${n}&HEIGHT=${n}`, { signal: AbortSignal.timeout(9000) }); if (!r.ok) throw 0; const b = await r.arrayBuffer(); if (b.byteLength !== n * n * 4) throw 0;
      const a = new Float32Array(b), h = new Int16Array(n * n); let k = 0; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v > 1.5 && v < 400) { h[i] = v * 50; k++; } } this.bad = 0; return k > n * n * .002 ? { h, n, x0, z0, st: s / n } : null; // rien au-dessus du sol : secteur vide ou non relevé
    } catch { if (++this.bad > 4) this.on = false; return null; }
  }
  // z16 détaillé (avec marge pour les bâtiments à cheval) ou z15 au loin, partagé par quatre morceaux
  get(x, y, lod) {
    if (!this.on) return null; const z = lod ? 15 : 16, tx = lod ? x >> 1 : x, ty = lod ? y >> 1 : y, k = z + '/' + tx + '/' + ty; let p = this.m.get(k); if (p) return p;
    const s = this.f.tileSize(z), [ox, oz] = this.f.tileOrigin(z, tx, ty), m = s * (lod ? .04 : .06), n = lod ? 336 : this.fin ? 640 : 416; this.m.set(k, p = this.read(ox - m, oz - m, s + 2 * m, n)); if (this.m.size > 14) this.m.delete(this.m.keys().next().value); return p;
  }
}
const val = (R, x, z) => { const i = Math.floor((x - R.x0) / R.st), j = Math.floor((z - R.z0) / R.st); return i < 0 || j < 0 || i >= R.n || j >= R.n ? -1 : R.h[j * R.n + i] / 50; };
const med3 = (R, x, z) => { const a = []; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const v = val(R, x + i * R.st, z + j * R.st); if (v >= 0) a.push(v); } a.sort((p, q) => p - q); return a.length ? a[a.length >> 1] : -1; };

// Points intérieurs du bâtiment : [x, z, hauteur au-dessus du pied, distance au mur]
function samples(b, R, dem, y0, max, raw) {
  const sol = dem.brut || dem, st = Math.max(R.st, Math.sqrt(b.A / max)), E = [b.ring, ...b.holes], o = []; for (let z = b.bb[1] + st / 2; z < b.bb[3]; z += st) for (let x = b.bb[0] + st / 2; x < b.bb[2]; x += st) {
    if (!inside(b.ring, x, z) || b.holes.some(h => inside(h, x, z))) continue; let d = 1e9; for (const r of E) for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; d = Math.min(d, segDist(x, z, p[0], p[1], q[0], q[1])[0]); } if (d < R.st * .55) continue; const v = raw ? val(R, x, z) : med3(R, x, z); if (v >= 0) o.push([x, z, v + sol.h(x, z) - y0, d]); }
  return o;
}
// Moindres carrés h = e + r·f, en écartant deux fois les points aberrants (cheminées, branches)
function fit(P, f) {
  const F = P.map(f); let ok = P.map(() => 1), e = 0, r = 0; for (let it = 0; it < 3; it++) { let n = 0, a = 0, b = 0, c = 0, d = 0; for (let i = 0; i < P.length; i++) if (ok[i]) { const h = P[i][2]; n++; a += F[i]; b += F[i] * F[i]; c += h; d += F[i] * h; } const D = n * b - a * a; if (D > 1e-6 * n * n) { r = (n * d - a * c) / D; if (r < 0) r = 0; } else r = 0; e = (c - r * a) / Math.max(1, n); if (it < 2) ok = P.map((p, i) => Math.abs(p[2] - e - r * F[i]) < (it ? 1.8 : 3.2) ? 1 : 0); if (ok.reduce((s, v) => s + v, 0) < P.length * .4) break; }
  let s = 0; for (let i = 0; i < P.length; i++) s += Math.min(3, Math.abs(P[i][2] - e - r * F[i])); return { e, r, err: s / P.length };
}

// Donne au bâtiment sa hauteur et le toit qui colle le mieux au relevé ; à défaut, une forme libre
export function refine(b, R, dem, lod, list) {
  if (b.part && !b.height && !b.minH && b.A > 10) { let y = 1e9; for (const q of b.ring) y = Math.min(y, dem.h(q[0], q[1])); const h = samples(b, R, dem, y, 60, 1).map(p => p[2]).sort((p, q) => p - q), t = h[Math.floor(h.length * .8)]; if (h.length > 3 && t > 2.5) { b.rh = Math.min(b.rh, t * .4); b.H = t; b.eave = t - b.rh; b.fl = floors(b, b.fh || 3); } return; }
  if (b.part || b.plain || b.A < 14) return; let y0 = 1e9; for (const q of b.ring) y0 = Math.min(y0, dem.h(q[0], q[1])); let P = samples(b, R, dem, y0, lod ? 140 : 320); const pts = b.corps ? list.filter(q => q.par === b && q !== b).concat(b.hors || []) : null; if (pts) { b.sauf = pts; P = P.filter(p => !pts.some(q => inside(q.ring, p[0], p[1]))); } if (P.length < 5) return;
  const H = P.map(p => p[2]).sort((a, b) => a - b), pc = t => H[Math.floor(t * (H.length - 1))]; if (pc(.5) < 2.1) return; const spread = pc(.92) - pc(.12), haut = pc(.985), fh = b.fh || 3;
  const { ux, uz, a0, a1, c0, c1 } = b.ax, vc = (c0 + c1) / 2, uc = (a0 + a1) / 2, hw = Math.max(.5, (c1 - c0) / 2), hl = Math.max(.5, (a1 - a0) / 2), U = p => p[0] * ux + p[1] * uz - uc, V = p => -p[0] * uz + p[1] * ux - vc, C = [];
  const add = (t, f, pen, x = {}) => { const q = fit(P, f); if (q.r < .5 && t !== 'flat') return; if (q.r > 14) return; C.push({ t, ...q, s: q.err + pen, ...x }); };
  add('flat', () => 0, 0); const rect = b.rect > .7 && !b.holes.length; if (rect) { add('gabled', p => 1 - Math.min(1, Math.abs(V(p)) / hw), .02); add('gabled', p => 1 - Math.min(1, Math.abs(U(p)) / hl), .05, { turn: 1 }); add('hipped', p => clamp(Math.min(hw - Math.abs(V(p)), hl - Math.abs(U(p))) / Math.min(hw, hl), 0, 1), .04); }
  if (b.A > 40) for (const D of [1.3, 2.4, 4, 6]) if (D < Math.min(hw, hl) * 1.05) add(D < 1.5 ? 'mansard' : 'inset', p => Math.min(1, p[3] / D), .07, { D });
  if (b.A < 700 && rect) { let sx = 0; for (const s of [1, -1]) add('skillion', p => (s * V(p) / hw + 1) / 2, .07, { dir: [-uz * s, ux * s] }); }
  C.sort((a, b) => a.s - b.s); const B = C[0], big = b.church || b.mon; if (!B) return; const lim = b.A < 150 ? 1.5 : b.A < 700 ? 1.15 : .95;
  if (b.A > 70 && (B.err > lim || big && spread > 3 || haut - B.e - B.r > 7 && b.A > 200)) { b.libre = relief(b, R, dem, y0, lod, big); if (b.libre) { b.eave = Math.max(2.2, b.libre.eave); b.rh = 0; b.H = b.libre.hi; b.roof = 'libre'; b.fl = floors(b, fh); return; } }
  b.roof = B.t; b.eave = Math.max(2.2, B.e); b.rh = B.t === 'flat' ? 0 : B.r; if (B.t === 'flat') b.eave = Math.max(2.2, pc(.5)); b.H = b.eave + b.rh; b.lid = B; b.fl = floors(b, fh);
  if (B.turn) b.ax = { ...b.ax, ux: -uz, uz: ux, a0: c0, a1: c1, c0: -a1, c1: -a0 }; if (B.dir) b.dirL = B.dir;
}
function floors(b, fh) { const n = b.floors; if (b.church) return 1; if (n && b.eave / n > 2.4 && b.eave / n < 4.8) return n; return Math.max(1, Math.round((b.eave + .3) / fh)); }

// Toit libre : surface à facettes posée sur l'emprise, affinée là où le relevé s'écarte le plus
function relief(b, R, dem, y0, lod, big) {
  const P = [], per = b.per || 60, st = Math.max(lod ? 7 : 3.2, per / 90), C = [], edge = [], hors = (x, z) => b.sauf?.some(q => inside(q.ring, x, z)), hz = (x, z, nx, nz) => { const v = []; for (const d of [.9, 1.5, 2.3]) for (const s of [-.5, .5]) { const X = x - nx * d * R.st - nz * s, Z = z - nz * d * R.st + nx * s, h = hors(X, Z) ? 0 : val(R, X, Z); if (h > 0) v.push(h + dem.h(X, Z) - y0); } v.sort((a, b) => a - b); return v.length ? v[v.length >> 1] : b.sauf ? -1 : 3; };
  const rings = [b.ring, ...b.holes], flat = [], holes = []; rings.forEach((r, ri) => { if (ri) holes.push(flat.length / 2); const L = [], n = r.length; for (let i = 0; i < n; i++) { const a = r[i], q = r[(i + 1) % n], dx = q[0] - a[0], dz = q[1] - a[1], l = Math.hypot(dx, dz) || 1e-6, m = Math.max(1, Math.round(l / st)), s = ri ? -1 : 1; for (let k = 0; k < m; k++) { const t = k / m, x = a[0] + dx * t, z = a[1] + dz * t; L.push({ x, z, i, t, h: hz(k ? x : x + dx / l * .8, k ? z : z + dz / l * .8, dz / l * s, -dx / l * s) }); } }
    { const N = L.length; L.forEach((p, i) => { if (p.h >= 0) return; for (let k = 1; k < N; k++) { const a = L[(i + N - k) % N].h, c = L[(i + k) % N].h; if (a >= 0 || c >= 0) { p.r = Math.max(a, c); return; } } p.r = 3; }); for (const p of L) p.h = Math.max(2, p.r ?? p.h); } // sous une tour : on prolonge l'égout voisin
    for (let it = 0; it < 3; it++) { const H = L.map(p => p.h); for (let i = 0; i < L.length; i++) { const p = H[(i + L.length - 1) % L.length], q = H[(i + 1) % L.length], c = H[i]; if (Math.abs(p - q) < 1.2 && Math.abs(c - (p + q) / 2) > .3) L[i].h = (p + q) / 2; else { let s = c, k = 1; for (const o of [p, q]) if (Math.abs(o - c) < 1) { s += o; k++; } L[i].h = s / k; } } } // un égout est droit : on efface les petites dents
    const g = Array.from({ length: n }, () => []); for (const p of L) { g[p.i].push([p.t, p.h]); flat.push(p.x, p.z); P.push([p.x, p.z, p.h]); } g.forEach((e, i) => { const nx = g[(i + 1) % n][0]; e.push([1, nx ? nx[1] : e[e.length - 1][1]]); }); edge.push(g); });
  const nb = P.length, T = []; { const t = earcut(flat, holes); for (let i = 0; i < t.length; i += 3) { const [p, q, s] = [t[i], t[i + 1], t[i + 2]], cr = (P[q][0] - P[p][0]) * (P[s][1] - P[p][1]) - (P[s][0] - P[p][0]) * (P[q][1] - P[p][1]); if (Math.abs(cr) < 1e-6) continue; T.push(cr > 0 ? [p, q, s] : [p, s, q]); } } if (!T.length) return null;
  const K = b.sauf, S = samples(b, R, dem, y0, lod ? 260 : 1300, big).filter(p => !K?.some(q => inside(q.ring, p[0], p[1]))), cap = nb + Math.min(lod ? 26 : big ? 230 : 70, 8 + b.A / (lod ? 90 : big ? 9 : 22)), tol = lod ? 1.6 : big ? .8 : .7; if (S.length < 8) return null;
  const E = new Map(), key = (a, b) => a * 65536 + b, own = i => { const [a, b, c] = T[i]; E.set(key(a, b), i); E.set(key(b, c), i); E.set(key(c, a), i); }, bag = T.map(() => []), worst = [], side = (a, b, x, z) => (P[b][0] - P[a][0]) * (z - P[a][1]) - (x - P[a][0]) * (P[b][1] - P[a][1]); T.forEach((_, i) => own(i));
  const plane = i => { const [a, b, c] = T[i].map(k => P[k]), D = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]) || 1e-9; return (x, z) => { const l = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / D, m = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / D; return l * a[2] + m * b[2] + (1 - l - m) * c[2]; }; };
  const rate = i => { const f = plane(i); let w = 0, k = -1; bag[i].forEach((s, j) => { const e = Math.abs(s[2] - f(s[0], s[1])); if (e > w) { w = e; k = j; } }); worst[i] = [w, k]; }, put = (pts, ids) => { for (const s of pts) { let bi = ids[0], bv = -1e9; for (const i of ids) { const [a, b, c] = T[i], v = Math.min(side(a, b, s[0], s[1]), side(b, c, s[0], s[1]), side(c, a, s[0], s[1])); if (v > bv) { bv = v; bi = i; } } bag[bi].push(s); } };
  put(S, T.map((_, i) => i)); T.forEach((_, i) => rate(i));
  const circ = (a, b, c, d) => { const ax = P[a][0] - P[d][0], ay = P[a][1] - P[d][1], bx = P[b][0] - P[d][0], by = P[b][1] - P[d][1], cx = P[c][0] - P[d][0], cy = P[c][1] - P[d][1]; return (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay) > 1e-7; };
  while (P.length < cap) {
    let i = -1, w = tol; for (let k = 0; k < T.length; k++) if (worst[k][0] > w) { w = worst[k][0]; i = k; } if (i < 0) break; const s = bag[i][worst[i][1]], [a, c, d] = T[i]; if (Math.min(side(a, c, s[0], s[1]), side(c, d, s[0], s[1]), side(d, a, s[0], s[1])) < 1e-4) { bag[i].splice(worst[i][1], 1); rate(i); continue; }
    const p = P.length; P.push([s[0], s[1], s[2]]); const old = bag[i].filter(q => q !== s), j = T.length; T[i] = [a, c, p]; T.push([c, d, p], [d, a, p]); bag[i] = []; bag.push([], []); worst.push(0, 0); [i, j, j + 1].forEach(own); put(old, [i, j, j + 1]); const dirty = new Set([i, j, j + 1]), Q = [[a, c], [c, d], [d, a]];
    for (let g = 0; Q.length && g < 60; g++) { const [u, v] = Q.pop(), t1 = E.get(key(u, v)), t2 = E.get(key(v, u)); if (t1 === undefined || t2 === undefined) continue; const o = T[t2].find(k => k !== u && k !== v); if (!circ(u, v, p, o)) continue; if (side(p, u, P[o][0], P[o][1]) <= 1e-6 || side(o, v, P[p][0], P[p][1]) <= 1e-6) continue; E.delete(key(u, v)); E.delete(key(v, u)); T[t1] = [p, u, o]; T[t2] = [p, o, v]; own(t1); own(t2); const m = bag[t1].concat(bag[t2]); bag[t1] = []; bag[t2] = []; put(m, [t1, t2]); dirty.add(t1); dirty.add(t2); Q.push([u, o], [o, v]); }
    dirty.forEach(rate);
  }
  const eh = P.slice(0, b.ring.length ? edge[0].reduce((n, e) => n + e.length - 1, 0) : nb).map(p => p[2]).sort((x, y) => x - y); let hi = 0; for (const p of P) hi = Math.max(hi, p[2]); return { P, T, edge, eave: eh[Math.floor(eh.length * .3)], hi };
}

// Arbres : sommets de feuillage hors des bâtiments. Rend [x, z, hauteur, rayon] ; mask : 1 = bâtiment
export function trees(R, box, mask, gap, max) {
  const { h, n, st } = R, o = [], i0 = Math.max(4, Math.floor((box[0] - R.x0) / st)), i1 = Math.min(n - 5, Math.ceil((box[2] - R.x0) / st)), j0 = Math.max(4, Math.floor((box[1] - R.z0) / st)), j1 = Math.min(n - 5, Math.ceil((box[3] - R.z0) / st));
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const v = h[j * n + i]; if (v < 160 || v > 2100) continue; const H = v / 50, r = Math.max(1, Math.round(clamp(.9 + H * .1, 1.2, 3) / st)); let ok = true; for (let b = -r; b <= r && ok; b++) for (let a = -r; a <= r; a++) { const q = h[(j + b) * n + i + a]; if (q > v || q === v && (b < 0 || !b && a < 0)) { ok = false; break; } } if (!ok) continue;
    const x = R.x0 + (i + .5) * st, z = R.z0 + (j + .5) * st; if (mask(x, z)) continue; let rough = 0, k = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) { const q = h[(j + b) * n + i + a]; rough += v - q; k++; } if (rough / k < 9) continue; // surface lisse : camion, abri, toiture non cartographiée
    const L = []; for (let a = 0; a < 8; a++) { const dx = Math.cos(a * .7854), dz = Math.sin(a * .7854); let d = st; for (; d < 6.5; d += st) { const q = val(R, x + dx * d, z + dz * d); if (q < H * .5 || q > H * 1.05 || mask(x + dx * d, z + dz * d)) break; } L.push(d); } L.sort((a, b) => a - b); const w = L[4]; if (w < st * 1.2 && H > 5) continue; o.push([x, z, H, clamp(w + st * .3, .9, 6)]);
  }
  o.sort((a, b) => b[2] - a[2]); if (gap <= 0) return o.slice(0, max); const g = new Set(), out = []; for (const t of o) { const a = Math.floor(t[0] / gap), b = Math.floor(t[1] / gap), k = a * 65536 + b; if (g.has(k)) continue; g.add(k); out.push(t); if (out.length >= max) break; } return out;
}
