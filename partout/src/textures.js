// Toutes les textures sont fabriquées au démarrage : rien à télécharger.
import * as THREE from '../vendor/three.js';
import { hash, clamp, lerp } from './geo.js';

const cv = (w, h = w) => Object.assign(document.createElement('canvas'), { width: w, height: h });
function arrayTex(layers, size, srgb) {
  const d = new Uint8Array(size * size * 4 * layers.length); layers.forEach((l, i) => d.set(l, i * size * size * 4));
  const t = new THREE.DataArrayTexture(d, size, size, layers.length); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
// bruit de valeur qui se répète sans couture
export function noise(size, cells, seed) {
  const o = new Float32Array(size * size), g = (i, j) => hash(((i % cells) + cells) % cells, ((j % cells) + cells) % cells, seed);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const u = x / size * cells, v = y / size * cells, i = Math.floor(u), j = Math.floor(v); let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); o[y * size + x] = lerp(lerp(g(i, j), g(i + 1, j), a), lerp(g(i, j + 1), g(i + 1, j + 1), a), b); }
  return o;
}
export function fbm(size, cells, oct, seed, gain = .5) { const o = new Float32Array(size * size); let a = 1, s = 0; for (let k = 0; k < oct; k++) { const n = noise(size, cells << k, seed + k * 17); for (let i = 0; i < o.length; i++) o[i] += n[i] * a; s += a; a *= gain; } for (let i = 0; i < o.length; i++) o[i] /= s; return o; }

