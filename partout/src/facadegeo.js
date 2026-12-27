// Façades en volumes simples : à partir d'une fiche (mesurée sur photo ou devinée d'après le style), construit fenêtres,
// volets, balcons, corniches, devantures et stores. Tout est en aplats de couleur, sans aucune image.
import { hash, clamp } from './geo.js';

export const MAT = { WALL: 0, GLASS: 1, SHOP: 2, METAL: 3, CLOTH: 4 };
const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const lum = c => c[0] * .3 + c[1] * .59 + c[2] * .11, mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), sat = (c, k) => { const l = lum(c); return c.map(v => clamp(l + (v - l) * k, 0, 255)); }, setL = (c, L) => { const l = lum(c); return c.map(v => clamp(v + L - l, 0, 255)); };
const WHITE = hex('#f3efe6'), DARK = hex('#2f3337'), IRON = hex('#26292c'), GLASS = hex('#3d5468'), WOOD = hex('#6d4630');
// couleurs franches des devantures et des volets quand rien n'est mesuré
const SHOPC = ['#23392f', '#2b2d33', '#7a2226', '#24406b', '#d9d2c0', '#8a5a2b', '#1f5f63', '#b5432e', '#e4e0d4', '#4a2f45', '#3f6b46', '#c98a2b'].map(hex), CLOTH = ['#b23a2e', '#2f6b52', '#29527f', '#d8a23a', '#7c2d3b', '#e9e1cf', '#c96a34', '#4c4f55'].map(hex);
const SHUT = { FR: ['#dcd8cc', '#8fa3a8', '#b9c2bd', '#7d8f7a', '#a9b7c0'], IT: ['#3f6b4a', '#5b7a52', '#6b4a35', '#4f6f63'], ES: ['#3f6b4a', '#6b4a35', '#27506e'], PT: ['#2f6b52', '#7a2f2a'], GR: ['#2f6ea3', '#3f7fae'], US: ['#2b3a48', '#2f3b34', '#4a2b2b'], '': ['#7d8f7a', '#6b4a35', '#8fa3a8', '#4f6f63'] };

// Couleur mesurée → couleur de palette : lumière ramenée vers le clair, teinte affirmée, bleu des ombres retiré
// (pierre et enduits neutres : une mesure sombre vient presque toujours de l'ombre, pas du mur ; seules les vraies couleurs, brique ou ocre, sont affirmées)
export function tidy(c, k = 1.5) { const l = lum(c), hi = Math.max(...c, 1), v = clamp(((hi - Math.min(...c)) / hi - .27) / .16, 0, 1), b = Math.max(0, c[2] - (c[0] + c[1]) / 2 + 9), m = (c[0] + c[1]) / 2, q = clamp(b / 14, 0, 1); if (c[0] < c[1] && c[1] - c[0] < 14) c = [c[1] + 2, c[1], c[2]]; c = [m + (c[0] - c[1]) * (.5 - q * .32), m - (c[0] - c[1]) * (.5 - q * .32), c[2] - b]; if (v < 1) { const h = Math.max(0, c[0] - c[1] - (c[1] - c[2]) * .75) * .5 * (1 - v); c = [c[0], c[1] + h, c[2]]; } return sat(setL(c, clamp(170 + (l - 150) * .72, 98, 218) * v + clamp(190 + (l - 150) * .42, 136, 220) * (1 - v)), 1.02 + (k - 1.02) * v).map(Math.round); }
export function shopTint(c) { const l = lum(c), m = Math.max(...c) - Math.min(...c); let o = sat(c, m > 24 ? 1.9 : 1.15); return setL(o, clamp(l * 1.05 + (m > 24 ? 14 : 4), 40, 215)).map(Math.round); }

