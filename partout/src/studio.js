// Atelier des façades (en arrière-plan) : télécharge les photos de rue, redresse chaque mur, le mesure, puis le redessine en volumes.
// La photo est jetée aussitôt mesurée : le jeu n'en montre jamais un pixel.
import { measure, columns } from './facade.js';
import { Fac, dress, guess, settle, tidy, WIN } from './facadegeo.js';
import { clamp } from './geo.js';

const D = Math.PI / 180, API = 'https://api.panoramax.xyz/api/pictures/', walls = new Map();
let gen = 0, cv;

function sky(d, w, h, f, asp) { // hauteur angulaire de la ligne de ciel, colonne par colonne (2 = pas de ciel)
  const el = (x, y) => { if (!f) return (.5 - (y + .5) / h) * Math.PI; const tx = ((x + .5) / w - .5) * 2 * f, ty = (.5 - (y + .5) / h) * 2 * f / asp; return Math.atan2(ty, Math.hypot(1, tx)); }, hz = f ? h * .52 | 0 : h * .5 | 0, top = new Float32Array(w); let s = 0, n = 0;
  for (let x = 0; x < w; x++) { let y = f ? 1 : h * .03 | 0, i = (y * w + x) * 4, R = d[i], G = d[i + 1], B = d[i + 2], t = y; const near = q => Math.max(Math.abs(d[q] - R), Math.abs(d[q + 1] - G), Math.abs(d[q + 2] - B)); if (R * .3 + G * .5 + B * .2 > 95 && B > R - 22) for (; y < hz; y++) { i = (y * w + x) * 4; if (near(i) > 24) { let j = 0; for (let k = 2; k < h * .045 && !j; k++) if (y + k < hz && near(((y + k) * w + x) * 4) < 20) j = k; if (!j) break; y += j - 1; continue; } R += (d[i] - R) * .3; G += (d[i + 1] - G) * .3; B += (d[i + 2] - B) * .3; t = y + 1; } top[x] = t; }
  const m = new Float32Array(w), o = new Float32Array(w); for (let x = 0; x < w; x++) m[x] = [-3, -2, -1, 0, 1, 2, 3].map(k => top[(x + k + w) % w]).sort((a, b) => a - b)[3];
  for (let x = 0; x < w; x += 2) for (let y = Math.ceil(m[x]) + 1; y < hz * 1.08; y += 2) { const i = (y * w + x) * 4; s += (d[i] / 255) ** 2.2 * .3 + (d[i + 1] / 255) ** 2.2 * .59 + (d[i + 2] / 255) ** 2.2 * .11; n++; }
  for (let x = 0; x < w; x++) o[x] = m[x] <= (f ? 1 : h * .03 + 1) ? 2 : el(x, m[x]); return { o, mean: n ? s / n : .3 };
}
// Recale une photo grand public (position GPS, cap) : sa ligne de toits doit coïncider avec celle des bâtiments autour
function align(o, p, V) {
  const N = 512, K = Math.PI * 2 / N, pred = new Float32Array(N), st = 1.5, r = 3, kk = 20; let known = 0; for (let x = 0; x < N; x += 2) if (o[x] < 1.4) known++; if (V.length < 40 || known < N * .2) return;
  const m = o.map(v => Math.sin(Math.min(v, 1.4))), err = (ox, oz) => { pred.fill(.03); const X = p.x + ox, Z = p.z + oz;
    for (let i = 0; i < V.length; i += 5) { const ax = V[i] - X, az = V[i + 1] - Z, bx = V[i + 2] - X, bz = V[i + 3] - Z, L = Math.hypot(bx - ax, bz - az), nx = (bz - az) / L, nz = -(bx - ax) / L, dd = ax * nx + az * nz, h = V[i + 4] - p.y; if (Math.abs(dd) < .3) continue;
      let a = Math.atan2(ax, -az), b = Math.atan2(bx, -bz), d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); if (d < 0) { a += d; d = -d; } for (let q = Math.ceil(a / K), e = Math.floor((a + d) / K); q <= e; q++) { const t = dd / (Math.sin(q * K) * nx - Math.cos(q * K) * nz); if (t > 0) { const l = h / Math.hypot(h, t), j = q & 511; if (l > pred[j]) pred[j] = l; } } }
    let B = [9, 0]; const z0 = Math.round((p.az - Math.PI) / K); for (let k = -kk; k <= kk; k++) { let e = 0; for (let x = 0; x < N; x += 2) if (o[x] < 1.4) e += Math.min(.3, Math.abs(m[x] - pred[(x + z0 + k + 2048) & 511])); e = e / known + Math.abs(k) * .0007; if (e < B[0]) B = [e, k]; } return B; };
  const e0 = err(0, 0); let b = [e0[0], e0[1], 0, 0]; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { if (!i && !j) continue; const e = err(i * st, j * st), c = e[0] + Math.hypot(i, j) * .0022; if (c < b[0]) b = [c, e[1], i * st, j * st]; }
  p.az += b[1] * K; p.x += b[2]; p.z += b[3];
}

