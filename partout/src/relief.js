// Terrassement : chaque rue reçoit un profil en long régulier, et le terrain est aplani dessous, bord à bord, avant d'être raccordé au relief naturel.
// Sans cela, la chaussée épouserait chaque creux et chaque dévers du relevé (un point tous les 6 m) : au bord d'un quai ou d'un talus, elle se tordrait.
import { segDist, EdgeGrid } from './buildings.js';
import { clamp } from './geo.js';

const PAS = 4, MAILLE = 2, MARGE = 26, RACCORD = 5; // points du profil, grille du terrain, débord autour du morceau, largeur du raccord
const concerne = r => (r.drive || r.rail || r.cls === 'pedestrian') && r.cls !== 'steps';

function point(r, s) { const L = r.long; let i = 1; while (i < L.length - 1 && L[i] < s) i++; const p = r.pts[i - 1], q = r.pts[i], l = L[i] - L[i - 1] || 1, t = clamp((s - L[i - 1]) / l, 0, 1); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }
export const hauteurRoute = (r, s) => { const u = clamp(s / r.ds, 0, r.Y.length - 1), i = Math.min(r.Y.length - 2, Math.floor(u)); return r.Y[i] + (r.Y[i + 1] - r.Y[i]) * (u - i); };

// Profil en long de toutes les routes d'une tuile. box : emprise des données (la tuile et sa bordure, large de `bord`). De part et d'autre d'une limite
// de tuile, on n'utilise que ce que les deux voisines connaissent, de la même façon : elles trouvent la même hauteur, et le sol se raccorde sans trou.
export function profils(roads, net, dem, box, bord, eau = []) {
  const FEN = dem.soft ? 60 : 28; // fenêtre de lissage : plus longue là où le relevé (radar) voit encore des bosses de toits
  const dedans = p => Math.min(p[0] - box[0], p[1] - box[1], box[2] - p[0], box[3] - p[1]) - bord, propre = p => clamp((dedans(p) - 8) / 20, 0, 1); // 0 près de la limite de tuile, 1 dès qu'on en est loin
  const R = roads.filter(r => concerne(r) && r.len >= 1 && r.pts.length > 1), bouts = new Map(), noeuds = new Map(), dir = (r, e) => { const P = r.pts, n = P.length, a = e ? P[n - 1] : P[0], b = e ? P[n - 2] : P[1], l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [(a[0] - b[0]) / l, (a[1] - b[1]) / l]; }; // direction sortante
  for (const r of R) {
    const L = r.long = [0]; for (let i = 1; i < r.pts.length; i++) L.push(L[i - 1] + Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1])); const T = L[L.length - 1], n = Math.max(1, Math.ceil(T / PAS)); r.ds = T / n; r.X = []; r.H = new Float64Array(n + 1); r.ok = new Uint8Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const s = i * r.ds, p = point(r, s), f = s / T; r.X.push(p); let h = dem.h(p[0], p[1]); r.ok[i] = r.fl.tunnel.some(v => f > v[0] + 1e-3 && f < v[1] - 1e-3) ? 0 : 1;
      for (const b of r.bb || []) if (!b.flat && b.prof && f >= b.a - 1e-6 && f <= b.b + 1e-6) { const P = b.prof, u = (f - b.a) / Math.max(1e-9, b.b - b.a) * P[P.length - 1][3]; let k = 1; while (k < P.length - 1 && P[k][3] < u) k++; const t = clamp((u - P[k - 1][3]) / (P[k][3] - P[k - 1][3] || 1), 0, 1); h = P[k - 1][2] + (P[k][2] - P[k - 1][2]) * t; }
      r.H[i] = h;
    }
    r.con?.forEach((c, i) => { const p = r.cp?.[i]; if (!p) return; let s = 0, m = 9; for (let k = 1; k < r.pts.length; k++) { const a = r.pts[k - 1], b = r.pts[k], [d, t] = segDist(p[0], p[1], a[0], a[1], b[0], b[1]); if (d < m) { m = d; s = L[k - 1] + (L[k] - L[k - 1]) * t; } } if (m > 2) return; (noeuds.get(c) || noeuds.set(c, []).get(c)).push([r, s]); if (s < 1.5 || s > T - 1.5) (bouts.get(c) || bouts.set(c, []).get(c)).push([r, s < 1.5 ? 0 : 1]); });
  }
  // au bord de l'eau, le relevé mélange le quai et la rivière : la rue ne plonge pas vers l'eau plus vite qu'une vraie rampe
  if (eau.length) { const G = new EdgeGrid(24); for (const w of eau) for (const q of w.poly) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 600) G.add(a[0], a[1], b[0], b[1], 0); }
    for (const r of R) { if (r.fl.bridge.length === 1 && r.fl.bridge[0][0] < .01 && r.fl.bridge[0][1] > .99) continue; const n = r.H.length - 1, m = Math.ceil(70 / r.ds), H = r.H.slice(); for (let i = 0; i <= n; i++) { if (!r.ok[i]) continue; const [x, z] = r.X[i]; let pres = 0; G.near(x, z, 16, e => { if (!pres && segDist(x, z, e[0], e[1], e[2], e[3])[0] < 16) pres = 1; }); if (!pres) continue; for (let j = Math.max(0, i - m); j <= Math.min(n, i + m); j++) if (r.ok[j]) H[i] = Math.max(H[i], r.H[j] - .08 * Math.abs(i - j) * r.ds); } r.H2 = H; } }
  const suite = (r, e) => { const L = bouts.get(r.con?.[e ? r.con.length - 1 : 0]); if (!L?.some(q => q[0] === r && q[1] === e)) return null; const [x, z] = dir(r, e); let b = null, bs = .8; for (const [q, f] of L) { if (q === r || !!q.rail !== !!r.rail) continue; const [u, v] = dir(q, f), k = -(x * u + z * v) + (q.name && q.name === r.name ? .08 : 0) + (q.cls === r.cls ? .04 : 0); if (k > bs) { bs = k; b = [q, f]; } } return b; };
  const loin = (r, e) => { const o = []; let q = r, f = e, d = 0; for (let k = 0; k < 12 && d < FEN; k++) { const w = suite(q, f); if (!w) break; q = w[0]; const n = q.H.length - 1; for (let i = 1; i <= n && d + i * q.ds <= FEN; i++) { const j = w[1] ? n - i : i; if (q.ok[j]) o.push([d + i * q.ds, q.H[j], (q.H2 || q.H)[j]]); } d += n * q.ds; f = w[1] ? 0 : 1; if (q === r) break; } return o; };
  for (const r of R) { // droite ajustée sur une fenêtre glissante : une pente régulière reste une pente, les bosses courtes disparaissent
    const n = r.H.length - 1, T = n * r.ds, A = loin(r, 0), B = loin(r, 1), Y = r.Y = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const s = i * r.ds, D0 = dedans(r.X[i]), k0 = propre(r.X[i]), ajuste = (F, H, q) => { let a = 0, b = 0, c = 0, u = 0, v = 0; const add = (d, h) => { const k = Math.abs(d) / F; if (k >= 1) return; const w = (1 - k * k * k) ** 3; a += w; b += w * d; c += w * d * d; u += w * h; v += w * d * h; };
      const m = Math.ceil(F / r.ds); for (let j = Math.max(0, i - m); j <= Math.min(n, i + m); j++) if (r.ok[j]) add((j - i) * r.ds, H[j]); if (s < F) for (const e of A) add(-s - e[0], e[q]); if (T - s < F) for (const e of B) add(T - s + e[0], e[q]);
      const D = a * c - b * b; return a < 1e-6 ? H[i] : D > a * a * 4 ? (c * u - b * v) / D : u / a; };
      const d = Math.abs(D0), F = Math.max(7, d < 8 ? bord - d : Math.min(FEN, bord - 8 + (d - 8) * .8)); Y[i] = ajuste(F, r.H, 1); if (k0 > 0 && r.H2) Y[i] += (ajuste(F, r.H2, 2) - Y[i]) * k0;
    }
  }
  const C = []; for (const l of noeuds.values()) if (l.length > 1) C.push(l); const poids = (r, s) => (1 + (r.rank || 0)) ** 2 * (s > 1.5 && s < r.long[r.long.length - 1] - 1.5 ? 3 : 1); // au carrefour, la petite rue se cale sur la grande
  for (let it = 0; it < 4; it++) for (const l of C) { let m = 0; for (const [r, s] of l) m = Math.max(m, poids(r, s)); let u = 0, w = 0; for (const [r, s] of l) { const p = poids(r, s); if (p > m * .7) { u += hauteurRoute(r, s) * p; w += p; } } const h = u / w; for (const [r, s] of l) { const d = h - hauteurRoute(r, s); if (Math.abs(d) < .004) continue; const P = 16; for (let i = Math.max(0, Math.ceil((s - P) / r.ds)); i <= Math.min(r.Y.length - 1, (s + P) / r.ds); i++) { const k = 1 - Math.abs(i * r.ds - s) / P; r.Y[i] += d * k * k * (3 - 2 * k) * propre(r.X[i]); } } }
  // les tabliers suivent le même profil : ils se raccordent aux rues sans marche
  for (const b of net.bridges) if (b.r.Y) { const T = b.r.long[b.r.long.length - 1], P = b.prof, S = P[P.length - 1][3] || 1; for (const p of P) { const h = hauteurRoute(b.r, (b.a + (b.b - b.a) * p[3] / S) * T); p[2] = b.r.sous?.length ? Math.max(h, p[2] - .35 - 9 * clamp(1 - Math.min(p[3], S - p[3]) / 15, 0, 1)) : h; } }
  accorder(net.bridges, propre);
  // bandes à aplanir : rues au sol, et rampes d'accès des ponts posées sur leur talus
  const bandes = []; for (const q of net.surf) if (q.r.Y) { const T = q.r.long[q.r.long.length - 1], s0 = q.a * T, s1 = q.b * T, n = Math.max(1, Math.ceil((s1 - s0) / PAS)), P = []; for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, p = point(q.r, s); P.push([p[0], p[1], hauteurRoute(q.r, s), clamp((dedans(p) - 16) / 20, 0, 1)]); } bandes.push({ P, w: q.w / 2, hp: q.w / 2 + (q.r.sl ? Math.max(q.r.sl, q.r.sr) : .8), h0: q.w / 2 + 1.5, k: 1 + (q.r.rank || 0) }); }
  for (const b of net.bridges) { let P = []; const fin = () => { if (P.length > 1) bandes.push({ P, w: b.w / 2, hp: b.w / 2 + (b.r.drive ? 1.8 : .5), k: .6 }); P = []; }; for (const p of b.prof) { const c = p[2] - dem.h(p[0], p[1]); if (c < 2.6 && !b.r.sous?.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < q[2] + 6)) P.push([p[0], p[1], p[2] - .3]); else fin(); } fin(); }
  return bandes;
}