export function groundTextures(N = 512) {
  const f1 = fbm(N, 4, 6, 1, .6), f2 = fbm(N, 64, 3, 5, .7), f3 = fbm(N, 16, 4, 9), white = new Float32Array(N * N).map((_, i) => hash(i, 3, 1)), L = [];
  const mk = fn => { const d = new Uint8Array(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, c = fn(x / N, y / N, i, x, y); d[i * 4] = clamp(c[0], 0, 255); d[i * 4 + 1] = clamp(c[1], 0, 255); d[i * 4 + 2] = clamp(c[2], 0, 255); d[i * 4 + 3] = clamp(c[3] * 255, 0, 255); } L.push(d); };
  const slab = (u, v, nu, nv, gap, sh) => { const r = Math.floor(v * nv), a = u * nu + (sh ? (r % 2) * .5 : 0), c = Math.floor(a), fu = a - c, fv = v * nv - r, e = Math.min(fu, 1 - fu) / nu, g = Math.min(fv, 1 - fv) / nv, m = Math.min(e, g); return [clamp(m / gap, 0, 1), hash(c % nu, r, 7)]; };
  // 0 enrobé
  const asph = (b, w) => (u, v, i) => { const g = f2[i] * .6 + white[i] * .4, k = b + (g - .5) * 46 + (f1[i] - .5) * 26 + (white[i] > .965 ? 34 : 0); return [k * w[0], k * w[1], k * w[2], .3 + g * .5]; }; mk(asph(78, [1.03, 1, .965]));
  // 1 dalles
  mk((u, v, i) => { const [m, h] = slab(u, v, 8, 8, .0035, 1), k = 158 + (h - .5) * 30 + (f3[i] - .5) * 34 + (white[i] - .5) * 14; const q = lerp(.52, 1, m); return [k * q, k * .965 * q, k * .905 * q, m * .8 + f3[i] * .15]; });
  // 2 trottoir (enrobé clair + joints)
  mk((u, v, i) => { const [m] = slab(u, v, 2, 2, .0022, 0), g = f2[i] * .5 + white[i] * .5, k = 138 + (g - .5) * 30 + (f1[i] - .5) * 30, q = lerp(.7, 1, m); return [k * q, k * .985 * q, k * .95 * q, m * .4 + g * .25]; });
  // 3 pavés
  mk((u, v, i) => { const w = (f3[i] - .5) * .012, [m, h] = slab((u + w + 1) % 1, (v + w + 1) % 1, 22, 28, .009, 1), k = 122 + (h - .5) * 52 + (white[i] - .5) * 22, q = lerp(.42, 1, m ** .6); return [k * q, k * .97 * q, k * .93 * q, m ** .5]; });
  // 4 graviers
  mk((u, v, i) => { const g = f2[i] * .55 + white[i] * .45, k = 128 + (g - .5) * 110 + (f1[i] - .5) * 30; return [k * 1.04, k * .97, k * .85, g]; });
  // 5 herbe
  { const c = cv(N), g = c.getContext('2d'); g.fillStyle = '#4d5f2c'; g.fillRect(0, 0, N, N); for (let i = 0; i < 26000; i++) { const x = hash(i, 1) * N, y = hash(i, 2) * N, l = 5 + hash(i, 3) * 11, a = hash(i, 4) * 6.28, t = hash(i, 5); g.strokeStyle = `rgba(${70 + t * 85},${92 + t * 72},${36 + t * 34},.75)`; g.lineWidth = .8 + hash(i, 6); for (const ox of [0, x < 20 ? N : x > N - 20 ? -N : null]) for (const oy of [0, y < 20 ? N : y > N - 20 ? -N : null]) if (ox !== null && oy !== null) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); } } const d = g.getImageData(0, 0, N, N).data; mk((u, v, i) => [d[i * 4] * (.8 + f1[i] * .4), d[i * 4 + 1] * (.8 + f1[i] * .4), d[i * 4 + 2] * (.8 + f1[i] * .4), d[i * 4 + 1] / 200]); }
  // 6 granit
  mk((u, v, i) => { const [m] = slab(u, v, 4, 1, .003, 0), k = 158 + (white[i] - .5) * 60 + (f3[i] - .5) * 22, q = lerp(.55, 1, m); return [k * q, k * .99 * q, k * .96 * q, m * .7 + white[i] * .1]; });
  // 7 peinture usée (alpha = hauteur, le bord s'use dans le shader)
  mk((u, v, i) => { const w = clamp((f2[i] * .6 + f1[i] * .6 - .42) * 5, 0, 1), k = lerp(120, 226, w) + (white[i] - .5) * 14; return [k, k, k * .97, w]; });
  // 8 acier
  mk((u, v, i) => { const k = 150 + (f3[i] - .5) * 60; return [k, k * .98, k * .96, .5]; });
  // 9 béton
  mk((u, v, i) => { const k = 156 + (f1[i] - .5) * 44 + (white[i] - .5) * 12 + (f3[i] > .72 ? -14 : 0); return [k, k * .985, k * .95, f3[i] * .3 + .4]; });
  // 10 quai : pierre de taille
  mk((u, v, i) => { const [m, h] = slab(u, v, 3, 6, .006, 1), k = 132 + (h - .5) * 34 + (f3[i] - .5) * 46, q = lerp(.5, 1, m); return [k * q, k * .95 * q, k * .85 * q, m * .8 + f3[i] * .2]; });
  // 11 peinture jaune, 12 allée claire
  mk((u, v, i) => { const w = clamp((f2[i] * .6 + f1[i] * .6 - .42) * 5, 0, 1), k = lerp(.5, 1, w); return [214 * k, 168 * k, 48 * k, w]; }); mk(asph(150, [1.03, .98, .88]));
  return arrayTex(L, N, true);
}