const build = (key, W, D, shops) => { const g = new Fac(); dress(g, W, D, shops, W.cc); const r = g.pack(); postMessage({ key, gen, g: r, col: D.find(d => d.m)?.wall, D: D.some(d => d.m) ? D : null }, [r.p.buffer, r.nr.buffer, r.c.buffer, r.k.buffer, r.i.buffer]); };
const invent = (key, W, shops, col) => { const G = guess(col ? { ...W, col } : W); G ? build(key, W, [G], shops) : postMessage({ key, gen, none: 1 }); };

function finish(key, A) { // toutes les prises de vue du mur sont là : on mesure, puis on redessine
  walls.delete(key); const { W, shops } = A; let D = null, col = null;
  if (A.got > A.w * .5) try {
    const r = measure(A.px, A.w, A.h, A.m, { seg: A.seg, fh: W.eave / W.F });
    if (r) { D = r.parts.map(p => settle(p, W)); const big = r.parts.reduce((a, b) => (b.b - b.a) * b.f > (a.b - a.a) * a.f ? b : a); if (big.f > .28 && r.veg < .3) col = tidyOf(D, r, big); if (D.every(d => !d)) D = null; else D.forEach((d, i) => { const p = r.parts[i]; if (d) d.ground = p.ground; else { const g = guess({ ...W, L: p.b - p.a, col: D.find(Boolean).wall }); if (g) { g.a = p.a; g.b = p.b; g.cols.forEach(c => { c.c += p.a; }); D[i] = g; } } }); if (D) { D = D.filter(Boolean); D[0].a = 0; D[D.length - 1].b = W.L; for (let i = 1; i < D.length; i++) D[i].a = D[i - 1].b; } }
    const k = columns(A.px, A.w, A.h, A.m); if (k) { if (!D) { const g = guess(col ? { ...W, col } : W); D = [g || { a: 0, b: W.L, wall: tidy(k.col), floors: [], cols: [], T: WIN[1], m: 1 }]; } D[0].m = 1; k.y1 = Math.min(k.y1, W.eave - 1.7); if (k.y1 - k.y0 > 3) D[0].colo = k; }
  } catch (e) { console.warn('façade', e); }
  D ? build(key, W, D, shops) : invent(key, W, shops, col);
}
const tidyOf = (D, r, big) => D[r.parts.indexOf(big)]?.wall || tidy(big.wall);