// Tabliers côte à côte d'un même pont (chaussées, tram, trottoirs) : le plus petit prend la hauteur du plus grand, pour ne former qu'un seul pont
function accorder(B, propre) {
  const f = b => (b.r.drive ? 100 : b.r.rail ? 40 : 0) + b.w + (b.r.rank || 0); for (const b of B) { const P = b.prof; b.bb = [Math.min(...P.map(p => p[0])), Math.min(...P.map(p => p[1])), Math.max(...P.map(p => p[0])), Math.max(...P.map(p => p[1]))]; }
  for (const b of B.slice().sort((p, q) => f(q) - f(p))) { const P = b.prof, S = P[P.length - 1][3]; b.fait = 1;
    P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, tx = (c[0] - a[0]) / l, tz = (c[1] - a[1]) / l; let best = null, bg = 10;
      for (const o of B) { if (o === b || !o.fait || o.r === b.r) continue; const m = 10 + (o.w + b.w) / 2; if (p[0] < o.bb[0] - m || p[0] > o.bb[2] + m || p[1] < o.bb[1] - m || p[1] > o.bb[3] + m) continue; for (let k = 1; k < o.prof.length; k++) { const u = o.prof[k - 1], v = o.prof[k], L = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; if (Math.abs(((v[0] - u[0]) * tx + (v[1] - u[1]) * tz) / L) < .9) continue; const [d, t] = segDist(p[0], p[1], u[0], u[1], v[0], v[1]), g = d - (o.w + b.w) / 2, y = u[2] + (v[2] - u[2]) * t; if (g < bg && Math.abs(y - p[2]) < 2) { bg = g; best = y; } } }
      if (best === null) return; const k = clamp((10 - bg) / 3, 0, 1) * (b.n0?.fix ? clamp(p[3] / 10, 0, 1) : 1) * (b.n1?.fix ? clamp((S - p[3]) / 10, 0, 1) : 1) * propre(p); p[2] += (best - p[2]) * k; }); }
  // carrefours sur un pont : tous les tabliers qui s'y touchent finissent à la même hauteur, sans perdre le passage dessous
  const cle = p => Math.round(p[0]) + '/' + Math.round(p[1]), bouts = new Map(); for (const b of B) { const P = b.prof; b.ref = P.map(p => p[2]); b.k = P.map(propre); b.bas = P.map(p => { let m = -1e9; for (const c of b.r.sous || []) if (c[6] && Math.hypot(p[0] - c[0], p[1] - c[1]) < c[2] + 4) m = Math.max(m, c[6] - .5); return m; }); b.pres = P.map(p => { const L = []; for (const o of B) { if (o === b || p[0] < o.bb[0] - 13 || p[0] > o.bb[2] + 13 || p[1] < o.bb[1] - 13 || p[1] > o.bb[3] + 13) continue; let m = 13, q = null; for (let k = 1; k < o.prof.length; k++) { const u = o.prof[k - 1], v = o.prof[k], [d, t] = segDist(p[0], p[1], u[0], u[1], v[0], v[1]); if (d < m) { m = d; q = [o, k, t]; } } if (q) L.push([...q, (1 - m / 13) ** 2 * f(o) / (f(o) + f(b))]); } return L; }); for (const e of [0, 1]) { const k = cle(P[e ? P.length - 1 : 0]); (bouts.get(k) || bouts.set(k, []).get(k)).push([b, e]); } }
  if (B.some(b => b.pres.some(l => l.length))) for (let it = 0; it < 14; it++) {
    for (const b of B) { const P = b.prof, n = P.length; b.neuf = P.map((p, i) => { let s = 0, w = 0; for (const [o, k, t, g] of b.pres[i]) { const y = o.prof[k - 1][2] + (o.prof[k][2] - o.prof[k - 1][2]) * t, d = y - p[2]; if (Math.abs(d) < 1.7) { s += d * g; w += g; } } let y = p[2] + s / (.4 + w) * .6; if (b.pres[i].length && i && i < n - 1) y += .3 * ((P[i - 1][2] + P[i + 1][2]) / 2 - p[2] - ((b.ref[i - 1] + b.ref[i + 1]) / 2 - b.ref[i])); return p[2] + (Math.max(y, b.bas[i]) - p[2]) * b.k[i]; }); }
    for (const b of B) b.prof.forEach((p, i) => { p[2] = b.neuf[i]; });
    for (const L of bouts.values()) { const fixe = L.find(([b, e]) => (e ? b.n1 : b.n0)?.fix); let s = 0, w = 0; for (const [b, e] of L) { const g = f(b); s += b.prof[e ? b.prof.length - 1 : 0][2] * g; w += g; } const y = fixe ? fixe[0].ref[fixe[1] ? fixe[0].ref.length - 1 : 0] : s / w; for (const [b, e] of L) { const p = b.prof[e ? b.prof.length - 1 : 0]; p[2] += (y - p[2]) * propre(p); } }
  }
}