export function roofTextures(N = 256) {
  const f1 = fbm(N, 4, 5, 21, .6), w = new Float32Array(N * N).map((_, i) => hash(i, 8, 2)), L = [];
  const mk = fn => { const d = new Uint8Array(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, [k, h] = fn(x / N, y / N, i); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = clamp(k * 255, 0, 255); d[i * 4 + 3] = clamp(h * 255, 0, 255); } L.push(d); };
  const rows = (nu, nv, dark) => (u, v, i) => { const r = Math.floor(v * nv), a = u * nu + (r % 2) * .5, c = Math.floor(a), fu = a - c, fv = v * nv - r, e = Math.min(fu, 1 - fu) * 10; return [(.74 + hash(c % nu, r, 3) * .2 + (f1[i] - .5) * .2 + (w[i] - .5) * .05) * (fv < .1 ? dark : 1) * (e < .5 ? .78 : 1), 1 - fv * .7]; };
  mk(rows(9, 9, .5));                                                                    // ardoise
  mk((u, v, i) => { const nu = 9, nv = 6, r = Math.floor(v * nv), fv = v * nv - r, a = u * nu, fu = a - Math.floor(a), s = Math.sin(fu * Math.PI); return [(.5 + s * .42 + (hash(Math.floor(a) % nu, r, 4) - .5) * .2 + (f1[i] - .5) * .2) * (fv < .1 ? .6 : 1), s * .8 + (1 - fv) * .2]; }); // tuile canal
  mk((u, v, i) => { const a = u * 4, fu = a - Math.floor(a), s = Math.min(fu, 1 - fu); return [.82 + (f1[i] - .5) * .22 + (s < .03 ? .12 : s < .06 ? -.2 : 0), s < .04 ? 1 : .3]; }); // zinc à joint debout
  mk((u, v, i) => [.72 + (w[i] - .5) * .3 + (f1[i] - .5) * .34, w[i] * .5]);             // gravier
  mk((u, v, i) => [.8 + (f1[i] - .5) * .3 + (w[i] - .5) * .06, .5]);                     // béton
  mk(rows(5, 11, .62));                                                                  // bardeau
  mk((u, v, i) => { const nv = 24, r = Math.floor(v * nv), a = u * 8 + (r % 2) * .5, c = Math.floor(a), fu = a - c, fv = v * nv - r, j = fu < .05 || fv < .14; return [j ? .95 : .7 + hash(c % 8, r, 5) * .22 + (f1[i] - .5) * .15, j ? 0 : 1]; }); // brique
  return arrayTex(L, N, true);
}