async function photo({ p, V, T }) {
  const g = gen; let im = null; try { const r = await fetch(`${API}${p.id}/sd.jpg`); if (r.ok) im = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }); } catch { /* photo perdue : le mur sera deviné */ } if (g !== gen) { im?.close(); return; }
  let S = null; if (im) {
    const w = im.width, h = im.height, sw = 512, sh = p.pano ? 256 : 384; cv ??= new OffscreenCanvas(w, h); cv.width = w; cv.height = h; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, sw, sh); const small = x.getImageData(0, 0, sw, sh).data; x.drawImage(im, 0, 0); im.close(); const f = p.fov ? Math.tan(p.fov / 2 * D) : 0, asp = w / h, k = sky(small, sw, sh, f, asp);
    if (p.pano && !p.pro && !p.fit) align(k.o, p, V); S = { d: x.getImageData(0, 0, w, h).data, w, h, f, asp, ...k }; postMessage({ fit: p.id, gen, x: p.x, z: p.z, az: p.az });
  }
  for (const t of T) { let A = walls.get(t.key); if (!A) { const W = t.W, m = Math.min(12, 520 / W.L, 330 / W.Hm), w = Math.max(8, Math.round(W.L * m)), h = Math.max(8, Math.round(W.Hm * m)); walls.set(t.key, A = { W, shops: t.shops, m, w, h, px: new Uint8Array(w * h * 4), left: t.n, seg: [], got: 0, kH: 0 }); }
    A.seg.push([t.a, t.b]); if (S) flatten(S, p, A, t); if (!--A.left) finish(t.key, A); }
}
function flatten(S, p, A, t) { // redresse la portion [a, b] du mur vue par cette photo
  const { W, w, h, m } = A, col = (dx, dz) => { let q = Math.atan2(dx, -dz) - p.az; q = Math.atan2(Math.sin(q), Math.cos(q)); if (!S.f) return [.5 + q / 6.2831853, q]; const c = Math.cos(q); return c < .25 ? [-1, q] : [.5 + Math.tan(q) / (2 * S.f), q]; };
  if (!A.kH) { const v = []; if (W.H < 30) for (let k = 1; k < 8; k++) { const s = t.a + (t.b - t.a) * k / 8, dx = W.ax + W.tx * s - p.x, dz = W.az + W.tz * s - p.z, u = col(dx, dz)[0]; if (u < 0 || u >= 1) continue; const e = S.o[u * 512 | 0]; if (e < 1.4) v.push((p.y + Math.hypot(dx, dz) * Math.tan(e) - W.y0) / W.H); } v.sort((a, b) => a - b); const k = v.length > 2 ? v[v.length >> 1] : 1; A.kH = k > .62 && k < 1 ? k : 1; }
  const x0 = Math.max(0, Math.round(t.a * m)), x1 = Math.min(w, Math.round(t.b * m)), gn = (.36 / Math.max(.02, S.mean)) ** .4, lut = new Uint8Array(256).map((_, i) => { let c = i / 255 * gn ** .45; return Math.min(255, 255 * c / (1 + Math.max(0, c - .85) * .6)); }); let bad = 0, n = 0; const px = A.px, d = S.d;
  for (let x = x0; x < x1; x++) { const s = (x + .5) / m, dx = W.ax + W.tx * s - p.x, dz = W.az + W.tz * s - p.z, L = Math.hypot(dx, dz), [u, q] = col(dx, dz); if (u < 0 || u >= 1) continue; const lim = Math.tan(Math.min(1.5, S.o[u * 512 | 0])) * L, X = u * S.w, cq = Math.cos(q), Xi = X | 0, X2 = p.pano ? (Xi + 1) % S.w : Math.min(S.w - 1, Xi + 1);
    for (let y = 0; y < h; y++) { const dy = W.y0 + (y + .5) / m * A.kH - p.y; n++; if (dy > lim - .12) { bad++; continue; } const v = S.f ? .5 - dy / L / cq / (2 * S.f) * S.asp : .5 - Math.atan2(dy, L) / Math.PI; if (v < 0 || v >= 1) continue; const Y = Math.min(S.h - 2, v * S.h | 0), a = (Y * S.w + Xi) * 4, b = (Y * S.w + X2) * 4, r = S.w * 4, o = (y * w + x) * 4;
      px[o] = lut[(d[a] + d[b] + d[a + r] + d[b + r]) >> 2]; px[o + 1] = lut[(d[a + 1] + d[b + 1] + d[a + r + 1] + d[b + r + 1]) >> 2]; px[o + 2] = lut[(d[a + 2] + d[b + 2] + d[a + r + 2] + d[b + r + 2]) >> 2]; px[o + 3] = 255; } }
  if (bad < n * .45) A.got += x1 - x0; else for (let y = 0; y < h; y++) px.fill(0, (y * w + x0) * 4, (y * w + x1) * 4); // surtout du ciel : la photo ne correspond pas à ce mur
}

let Q = Promise.resolve(); onmessage = ({ data: m }) => {
  if (m.type === 'reset') { gen = m.gen; walls.clear(); return; } if (m.gen !== gen) return;
  if (m.type === 'photo') Q = Q.then(() => m.gen === gen && photo(m)).catch(e => console.warn('atelier', e)).then(() => postMessage({ gen: m.gen, done: 1 }));
  else for (const { key, W, shops, col, D } of m.list) D ? build(key, W, D, shops) : invent(key, W, shops, col);
};