// Proportions par style, en fraction de travée et d'étage — les mêmes que le dessin lointain des murs (textures.js)
export const WIN = [
  { w: .42, y: .12, h: .72, rail: 1, sur: 1, frame: 'w', cor: 2 },            // HAUSS
  { w: .38, y: .20, h: .60, sur: 1, frame: 'w', cor: 1, shut: .45 },          // CLASSIC
  { w: .56, y: .28, h: .46, frame: 'd' },                                      // RENDER
  { w: .74, y: .06, h: .78, frame: 'w', loggia: 1 },                           // BALCONY
  { w: .66, y: .28, h: .48, frame: 'w' },                                      // PANEL
  null, { w: .38, y: .22, h: .58, frame: 'w', sur: 2, cor: 1 }, null,          // GLASS, BRICK, METAL
  { w: .32, y: .28, h: .48, frame: 'w', shut: .6 },                            // HOUSE
  { w: .38, y: .26, h: .52, frame: 'w', sur: 1, shut: .4 },                    // SIDING
  null, { w: .36, y: .16, h: .66, sur: 1, frame: 'd', cor: 1, arch: 1 }, { w: .64, y: .16, h: .62, frame: 'm', slab: 1 }, null, // BLANK, STONE, ASIA, TRIM
];

export class Fac {
  constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.i = []; this.v = 0; }
  // W : mur (ax, az, tx, tz, nx, nz, y0) ; s le long du mur, y au-dessus du sol, o en avant du mur
  at(W) { this.W = W; return this; }
  vtx(s, y, o, nx, ny, nz, c, k, r, u, v) { const W = this.W; this.p.push(W.ax + W.tx * s + W.nx * o, W.y0 + y, W.az + W.tz * s + W.nz * o); this.n.push(nx * 127, ny * 127, nz * 127, 0); this.c.push(c[0], c[1], c[2], clamp(y * 8, 0, 255)); this.k.push(k, r, u, v); return this.v++; }
  q4(P, n, c, k = 0, r = 0, uv = 0) { const v = this.v, U = [[0, 0], [255, 0], [255, 255], [0, 255]]; for (let i = 0; i < 4; i++) this.vtx(...P[i], ...n, c, k, r, ...(uv || U)[i]); this.i.push(v, v + 1, v + 2, v, v + 2, v + 3); }
  front(s0, s1, y0, y1, o, c, k, r) { const W = this.W; this.q4([[s1, y0, o], [s0, y0, o], [s0, y1, o], [s1, y1, o]], [W.nx, 0, W.nz], c, k, r); }
  // pavé collé au mur ; f : faces voulues (f avant, l côté s1, r côté s0, t dessus, b dessous)
  box(s0, s1, y0, y1, o0, o1, c, f = 'flrtb', k = 0) {
    const { tx, tz, nx, nz } = this.W; if (f.includes('f')) this.front(s0, s1, y0, y1, o1, c, k, 0);
    if (f.includes('l')) this.q4([[s1, y0, o0], [s1, y0, o1], [s1, y1, o1], [s1, y1, o0]], [tx, 0, tz], c, k);
    if (f.includes('r')) this.q4([[s0, y0, o1], [s0, y0, o0], [s0, y1, o0], [s0, y1, o1]], [-tx, 0, -tz], c, k);
    if (f.includes('t')) this.q4([[s1, y1, o1], [s0, y1, o1], [s0, y1, o0], [s1, y1, o0]], [0, 1, 0], c, k);
    if (f.includes('b')) this.q4([[s1, y0, o0], [s0, y0, o0], [s0, y0, o1], [s1, y0, o1]], [0, -1, 0], c, k);
  }
  window(s0, s1, y0, y1, o) { // o : trim, frame, sur (0,1,2), sill, shut, shutc, arch, n (vantaux), t (petit bois), r
    const { trim, frame, sur = 0, sill = 1, r = 0 } = o, w = s1 - s0, d = .085, g = .03, e = sur ? .13 : 0, F = [this.W.nx, 0, this.W.nz], ah = o.arch ? Math.min(w / 2, (y1 - y0) * .4) : 0, yt = y1 - ah;
    this.front(s0, s1, y0, yt, g, GLASS, MAT.GLASS, r);
    if (ah) { const v = this.v, N = 8, m = (s0 + s1) / 2; this.vtx(m, yt, g, ...F, GLASS, MAT.GLASS, r, 128, 128); for (let i = 0; i <= N; i++) { const a = Math.PI * i / N; this.vtx(m + Math.cos(a) * w / 2, yt + Math.sin(a) * ah, g, ...F, GLASS, MAT.GLASS, r, 128, 200); } for (let i = 0; i < N; i++) this.i.push(v, v + 2 + i, v + 1 + i);
      const c = sur ? trim : frame, b = sur ? .15 : .06, u = this.v; for (let i = 0; i <= N; i++) { const a = Math.PI * i / N, x = Math.cos(a), y = Math.sin(a); this.vtx(m + x * w / 2, yt + y * ah, d, ...F, c, 0, 0, 0, 0); this.vtx(m + x * (w / 2 + b), yt + y * (ah + b), d, ...F, c, 0, 0, 0, 0); } for (let i = 0; i < N; i++) { const a = u + i * 2; this.i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
    // encadrement en relief : son épaisseur donne la profondeur de la baie
    if (sur) { this.box(s0 - e, s0, y0, yt, 0, d, trim, 'flr'); this.box(s1, s1 + e, y0, yt, 0, d, trim, 'flr'); if (!ah) this.box(s0 - e, s1 + e, y1, y1 + e * 1.25, 0, d + (sur > 1 ? 0 : .03), trim, 'flrtb'); }
    const f = .055, z = .045; this.front(s0, s0 + f, y0, yt, z, frame, 0, 0); this.front(s1 - f, s1, y0, yt, z, frame, 0, 0); if (!ah) this.front(s0, s1, y1 - f, y1, z, frame, 0, 0); this.front(s0, s1, y0, y0 + f, z, frame, 0, 0);
    const n = o.n || 2; for (let i = 1; i < n; i++) { const x = s0 + w * i / n; this.front(x - .032, x + .032, y0, ah ? y1 - .02 : y1, z, frame, 0, 0); } if (o.t) this.front(s0, s1, yt - (y1 - y0) * .27 - .025, yt - (y1 - y0) * .27 + .025, z, frame, 0, 0);
    if (sill) this.box(s0 - e - .05, s1 + e + .05, y0 - .1, y0, 0, .13, trim, 'flrtb');
    if (o.shut) { const sw = Math.min(w / 2, .62), c = o.shutc, c2 = mixc(c, [0, 0, 0], .16); for (const [a, b] of [[s0 - e - sw, s0 - e], [s1 + e, s1 + e + sw]]) { this.box(a, b, y0, yt + ah * .4, 0, .055, c, 'flrtb'); for (const [p, q] of [[.07, .47], [.53, .93]]) this.front(a + .07, b - .07, y0 + (yt - y0) * p, y0 + (yt - y0) * q, .062, c2, 0, 0); } }
  }
  railing(s0, s1, y, o1, c, ends = true, h = .92) { const st = .26, n = Math.max(1, Math.round((s1 - s0) / st)), { tx, tz, nx, nz } = this.W; this.box(s0, s1, y + h - .05, y + h, o1 - .05, o1, c, 'ftb', MAT.METAL); this.box(s0, s1, y + .08, y + .12, o1 - .04, o1 - .01, c, 'f', MAT.METAL); for (let i = 0; i <= n; i++) { const x = s0 + (s1 - s0) * i / n; this.front(x - .016, x + .016, y, y + h - .03, o1 - .02, c, MAT.METAL, 0); } if (ends && o1 > .25) for (const [x, k] of [[s0, -1], [s1, 1]]) { this.q4(k > 0 ? [[x, y + h - .05, 0], [x, y + h - .05, o1], [x, y + h, o1], [x, y + h, 0]] : [[x, y + h - .05, o1], [x, y + h - .05, 0], [x, y + h, 0], [x, y + h, o1]], [tx * k, 0, tz * k], c, MAT.METAL); for (let j = 0; j < 3; j++) { const o = o1 * (j + .5) / 3; this.q4(k > 0 ? [[x, y, o - .016], [x, y, o + .016], [x, y + h, o + .016], [x, y + h, o - .016]] : [[x, y, o + .016], [x, y, o - .016], [x, y + h, o - .016], [x, y + h, o + .016]], [tx * k, 0, tz * k], c, MAT.METAL); } } }
  balcony(s0, s1, y, d, slab, c, solid) { this.box(s0, s1, y - .17, y, 0, d, slab, 'flrtb'); if (solid) { this.box(s0, s1, y, y + .95, d - .08, d, solid, 'ft'); for (const x of [s0, s1 - .08]) this.box(x, x + .08, y, y + .95, 0, d - .08, solid, 'lrt'); } else this.railing(s0, s1, y, d, c); }
  door(s0, s1, y1, c, trim, r) { this.box(s0 - .14, s0, 0, y1 + .14, 0, .08, trim, 'flr'); this.box(s1, s1 + .14, 0, y1 + .14, 0, .08, trim, 'flr'); this.box(s0, s1, y1, y1 + .14, 0, .08, trim, 'ftb'); this.front(s0, s1, -.3, y1, .03, c, 0, 0); const w = s1 - s0, c2 = mixc(c, [255, 255, 255], .14), n = w > 1.25 ? 2 : 1, h = y1 - .45; for (let i = 0; i < n; i++) { const a = s0 + w * i / n + .1, b = s0 + w * (i + 1) / n - .1; this.front(a, b, .25, h * .45, .045, c2, 0, 0); this.front(a, b, h * .5, h, .045, c2, 0, 0); } this.front(s0 + .08, s1 - .08, h + .08, y1 - .07, .045, GLASS, MAT.GLASS, r); this.box(s0 - .1, s1 + .1, -.4, .12, 0, .3, mixc(trim, [90, 90, 90], .3), 'flrt'); }
  // devanture : soubassement, vitrine, porte, bandeau, corniche ; store en toile en option
  shop(s0, s1, h, c, o) {
    const w = s1 - s0, fh = o.fas ?? .62, y1 = h - fh, d = .14, c2 = mixc(c, lum(c) > 130 ? [40, 30, 20] : [255, 255, 255], .16), { r = .5, awn, seed = 0 } = o, pi = Math.min(.24, w * .07), dw = w > 2.6 ? clamp(w * .28, .95, 1.5) : 0, dl = hash(seed, 3) < .5, D0 = dl ? s0 + pi : s1 - pi - dw, G0 = dl && dw ? s0 + pi + dw : s0 + pi, G1 = !dl && dw ? s1 - pi - dw : s1 - pi;
    this.box(s0, s1, y1, h, 0, d, c, 'flrb'); this.box(s0 - .05, s1 + .05, h - .02, h + .1, 0, d + .1, c2, 'flrtb'); this.box(s0, s0 + pi, -.3, y1, 0, d, c, 'flr'); this.box(s1 - pi, s1, -.3, y1, 0, d, c, 'flr');
    this.box(G0, G1, -.3, .42, 0, d - .03, c2, 'ft'); this.front(G0, G1, .42, y1, .03, GLASS, MAT.SHOP, r * 255 | 0); const n = Math.max(1, Math.round((G1 - G0) / 1.7)); for (let i = 1; i < n; i++) { const x = G0 + (G1 - G0) * i / n; this.box(x - .035, x + .035, .42, y1, .02, .08, c, 'flr'); } this.front(G0, G1, y1 - .5, y1 - .44, .045, c, 0, 0);
    if (dw) { this.box(dl ? D0 + dw - .06 : D0 - .06, dl ? D0 + dw + .06 : D0 + .06, -.3, y1, .02, d - .02, c, 'flr'); this.front(D0, D0 + dw, -.1, y1, .03, c, 0, 0); this.front(D0 + .14, D0 + dw - .14, .35, y1 - .55, .045, GLASS, MAT.SHOP, (r * 97 % 1) * 255 | 0); this.front(D0 + .06, D0 + dw - .06, y1 - .42, y1 - .08, .045, GLASS, MAT.SHOP, r * 255 | 0); }
    if (awn) { const y = y1 - .02, out = 1.15, dr = .62, k = Math.max(3, Math.round(w / .55)), W = this.W, l = 1 / Math.hypot(out, dr), N = [W.nx * dr * l, out * l, W.nz * dr * l], a2 = o.stripe ? hex('#f1ebdd') : awn; for (let i = 0; i < k; i++) { const a = s0 + .05 + (w - .1) * i / k, b = s0 + .05 + (w - .1) * (i + 1) / k, q = i % 2 ? a2 : awn; this.q4([[b, y - dr, out + .1], [a, y - dr, out + .1], [a, y, .1], [b, y, .1]], N, q, MAT.CLOTH); this.q4([[b, y, .09], [a, y, .09], [a, y - dr, out + .09], [b, y - dr, out + .09]], N.map(v => -v), mixc(q, [0, 0, 0], .3), MAT.CLOTH); this.front(a, b, y - dr - .2, y - dr, out + .1, q, MAT.CLOTH, 0); } }
  }
  // colonnade : marches, fûts à huit pans avec base et chapiteau, entablement, mur percé de baies derrière
  colonnade(k, c, wl, H) {
    const R = k.w / 2, a = k.xs[0] - R * 1.5, b = k.xs[k.xs.length - 1] + R * 1.5, o = R * 1.25, dp = o + R * 1.35, { nx, nz, tx, tz } = this.W, y0 = k.y0 > .5 ? k.y0 : 0, dk = mixc(c, [90, 84, 76], .28), n = Math.min(12, Math.round(y0 / .3)), y1 = k.y1;
    for (let i = 0; i < n; i++) this.box(a - .3 - i * .05, b + .3 + i * .05, i === n - 1 ? -.8 : y0 * (1 - (i + 1) / n), y0 * (1 - i / n), 0, dp + .1 + i * .3, i % 2 ? dk : c, 'flrt');
    // mur du fond, à l'abri du portique : porte ou baie en arc au sol, fenêtre droite au-dessus
    const fond = mixc(c, [70, 64, 58], .34), h = y1 - y0, tall = h > 6.5, ya = y0 + (tall ? Math.min(h * .46, 5) : h * .8); this.front(a, b, y0, y1, .02, fond, 0, 0);
    for (let i = 1; i < k.xs.length; i++) { const m = (k.xs[i - 1] + k.xs[i]) / 2, w = clamp((k.xs[i] - k.xs[i - 1] - R) * .62, .9, 2.4); if (k.xs[i] - k.xs[i - 1] - R * 2 < .5) continue; this.window(m - w / 2, m + w / 2, y0 + .06, ya, { trim: c, frame: WOOD, sur: 1, sill: 0, arch: 1, n: 2, t: 1, r: 60 }); if (tall) this.window(m - w * .38, m + w * .38, ya + h * .12, Math.min(y1 - .8, ya + h * .12 + w * 1.5), { trim: c, frame: WHITE, sur: 1, sill: 1, n: 2, t: 1, r: 90 }); }
    for (const x of k.xs) {
      this.box(x - R * 1.25, x + R * 1.25, y0, y0 + .3, o - R * 1.25, o + R * 1.25, dk, 'flrt'); this.box(x - R * 1.3, x + R * 1.3, y1 - .3, y1, o - R * 1.3, o + R * 1.3, c, 'flrb'); this.box(x - R * 1.1, x + R * 1.1, y1 - .62, y1 - .3, o - R * 1.1, o + R * 1.1, dk, 'flrb');
      const v = this.v, N = 10; for (let i = 0; i <= N; i++) { const t = i / N * Math.PI * 2, s = Math.cos(t), d = Math.sin(t); for (const [y, r] of [[y0 + .28, R], [y1 - .6, R * .86]]) this.vtx(x + s * r, y, o + d * r, tx * s + nx * d, 0, tz * s + nz * d, c, 0, 0, 0, 0); } for (let i = 0; i < N; i++) { const q = v + i * 2; this.i.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
    const e = H - y1 < 6.5 ? H - y1 : 1.7, a1 = y1 + e * .38, a2 = y1 + e * .8; this.box(a, b, y1, a1, 0, dp, c, 'flrb'); this.box(a, b, a1, a2, 0, dp - .08, dk, 'flr'); for (let s = a + .4; s < b - .5; s += 1.2) this.box(s, s + .45, a1 + e * .06, a2 - e * .04, dp - .08, dp - .02, c, 'f'); this.box(a - .3, b + .3, a2, y1 + e + .1, 0, dp + .35, c, 'flrtb');
  }
  pack() { return { n: this.v, p: new Float32Array(this.p), nr: new Int8Array(this.n), c: new Uint8Array(this.c), k: new Uint8Array(this.k), i: new Uint32Array(this.i) }; }
}

// Fiche devinée : même trame que le dessin lointain (travées et étages réguliers)
export function guess(W) {
  const T = WIN[W.st]; if (!T || W.L < W.bay * .52) return null; const n = Math.max(1, Math.floor(W.L / W.bay + .5)), bw = W.L / n, fh = W.eave / W.F, cols = [], floors = [], sd = W.seed, rn = k => hash(sd, k, 17);
  const w = clamp(T.w * bw, .7, bw - .5); for (let i = 0; i < n; i++) cols.push({ c: bw * (i + .5), w }); for (let j = 1; j < W.F; j++) floors.push({ y0: fh * j + fh * T.y, y1: fh * j + fh * (T.y + T.h), on: cols.map(() => 1), rail: T.rail ? 1 : 0, cont: T.rail && (j === 2 || j === W.F - 1 && W.F > 4) && rn(1) < .75 ? 1 : 0 });
  return { a: 0, b: W.L, wall: W.col, floors, cols, sh: T.shut && rn(4) < T.shut ? 1 : 0, T, fh, guess: 1 };
}

// Fiche mesurée → fiche propre et régulière, étendue jusqu'en haut du mur
export function settle(p, W) {
  const T = WIN[W.st] || WIN[1], o = { a: p.a, b: p.b, wall: tidy(p.wall), T, floors: [], cols: [], sh: 0, m: 1 }, H = W.eave; let F = p.floors.filter(f => f.y1 < H - .15).map(f => ({ ...f })); if (p.q < .3 || !p.cols.length || !F.length) return null;
  const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }, h0 = med(F.map(f => f.y1 - f.y0)), g = F.slice(1).map((f, i) => (f.y0 + f.y1 - F[i].y0 - F[i].y1) / 2), fh = g.length ? med(g) : clamp(h0 + 1.3, 2.8, 4);
  for (const f of F) { const h = f.y1 - f.y0, c = (f.y0 + f.y1) / 2; if (Math.abs(h - h0) < .45) { f.y0 = c - h0 / 2; f.y1 = c + h0 / 2; } }
  for (let i = 0; i + 1 < F.length; i++) { const c = f => (f.y0 + f.y1) / 2, k = Math.round((c(F[i + 1]) - c(F[i])) / fh); if (k === 2 && fh > 2.6) F.splice(i + 1, 0, { ...F[i], y0: (F[i].y0 + F[i + 1].y0) / 2, y1: (F[i].y1 + F[i + 1].y1) / 2 }); }
  while (F.length < 14 && F[F.length - 1].y1 + fh < H - .1) { const l = F[F.length - 1]; F.push({ ...l, y0: l.y0 + fh, y1: l.y1 + fh, arch: 0 }); } while (F.length < 14 && F[0].y0 - fh > 3) { const l = F[0]; F.unshift({ ...l, y0: l.y0 - fh, y1: l.y1 - fh, arch: 0 }); }
  F.forEach((f, i) => { const n = F[i + 1], lim = (n ? n.y0 : H) - .5; if (f.y1 > lim) f.y1 = lim; }); F = F.filter(f => f.y1 - f.y0 > .5);  if (!F.length) return null;
  const N = p.cols.length; o.cols = p.cols.map(c => ({ c: c.c, w: clamp(c.w, .7, 2.4) })).filter(c => c.c - c.w / 2 > p.a + .1 && c.c + c.w / 2 < p.b - .1); const keep = p.cols.map(c => o.cols.findIndex(q => q.c === c.c)); if (!o.cols.length) return null;
  const share = o.cols.map((_, j) => { const k = keep.indexOf(j); return F.reduce((a, f) => a + (f.on[k] ? 1 : 0), 0) / F.length; });
  const sh = F.reduce((a, f) => a + f.sh, 0) / F.length, fs = F.filter(f => f.shc && f.sh > .25); if (sh > .38 && fs.length) { const c = [0, 1, 2].map(i => med(fs.map(f => f.shc[i]))), m = Math.max(...c) - Math.min(...c), dw = Math.hypot(...c.map((v, i) => v - p.wall[i])); if (dw > 34) { o.sh = 1; o.shc = setL(sat(c, m > 14 ? 1.8 : 1.1), clamp(lum(c) * 1.05 + 12, 62, 225)); } }
  o.fh = fh; o.floors = F.map((f, i) => ({ y0: f.y0, y1: Math.min(f.y1, H - .3), on: o.cols.map((_, j) => share[j] > .5 || f.on[keep.indexOf(j)] ? 1 : 0), rail: f.rail > .5 ? 1 : 0, cont: f.rail > .5 && f.bal > .55 ? 1 : 0, band: f.bal > .6 && f.rail <= .5 ? 1 : 0, arch: !i && f.arch > .62 ? 1 : 0 })); return o;
}

// W : mur complet ; D : fiches ; shops : [{ s, w, y, h, c }] enseignes réelles posées sur ce mur
export function dress(g, W, D, shops, cc) {
  g.at(W); const sd = W.seed, rn = k => hash(sd, k, 23), H = W.eave, lite = W.lite, K = D[0]?.colo, Ka = K ? K.xs[0] - K.w : 0, Kb = K ? K.xs[K.xs.length - 1] + K.w : 0; if (K) g.colonnade(K, tidy(K.col), D[0].wall, H);
  for (const d of D) {
    const T = d.T, wl = d.wall, L = lum(wl), brick = W.st === 6, trim = brick ? hex('#dfd3bd') : L > 200 ? mixc(wl, [150, 138, 120], .22).map(v => v) : mixc(wl, WHITE, .42), frame = T.frame === 'd' ? DARK : T.frame === 'm' ? hex('#aeb4b6') : WHITE, stone = mixc(wl, [120, 112, 100], .25);
    if (D.length > 1) g.front(d.a, d.b, -1.2, Math.min(W.H, H + .5), .014, wl, 0, 0);
    const mine = shops.filter(s => s.s >= d.a && s.s < d.b), top = mine.length ? Math.max(...mine.map(s => s.y + s.h / 2 + .14)) : 0; let first = d.floors.length ? d.floors[0].y0 : H; const F = d.floors.filter(f => f.y0 > top + (f.rail ? .25 : .12) && f.y0 > 2.2); if (F.length) first = F[0].y0;
    const pal = SHUT[cc] || SHUT[''], shutc = d.shc || hex(pal[Math.floor(rn(5) * .999 * pal.length)]), iron = IRON, sd0 = Math.round(d.a * 7);
    F.forEach((f, j) => {
      if (K && f.y0 < K.y1 + 1.8) { /* derrière les colonnes */ } else if (f.cont) { const a = Math.max(d.a + .15, d.cols[0].c - d.cols[0].w / 2 - .5), l = d.cols[d.cols.length - 1], b = Math.min(d.b - .15, l.c + l.w / 2 + .5); g.balcony(a, b, f.y0 - .02, .8, stone, iron); } else if (f.band && j) g.box(d.a, d.b, f.y0 - .42, f.y0 - .27, 0, .09, trim, 'ftb');
      d.cols.forEach((c, i) => {
        if (!f.on[i]) return; const s0 = c.c - c.w / 2, s1 = c.c + c.w / 2; if (K && s1 > Ka && s0 < Kb && f.y0 < Math.max(K.y1 + 1.8, H - 6.5)) return; const r = Math.floor(hash(sd + i * 3.1 + sd0, j * 1.7) * 255), fr = f.y1 - f.y0 > 1.9;
        if (T.loggia && d.guess) { g.window(s0, s1, f.y0, f.y1, { trim, frame, sur: 0, sill: 0, n: 3, r }); g.balcony(s0 - .15, s1 + .15, f.y0 - .02, 1.05, stone, iron, rn(8) < .6 ? mixc(wl, WHITE, .35) : 0); return; }
        const room = Math.min(i ? s0 - (d.cols[i - 1].c + d.cols[i - 1].w / 2) : (s0 - d.a) * 2, i + 1 < d.cols.length ? d.cols[i + 1].c - d.cols[i + 1].w / 2 - s1 : (d.b - s1) * 2);
        g.window(s0, s1, f.y0, f.y1, { trim, frame, sur: T.sur && room > .4 ? T.sur : 0, sill: !f.cont && !f.rail, shut: d.sh && !f.cont && !f.arch && room > c.w * .9 + .1, shutc, arch: f.arch, n: c.w > 1.75 ? 3 : 2, t: fr && T.frame === 'w', r });
        if (f.rail && !f.cont) { if (d.m && fr) g.balcony(s0 - .22, s1 + .22, f.y0 - .02, .38, stone, iron); else g.railing(s0 - .04, s1 + .04, f.y0, .13, iron, false, .85); }
        if (T.slab && d.guess && !lite && hash(i + sd, j) < .5) { g.box(s0 + .1, s0 + .8, f.y0 - .62, f.y0 - .12, 0, .32, hex('#e6e5de'), 'flrtb'); }
      });
    });
    // corniche et bandeau au-dessus du rez-de-chaussée
    if (T.cor && H > 5) { g.box(d.a, d.b, H - .32, H - .02, 0, .2, trim, 'ftb'); g.box(d.a, d.b, H - .02, H + .14, 0, .36, trim, 'ftb'); if (T.cor > 1 && !lite) for (let s = d.a + .4; s < d.b - .3; s += .85) g.box(s, s + .16, H - .3, H - .02, .2, .33, trim, 'flrb'); }
    const gh = Math.min(first - .3, 4.4); if (H > 6 && (T.sur || T.cor) && first < H) g.box(d.a, d.b, gh - .02, gh + .13, 0, .12, trim, 'ftb');
    // rez-de-chaussée : vraies enseignes, devantures vues sur la photo, sinon portes et fenêtres
    const taken = K ? [[Ka - .5, Kb + .5]] : [], seg = d.ground || []; if (W.gt === 2) continue;
    const front = (a, b, h, c, k, y) => { taken.push([a, b]); const r = hash(k + sd, 4), aw = hash(k + sd, 6) < (cc === 'JP' ? .12 : .34); g.shop(a, b, h, c, { r, seed: k + sd, fas: y ? clamp((h - y) * 2, .45, .9) : .6, awn: aw ? CLOTH[Math.floor(hash(k, sd, 7) * .999 * CLOTH.length)] : 0, stripe: hash(k, sd, 8) < .4 }); };
    mine.sort((a, b) => a.s - b.s); mine.forEach((s, k) => { if (K && s.s > Ka && s.s < Kb) return; const pr = k ? (mine[k - 1].s + s.s) / 2 : d.a, nx = k + 1 < mine.length ? (s.s + mine[k + 1].s) / 2 : d.b, hw = Math.min(Math.max(s.w / 2 + .25, 1.6), s.s - pr - .12, nx - s.s - .12); if (hw < .8) return; const q = seg.find(e => s.s >= e.a && s.s < e.b); front(s.s - hw, s.s + hw, s.y + s.h / 2 + .06, q && q.dw > 24 ? shopTint(q.c) : s.c || SHOPC[Math.floor(hash(s.s, sd) * .999 * SHOPC.length)], Math.round(s.s * 10), s.y); });
    if (H > 5) for (const e of seg) if (e.dw > 26 && e.open > .45 && e.b - e.a < 14 && !taken.some(([a, b]) => b > e.a && a < e.b)) { const n = Math.max(1, Math.round((e.b - e.a) / 5.5)), hh = Math.min(gh - .1, 3.7); if (hh > 2.6) for (let i = 0; i < n; i++) front(e.a + (e.b - e.a) * i / n + .12, e.a + (e.b - e.a) * (i + 1) / n - .12, hh, shopTint(e.c), Math.round(e.a * 10) + i); }
    if (first > 2.7 || H < 4.5) { const y1 = Math.min(H < 4.5 ? H * .84 : 2.65, gh - .35), dk = Math.floor(rn(9) * .999 * d.cols.length), dc = [WOOD, hex('#2f4a42'), hex('#27405c'), hex('#5a2a28'), hex('#4b4f52')][Math.floor(rn(10) * 4.99)]; if (y1 > 1.7) d.cols.forEach((c, i) => { const w = i === dk ? Math.min(c.w, 1.5) : c.w, s0 = c.c - w / 2, s1 = c.c + w / 2; if (taken.some(([a, b]) => b > s0 - .3 && a < s1 + .3)) return; if (i === dk && s1 - s0 > .7) g.door(s0, s1, Math.min(y1, 2.75), dc, trim, 90); else g.window(s0, s1, Math.max(.85, y1 - 1.75), y1, { trim, frame, sur: T.sur, sill: 1, shut: d.sh && c.w < 1.6, shutc, n: c.w > 1.75 ? 3 : 2, r: Math.floor(hash(sd + i, 99) * 255) }); }); }
  }
}
export { hex, lum };