// Façades : chaque couche = une travée × un étage. Couleur (rgb) + masque (vitre, relief, teinte).
export const BAY = [2.5, 2.7, 3.4, 3.6, 3.2, 3.2, 2.9, 6, 3.5, 3.2, 3, 3.6, 3, 3];
export function facadeTextures(N = 256) {
  const A = [], B = [], f1 = fbm(N, 4, 5, 31, .6), w = new Float32Array(N * N).map((_, i) => hash(i, 5, 9));
  const layer = draw => {
    const a = cv(N), b = cv(N), x = a.getContext('2d', { willReadFrequently: true }), m = b.getContext('2d', { willReadFrequently: true }), seedL = A.length;
    // r(x,y,l,h en fractions, couleur, {g: vitre, z: relief 0..1, t: teinte}) — y vers le bas
    const r = (X, Y, W, H, c, { g = 0, z = .5, t = 0 } = {}) => { x.fillStyle = c; x.fillRect(X * N, Y * N, W * N, H * N); m.fillStyle = `rgb(${g * 255 | 0},${z * 255 | 0},${t * 255 | 0})`; m.fillRect(X * N, Y * N, W * N, H * N); };
    const sh = (X, Y, W, H, a0 = .35) => { x.fillStyle = `rgba(0,0,0,${a0})`; x.fillRect(X * N, Y * N, W * N, H * N); };
    draw(r, x, m, sh);
    const da = x.getImageData(0, 0, N, N).data, db = m.getImageData(0, 0, N, N).data, oa = new Uint8Array(N * N * 4), ob = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) for (let i = 0; i < N; i++) { const s = (y * N + i) * 4, d = ((N - 1 - y) * N + i) * 4, gl = db[s] > 100, n = gl ? 1 : .94 + (f1[y * N + i] - .5) * .16 + (w[y * N + i] - .5) * .06; for (let k = 0; k < 3; k++) { oa[d + k] = clamp(da[s + k] * n, 0, 255); ob[d + k] = db[s + k]; } oa[d + 3] = ob[d + 3] = 255; }
    A.push(oa); B.push(ob);
  };
  const W = '#f1efea', WT = { t: 1 }, glass = { g: 1, z: .1 };
  const win = (r, sh, X, Y, w2, h, o = {}) => {            // fenêtre à l'encadrement
    const { fr = '#e9e7e1', n = 2, m = [.33, .66], sur = .03, sc = '#fffdf8', arch } = o;
    if (sur) r(X - sur, Y - sur, w2 + 2 * sur, h + 2 * sur, sc, { z: .72, t: .85 });
    r(X, Y, w2, h, '#2b3238', { z: .18 }); r(X, Y, w2, h, fr, { z: .3 }); const f = .012, c = (w2 - f * (n + 1)) / n, ys = [0, ...m, 1];
    for (let i = 0; i < n; i++) for (let j = 0; j + 1 < ys.length; j++) r(X + f + i * (c + f), Y + f + (h - f) * ys[j], c, (h - f) * (ys[j + 1] - ys[j]) - f, '#39444c', glass);
    sh(X, Y, w2, .022, .5); sh(X, Y, .012, h, .3);
    if (o.sill !== 0) { r(X - .05, Y + h + .005, w2 + .1, .028, '#fbf8f0', { z: .95, t: .7 }); sh(X - .05, Y + h + .033, w2 + .1, .02, .22); }
  };
  const rail = (x, m, r, X, Y, w2, h, c = '#1c1c1e') => { x.strokeStyle = c; x.lineWidth = N * .006; m.fillStyle = 'rgb(0,235,0)'; r(X, Y, w2, .012, c, { z: .95 }); r(X, Y + h - .012, w2, .012, c, { z: .95 }); for (let i = 0; i <= 14; i++) r(X + w2 * i / 14 - .003, Y, .006, h, c, { z: .9 }); x.beginPath(); for (let i = 0; i < 7; i++) { const cx = (X + w2 * (i + .5) / 7) * N; x.moveTo(cx + N * .018, (Y + h * .45) * N); x.arc(cx, (Y + h * .45) * N, N * .018, 0, 7); } x.stroke(); };
  const shut = (r, sh, X, Y, w2, h, c) => { r(X, Y, w2, h, c, { z: .8 }); for (let i = 1; i < 14; i++) sh(X + .008, Y + h * i / 14, w2 - .016, .008, .28); sh(X + w2 - .006, Y, .006, h, .3); };
  const ash = (r, sh, k = 6) => { r(0, 0, 1, 1, W, { t: 1, z: .55 }); for (let i = 0; i < k; i++) { sh(0, i / k, 1, .006, .16); sh((i % 2 ? .0 : .5), i / k, .005, 1 / k, .13); } };
  const door = (r, sh, X, w2, h, c = '#3a4a3f') => { r(X - .04, 1 - h - .05, w2 + .08, h + .05, '#fbf7ee', { z: .8, t: .8 }); r(X, 1 - h, w2, h, c, { z: .25 }); r(X + .02, 1 - h + .02, w2 - .04, h * .16, '#39444c', glass); for (const k of [0, 1]) { r(X + .025 + k * w2 / 2, 1 - h * .78, w2 / 2 - .05, h * .3, c, { z: .4 }); sh(X + .025 + k * w2 / 2, 1 - h * .78, w2 / 2 - .05, .01, .35); r(X + .025 + k * w2 / 2, 1 - h * .4, w2 / 2 - .05, h * .3, c, { z: .4 }); sh(X + .025 + k * w2 / 2, 1 - h * .4, w2 / 2 - .05, .01, .35); } sh(X + w2 / 2 - .004, 1 - h * .84, .008, h * .84, .5); r(X + w2 / 2 + .02, 1 - h * .45, .02, .012, '#c8a860', { z: .9 }); };
  const bricks = (r, x, sh, t = 1) => { r(0, 0, 1, 1, '#f4efea', { t, z: .5 }); const nv = 40, nu = 13; for (let j = 0; j < nv; j++) { x.fillStyle = 'rgba(225,215,205,.5)'; x.fillRect(0, j / nv * N, N, N * .005); for (let i = 0; i < nu; i++) { const X = (i + (j % 2) * .5) / nu; x.fillStyle = `rgba(${hash(i, j) < .5 ? '40,10,0' : '255,220,190'},${hash(i, j, 2) * .17})`; x.fillRect(X * N, j / nv * N, N / nu - 1, N / nv - 1); } } };

  // 0 HAUSS
  layer((r, x, m, sh) => { ash(r, sh); win(r, sh, .27, .14, .46, .8, { m: [.24, .62], sill: 0 }); r(.22, .065, .56, .03, '#fffaf0', { z: .95, t: .8 }); sh(.22, .095, .56, .015, .25); rail(x, m, r, .25, .68, .5, .27); });
  layer((r, x, m, sh) => { ash(r, sh); win(r, sh, .27, .14, .46, .8, { m: [.24, .62], sill: 0 }); shut(r, sh, .06, .14, .19, .8, '#d9d8d2'); shut(r, sh, .75, .14, .19, .8, '#d9d8d2'); rail(x, m, r, .25, .68, .5, .27); });
  layer((r, x, m, sh) => { ash(r, sh, 4); win(r, sh, .2, .2, .6, .62, { m: [.3], fr: '#3b3f42' }); });
  layer((r, x, m, sh) => { ash(r, sh, 4); door(r, sh, .22, .56, .82, '#2f4a42'); });
  // 1 CLASSIC
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); win(r, sh, .31, .2, .38, .62, { sur: .05 }); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); win(r, sh, .31, .2, .38, .62, { sur: .05 }); shut(r, sh, .06, .19, .2, .64, '#8a99a0'); shut(r, sh, .74, .19, .2, .64, '#8a99a0'); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); r(0, .84, 1, .16, '#cfc8ba', { z: .6, t: .7 }); win(r, sh, .3, .22, .4, .54, { sur: .05 }); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); r(0, .84, 1, .16, '#cfc8ba', { z: .6, t: .7 }); door(r, sh, .32, .36, .74, '#5a3b30'); });
  // 2 RENDER
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); win(r, sh, .2, .27, .6, .46, { m: [], n: 3, sur: 0, fr: '#4a4e52' }); r(.2, .235, .6, .035, '#cfcfcb', { z: .7 }); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); win(r, sh, .34, .2, .32, .72, { m: [], n: 2, sur: 0, fr: '#4a4e52', sill: 0 }); r(.32, .62, .36, .3, '#aab4b8', { g: .3, z: .9 }); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); r(0, .9, 1, .1, '#a8a49c', { z: .6 }); win(r, sh, .2, .3, .6, .42, { m: [], n: 3, sur: 0, fr: '#4a4e52' }); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); r(.18, .14, .64, .86, '#50565a', { z: .3 }); r(.2, .17, .29, .83, '#39444c', glass); r(.51, .17, .29, .83, '#39444c', glass); });
  // 3 BALCONY
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); win(r, sh, .1, .16, .8, .8, { m: [], n: 3, sur: 0, fr: '#d8d8d4', sill: 0 }); r(.1, .13, .8, .04, '#e4e2dc', { z: .7 }); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); win(r, sh, .1, .16, .8, .8, { m: [], n: 3, sur: 0, fr: '#d8d8d4', sill: 0 }); r(.1, .16, .8, .34, '#d5d3cb', { z: .4 }); for (let i = 0; i < 9; i++) sh(.1, .16 + i * .038, .8, .006, .16); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); r(0, .88, 1, .12, '#a39f97', { z: .6 }); win(r, sh, .2, .28, .6, .44, { m: [], n: 3, sur: 0, fr: '#d8d8d4' }); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); r(.1, .12, .8, .88, '#54595c', { z: .3 }); for (const k of [0, 1, 2]) r(.12 + k * .26, .15, .24, .85, '#39444c', glass); });
  // 4 PANEL
  const panel = (r, sh) => { r(0, 0, 1, 1, W, WT); sh(0, 0, 1, .014, .4); sh(0, 0, .012, 1, .4); };
  layer((r, x, m, sh) => { panel(r, sh); win(r, sh, .14, .24, .72, .48, { m: [], n: 3, sur: 0, fr: '#e2e2de' }); });
  layer((r, x, m, sh) => { panel(r, sh); win(r, sh, .14, .24, .72, .48, { m: [], n: 3, sur: 0, fr: '#e2e2de' }); r(.14, .24, .47, .22, '#dcd9d0', { z: .4 }); });
  layer((r, x, m, sh) => { panel(r, sh); win(r, sh, .14, .2, .72, .56, { m: [], n: 2, sur: 0, fr: '#6a6e70' }); });
  layer((r, x, m, sh) => { panel(r, sh); r(.1, .1, .8, .9, '#4a4f52', { z: .3 }); for (const k of [0, 1]) r(.13 + k * .38, .14, .35, .86, '#39444c', glass); });
  // 5 GLASS
  const cw = (al) => (r, x, m, sh) => { r(0, 0, 1, 1, '#8d959a', { z: .7 }); r(0, .8, 1, .2, '#c9ced0', { z: .4, t: 1 }); for (const k of [0, 1]) { r(k * .5 + .014, .02, .472, .77, '#39444c', glass); if (al && k) r(k * .5 + .014, .02, .472, .3, '#c4c8c8', { z: .3 }); } }; layer(cw(0)); layer(cw(1));
  const cg = (r) => { r(0, 0, 1, 1, '#5f6669', { z: .7 }); r(0, 0, 1, .12, '#8d959a', { z: .8 }); for (const k of [0, 1]) r(k * .5 + .014, .14, .472, .86, '#39444c', glass); }; layer(cg); layer(cg);
  // 6 BRICK
  layer((r, x, m, sh) => { bricks(r, x, sh); win(r, sh, .3, .2, .4, .6, { m: [.5], n: 2, sur: 0 }); r(.27, .13, .46, .06, '#d9cfc0', { z: .8 }); });
  layer((r, x, m, sh) => { bricks(r, x, sh); win(r, sh, .3, .2, .4, .6, { m: [.5], n: 1, sur: 0, fr: '#33383b' }); r(.27, .13, .46, .06, '#d9cfc0', { z: .8 }); });
  layer((r, x, m, sh) => { bricks(r, x, sh); win(r, sh, .24, .22, .52, .54, { m: [.5], n: 3, sur: 0 }); r(.21, .15, .58, .06, '#d9cfc0', { z: .8 }); });
  layer((r, x, m, sh) => { bricks(r, x, sh); door(r, sh, .32, .36, .74, '#22384a'); });
  // 7 METAL
  const clad = (r, sh) => { r(0, 0, 1, 1, '#eceeee', WT); for (let i = 0; i < 24; i++) { sh(i / 24, 0, .012, 1, .16); } };
  layer((r, x, m, sh) => { clad(r, sh); }); layer((r, x, m, sh) => { clad(r, sh); });
  layer((r, x, m, sh) => { clad(r, sh); r(.1, .12, .8, .1, '#39444c', glass); }); layer((r, x, m, sh) => { clad(r, sh); r(.2, .42, .5, .58, '#c9cccc', { z: .3 }); for (let i = 0; i < 12; i++) sh(.2, .42 + i * .048, .5, .008, .3); r(.8, .68, .1, .32, '#5c6467', { z: .3 }); });
  // 8 HOUSE
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); win(r, sh, .34, .24, .32, .48, { m: [], sur: .02 }); shut(r, sh, .14, .23, .18, .5, '#7c8f8a'); shut(r, sh, .68, .23, .18, .5, '#7c8f8a'); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); r(0, .9, 1, .1, '#b3aa9a', { z: .6 }); win(r, sh, .26, .22, .48, .52, { m: [], n: 3, sur: .02 }); });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); r(0, .9, 1, .1, '#b3aa9a', { z: .6 }); door(r, sh, .38, .26, .78, '#6b4a34'); });
  // 9 SIDING
  const sid = (r, sh) => { r(0, 0, 1, 1, W, WT); for (let i = 0; i < 18; i++) sh(0, i / 18, 1, .012, .22); };
  layer((r, x, m, sh) => { sid(r, sh); win(r, sh, .3, .22, .4, .52, { m: [.5], sur: .04, n: 1 }); }); layer((r, x, m, sh) => { sid(r, sh); win(r, sh, .3, .22, .4, .52, { m: [.5], sur: .04, n: 1 }); shut(r, sh, .13, .21, .12, .54, '#3c4b55'); shut(r, sh, .75, .21, .12, .54, '#3c4b55'); });
  layer((r, x, m, sh) => { sid(r, sh); win(r, sh, .2, .24, .6, .46, { m: [.5], sur: .04, n: 2 }); }); layer((r, x, m, sh) => { sid(r, sh); door(r, sh, .36, .28, .78, '#7d3030'); });
  // 10 BLANK
  for (let i = 0; i < 4; i++) layer((r, x, m, sh) => { r(0, 0, 1, 1, W, WT); });
  // 11 STONE
  layer((r, x, m, sh) => { ash(r, sh, 7); win(r, sh, .32, .16, .36, .7, { m: [.25, .6], sur: .05, fr: '#5c5f5d' }); }); layer((r, x, m, sh) => { ash(r, sh, 7); win(r, sh, .32, .16, .36, .7, { m: [.25, .6], sur: .05, fr: '#5c5f5d' }); });
  layer((r, x, m, sh) => { ash(r, sh, 5); win(r, sh, .3, .2, .4, .56, { m: [.3], sur: .05, fr: '#5c5f5d' }); }); layer((r, x, m, sh) => { ash(r, sh, 5); door(r, sh, .3, .4, .8, '#4a3a2c'); });
  // 12 ASIA
  const til = (r, sh) => { r(0, 0, 1, 1, W, WT); for (let i = 0; i < 28; i++) { sh(0, i / 28, 1, .004, .12); sh(i / 20, 0, .004, 1, .08); } };
  layer((r, x, m, sh) => { til(r, sh); win(r, sh, .16, .2, .68, .72, { m: [], n: 2, sur: 0, fr: '#b8bcbc', sill: 0 }); r(.1, .56, .8, .38, '#e4e2dc', { z: .95, t: .6 }); sh(.1, .94, .8, .02, .4); }); layer((r, x, m, sh) => { til(r, sh); win(r, sh, .22, .26, .4, .4, { m: [], n: 2, sur: 0, fr: '#b8bcbc' }); r(.72, .62, .2, .16, '#e8e8e4', { z: .9 }); r(.745, .64, .11, .12, '#5a5d5e', { z: .8 }); });
  layer((r, x, m, sh) => { til(r, sh); win(r, sh, .2, .24, .6, .5, { m: [], n: 2, sur: 0, fr: '#b8bcbc' }); }); layer((r, x, m, sh) => { til(r, sh); r(.28, .16, .44, .84, '#6b5a48', { z: .3 }); r(.32, .2, .14, .6, '#39444c', glass); });
  // 13 TRIM
  for (let i = 0; i < 4; i++) layer((r, x, m, sh) => { r(0, 0, 1, 1, '#f6f4ee', WT); });
  // 56..59 vitrines, 60 lucarne
  const FR = ['#23392f', '#2b2b2e', '#5a1f22', '#26364d'];
  for (let i = 0; i < 4; i++) layer((r, x, m, sh) => { r(0, 0, 1, 1, FR[i], { z: .6 }); r(.0, .025, 1, .2, FR[i], { z: .85 }); sh(0, .225, 1, .02, .5); if (i === 1) { r(.02, .27, .96, .73, '#39444c', glass); r(.49, .27, .02, .73, FR[i], { z: .6 }); } else if (i === 3) { r(.05, .27, .55, .55, '#39444c', glass); r(.66, .27, .28, .7, '#39444c', glass); r(.67, .6, .015, .12, '#d0c8b0', { z: .9 }); } else { r(.04, .27, .92, .58, '#39444c', glass); r(.33, .27, .012, .58, FR[i], { z: .6 }); r(.655, .27, .012, .58, FR[i], { z: .6 }); r(.06, .88, .88, .09, FR[i], { z: .9 }); } });
  layer((r, x, m, sh) => { r(0, 0, 1, 1, '#d8d5cc', { z: .6 }); win(r, sh, .2, .14, .6, .8, { m: [.3, .65], sur: 0, sill: 0 }); r(0, 0, 1, .07, '#8b939a', { z: .9 }); });
  return { color: arrayTex(A, N, true), mask: arrayTex(B, N, false), layers: A.length };
}

