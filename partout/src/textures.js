// Toutes les textures sont fabriquées au démarrage : rien à télécharger.
import * as THREE from '../vendor/three.js';
import { hash, clamp, lerp } from './geo.js';
import { WIN } from './facadegeo.js';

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

// Façades vues de loin : chaque couche = une travée × un étage, en aplats. Masque : r = vitre, g = teinte propre au bâtiment (volets, devanture), b = couleur du mur.
export const BAY = [2.5, 2.7, 3.2, 3.6, 3.2, 3.2, 2.9, 6, 3.4, 3.1, 3, 3.2, 3, 3, 3.1, 2.4, 2.4, 2.8, 2.7, 2.6, 2.4, 2.9, 3.4, 5.4];
export function facadeTextures(N = 128) {
  const A = [], B = [];
  const layer = draw => {
    const a = cv(N), b = cv(N), x = a.getContext('2d', { willReadFrequently: true }), m = b.getContext('2d', { willReadFrequently: true });
    const r = (X, Y, W, H, c, { g = 0, s = 0, t = 0 } = {}) => { for (const [q, f] of [[x, c], [m, `rgb(${g * 255 | 0},${s * 255 | 0},${t * 255 | 0})`]]) { q.fillStyle = f; q.fillRect(Math.round(X * N), Math.round(Y * N), Math.max(1, Math.round((X + W) * N) - Math.round(X * N)), Math.max(1, Math.round((Y + H) * N) - Math.round(Y * N))); } };
    draw(r); const da = x.getImageData(0, 0, N, N).data, db = m.getImageData(0, 0, N, N).data, oa = new Uint8Array(N * N * 4), ob = new Uint8Array(N * N * 4), row = N * 4; for (let y = 0; y < N; y++) { oa.set(da.subarray(y * row, y * row + row), (N - 1 - y) * row); ob.set(db.subarray(y * row, y * row + row), (N - 1 - y) * row); } A.push(oa); B.push(ob);
  };
  const W = '#ffffff', wall = { t: 1 }, V = { g: 1 }, G = '#3d5468', L = '#f3efe6', D = '#2f3337', I = '#26292c';
  // fenêtre : mêmes proportions que les volumes (facadegeo.js) ; y compté depuis le haut
  const win = (r, T, o = {}) => { const w = T.w, h = T.h, X = .5 - w / 2, Y = 1 - T.y - h, f = o.fr || (T.frame === 'd' ? D : T.frame === 'm' ? '#aeb4b6' : L); if (T.sur) r(X - .045, Y - .04, w + .09, h + .045, '#ece8de', { t: .75 }); r(X, Y, w, h, f); const n = o.n || 2, b = .02, c = (w - b * (n + 1)) / n; for (let i = 0; i < n; i++) r(X + b + i * (c + b), Y + .018, c, h - .036, G, V); r(X, Y, w, .032, '#6f6a62', { t: .55 }); r(X, Y, .022, h, '#8b857b', { t: .55 }); if (!o.ns) r(X - .05, Y + h, w + .1, .028, '#ece8de', { t: .75 }); if (o.sh) for (const q of [X - .045 - w * .46, X + w + .045]) r(q, Y, w * .46, h, '#c9cdc6', { s: 1 }); if (o.rail) { r(X - .03, Y + h * .62, w + .06, .02, I); for (let i = 0; i <= 8; i++) r(X - .02 + (w + .04) * i / 8 - .005, Y + h * .62, .012, h * .38, I); } };
  const door = (r, w, h, c = '#6d4630') => { r(.5 - w / 2 - .05, 1 - h - .05, w + .1, h + .05, '#ece8de', { t: .75 }); r(.5 - w / 2, 1 - h, w, h, c); r(.5 - w / 2 + .03, 1 - h + .03, w - .06, h * .16, G, V); };
  const base = r => r(0, 0, 1, 1, W, wall), four = (a, b, c, d) => { layer(a); layer(b); layer(c); layer(d); };
  WIN.forEach((T, st) => {
    if (st === 5) { const t = r => { base(r); r(0, 0, 1, .8, '#8b959b'); for (const k of [0, 1]) r(k * .5 + .016, .02, .468, .76, G, V); }; four(t, t, t, t); return; }
    if (st === 7) { const t = r => { base(r); for (let i = 0; i < 12; i++) r(i / 12, 0, .012, 1, '#e4e4e4', wall); }; four(t, t, r => { t(r); r(.1, .12, .8, .1, G, V); }, r => { t(r); r(.2, .42, .5, .58, '#c3c7c8'); r(.8, .68, .1, .32, '#5c6467'); }); return; }
    if (!T) { four(base, base, base, base); return; }
    four(r => { base(r); win(r, T, { rail: T.rail || T.loggia, n: T.w > .6 ? 3 : 2 }); }, r => { base(r); win(r, T, { rail: T.rail || T.loggia, sh: T.shut, n: T.w > .6 ? 3 : 2 }); }, r => { base(r); win(r, { ...T, h: Math.min(T.h, .5), y: .26 }, {}); }, r => { base(r); door(r, Math.min(T.w, .44), .76, ['#2f4a42', '#5a2a28', '#27405c', '#6d4630'][st % 4]); });
  });
  for (let i = 0; i < 4; i++) layer(r => { r(0, 0, 1, 1, '#b9b4a8', { s: 1 }); r(0, .2, 1, .02, '#8f8b80', { s: 1 }); if (i === 1) r(.03, .26, .94, .66, G, V); else { r(.05, .26, .56, .56, G, V); r(.68, .26, .26, .68, G, V); } });
  layer(r => { r(0, 0, 1, 1, '#d8d5cc'); r(.18, .14, .64, .8, L); for (const k of [0, 1]) r(.22 + k * .29, .18, .27, .72, G, V); r(0, 0, 1, .08, '#8b939a'); });
  return { color: arrayTex(A, N, true), mask: arrayTex(B, N, false), layers: A.length };
}

export function noiseTex(N = 256) { const a = fbm(N, 4, 6, 77, .55), b = fbm(N, 8, 5, 99, .6), c = fbm(N, 32, 3, 55), d = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = c[i] * 255; d[i * 4 + 3] = 255; } const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; }