// Terrain aplani d'un morceau de ville : même usage que le relief d'origine. grille : corrections en centimètres, pour le fil principal
export function aplanir(dem, bandes, ox, oz, s) {
  const i0 = Math.floor((ox - MARGE) / MAILLE), j0 = Math.floor((oz - MARGE) / MAILLE), n = Math.ceil((ox + s + MARGE) / MAILLE) - i0 + 1, N = n * n, W = new Float32Array(N), T = new Float64Array(N), A = new Float32Array(N), D = new Float32Array(N), Y = new Float64Array(N), C = new Float32Array(N), vu = new Int32Array(N).fill(-1), x1 = (i0 + n) * MAILLE, z1 = (j0 + n) * MAILLE, x0 = i0 * MAILLE, z0 = j0 * MAILLE;
  bandes.forEach((b, q) => {
    const m = Math.max(b.hp, b.h0 || 0) + RACCORD, touche = []; for (let k = 1; k < b.P.length; k++) {
      const p = b.P[k - 1], r = b.P[k], ax = Math.min(p[0], r[0]) - m, bx = Math.max(p[0], r[0]) + m, az = Math.min(p[1], r[1]) - m, bz = Math.max(p[1], r[1]) + m; if (bx < x0 || az > z1 || ax > x1 || bz < z0) continue;
      for (let j = Math.max(0, Math.ceil(az / MAILLE) - j0); j <= Math.min(n - 1, Math.floor(bz / MAILLE) - j0); j++) for (let i = Math.max(0, Math.ceil(ax / MAILLE) - i0); i <= Math.min(n - 1, Math.floor(bx / MAILLE) - i0); i++) { const [d, t] = segDist((i + i0) * MAILLE, (j + j0) * MAILLE, p[0], p[1], r[0], r[1]); if (d >= m) continue; const c = j * n + i; if (vu[c] !== q) { vu[c] = q; D[c] = 1e9; touche.push(c); } if (d < D[c]) { D[c] = d; Y[c] = p[2] + (r[2] - p[2]) * t; if (b.h0) C[c] = p[3] + (r[3] - p[3]) * t; } }
    }
    for (const c of touche) { const d = D[c], hp = b.h0 ? b.h0 + (b.hp - b.h0) * C[c] : b.hp, u = clamp((d - hp) / RACCORD, 0, 1), f = 1 - u * u * (3 - 2 * u), e = Math.max(0, d - b.w - .4) * 2, v = d / b.w, w = f * b.k / (1 + 5 * Math.min(1, v * v * v * v)) / (1 + e * e * e * e); // chacune reste maîtresse de sa chaussée ; entre deux rues de hauteurs différentes, le talus tient dans l'intervalle
      if (w <= 0) continue; W[c] += w; T[c] += w * Y[c]; if (f > A[c]) A[c] = f; }
  });
  const g = new Int16Array(N); for (let c = 0; c < N; c++) if (W[c] > 0) g[c] = clamp(Math.round(A[c] * (T[c] / W[c] - dem.h((c % n + i0) * MAILLE, (Math.floor(c / n) + j0) * MAILLE)) * 100), -32000, 32000);
  const niv = { g, i0, j0, n }, h = (x, z) => dem.h(x, z) + correction(niv, x, z);
  return { niv, h, brut: dem, mer: dem.mer, water: (x, z) => dem.water(x, z), normal(x, z, e = 3) { const dx = (h(x + e, z) - h(x - e, z)) / (2 * e), dz = (h(x, z + e) - h(x, z - e)) / (2 * e), l = 1 / Math.hypot(dx, 1, dz); return [-dx * l, l, -dz * l]; } };
}
export function correction(o, x, z) { const u = x / MAILLE - o.i0, v = z / MAILLE - o.j0, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= o.n - 1 || j >= o.n - 1) return 0; const k = j * o.n + i, a = u - i, b = v - j, g = o.g; return ((g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + o.n] * (1 - a) + g[k + o.n + 1] * a) * b) / 100; }