// Cartes de feuillage : touffe de feuilles, rameaux nus d'hiver, aiguilles, palme
export function foliage(N = 256) {
  const mk = draw => { const c = cv(N), g = c.getContext('2d', { willReadFrequently: true }); g.lineCap = 'round'; draw(g); const d = g.getImageData(0, 0, N, N).data, o = new Uint8Array(d.length); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const s = (y * N + x) * 4, t = ((N - 1 - y) * N + x) * 4, a = d[s + 3]; o[t] = a ? d[s] : 90; o[t + 1] = a ? d[s + 1] : 100; o[t + 2] = a ? d[s + 2] : 60; o[t + 3] = a; } return o; };
  const branch = (g, x, y, a, l, w, n, cb) => { if (n < 0 || l < 2) return; const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + X) / 2 + (hash(x, y) - .5) * l * .3, (y + Y) / 2, X, Y); g.stroke(); cb?.(X, Y, n); const k = 2 + (hash(X, Y, 3) < .5 ? 1 : 0); for (let i = 0; i < k; i++) branch(g, X, Y, a + (i - (k - 1) / 2) * .62 + (hash(X, i, 5) - .5) * .5, l * (.66 + hash(Y, i) * .2), w * .66, n - 1, cb); };
  const leaf = (g, x, y, s, a, c) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c; g.beginPath(); g.ellipse(0, 0, s, s * .52, 0, 0, 7); g.fill(); g.restore(); };
  const L = [
    mk(g => { g.strokeStyle = '#5a4a38'; branch(g, N * .5, N * .98, -1.57, N * .22, 5, 3); for (let i = 0; i < 620; i++) { const a = hash(i, 1) * 6.28, r = Math.sqrt(hash(i, 2)) * N * .45, t = hash(i, 3); leaf(g, N / 2 + Math.cos(a) * r, N * .48 + Math.sin(a) * r * .95, 5 + hash(i, 4) * 6, hash(i, 5) * 6.28, `rgb(${70 + t * 75},${92 + t * 72},${34 + t * 36})`); } }),
    mk(g => { g.strokeStyle = '#8a7c6c'; for (const a of [-1.57, -1.05, -2.1]) branch(g, N * .5, N * .99, a, N * .24, 3.6, 5); }),
    mk(g => { for (let i = 0; i < 9; i++) { const y = N * (.14 + i * .095); g.strokeStyle = '#4a3a2a'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, y + 12); g.lineTo(N, y - 4 + 8 * hash(i, 1)); g.stroke(); for (let k = 0; k < 90; k++) { const x = hash(i, k) * N, t = hash(k, i, 3); g.strokeStyle = `rgb(${34 + t * 40},${58 + t * 44},${32 + t * 28})`; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y + 4); g.lineTo(x + (hash(k, 2) - .5) * 22, y + 8 + hash(k, 5) * 30); g.stroke(); } } }),
    mk(g => { g.strokeStyle = '#6f7a3c'; g.lineWidth = 5; g.beginPath(); g.moveTo(N * .5, N); g.lineTo(N * .5, 6); g.stroke(); for (let i = 0; i < 44; i++) { const y = N * (.98 - i * .021), l = N * .46 * Math.sin((i + 6) / 54 * 3.1); for (const s of [-1, 1]) { const t = hash(i, s); g.strokeStyle = `rgb(${78 + t * 50},${102 + t * 46},${44 + t * 20})`; g.lineWidth = 4; g.beginPath(); g.moveTo(N * .5, y); g.lineTo(N * .5 + s * l, y - l * .55); g.stroke(); } } }),
  ];
  const t = arrayTex(L, N, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
export function noiseTex(N = 256) { const a = fbm(N, 4, 6, 77, .55), b = fbm(N, 8, 5, 99, .6), c = fbm(N, 32, 3, 55), d = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = c[i] * 255; d[i * 4 + 3] = 255; } const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; }
