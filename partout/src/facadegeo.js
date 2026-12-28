// Façades en volumes : le bâtiment réel donne ses mesures (largeur, hauteur, étages), la photo de rue donne ses couleurs et son
// caractère (volets, balcons, arcades), et un « style » régional fait le reste. On cherche l'ambiance du lieu, pas la copie de chaque fenêtre.
// Les baies sont réellement creusées dans le mur ; matières et motifs sont dessinés par le shader (materials.js), sans aucune image.
import { hash, clamp } from './geo.js';

// matières : 0 uni, 1 vitre, 2 vitrine, 3 métal, 4 toile, puis les murs
export const MAT = { WALL: 0, GLASS: 1, SHOP: 2, METAL: 3, CLOTH: 4, CREPI: 5, TAILLE: 6, BRIQUE: 7, MOELLON: 8, BOIS: 9, BETON: 10, FAIENCE: 11, LAMES: 12, VERT: 13, ENSEIGNE: 14, BANDES: 15, VITRAIL: 16 };
const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)], hexs = s => s.split(' ').map(c => hex('#' + c));
const lum = c => c[0] * .3 + c[1] * .59 + c[2] * .11, mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), sat = (c, k) => { const l = lum(c); return c.map(v => clamp(l + (v - l) * k, 0, 255)); }, setL = (c, L) => { const l = lum(c); return c.map(v => clamp(v + L - l, 0, 255)); };
const WHITE = hex('#f6f1e6'), DARK = hex('#2f3337'), IRON = hex('#23262a'), GLASS = hex('#3d5468'), WOOD = hex('#7a4c30'), BEAM = hex('#5a3a28'), GREY = hex('#9aa0a2');
const BOIS = ['#5a3a28', '#5a3a28', '#6b4a33', '#7a3328', '#5d5f63', '#4c6157', '#8a7a68'].map(hex); // pans de bois : brun, sang-de-bœuf, gris, vert, bois clair
// couleurs franches des devantures, stores, portes et volets quand rien n'est mesuré
const SHOPC = hexs('1f4a3c 27303f 8c2329 234f86 e0d5bc 9a6230 1c6b70 c8502f efe8d8 5a3355 47794c d8992f 2a6f97 b33a4a'), CLOTH = hexs('c8402f 2f7d5c 2a62a0 e2a93a 8c2f45 f0e6d0 d9733a 3f8f95'), PORTE = hexs('7a4c30 23604f 27507f 8a2f2c 47585c c08a2c 2f6f6d 5b3a5a');
const SHUT = { FR: hexs('e6e0d0 8fb0b8 c3cfc6 6f9478 9fb9cc 7fa3a0 b86f52 5f7f9c'), IT: hexs('3f7a50 5b8a56 7a5238 3f6f66'), ES: hexs('3f7a50 7a5238 2a5c86'), PT: hexs('2f7a5c 8a322d 2a5c86'), GR: hexs('2f74b3 3f8fc4'), US: hexs('2b3f56 2f4238 5a2b2b'), '': hexs('6f9478 7a5238 8fb0b8 3f6f66 b0533a') };
const FLEUR = hexs('e0405a f0f0ea f2b33a d94f9a e8603a');

export function tidy(c, k = 1.5) { const l = lum(c), hi = Math.max(...c, 1), v = clamp(((hi - Math.min(...c)) / hi - .27) / .16, 0, 1), b = Math.max(0, c[2] - (c[0] + c[1]) / 2 + 9), m = (c[0] + c[1]) / 2, q = clamp(b / 14, 0, 1); if (c[0] < c[1] && c[1] - c[0] < 14) c = [c[1] + 2, c[1], c[2]]; c = [m + (c[0] - c[1]) * (.5 - q * .32), m - (c[0] - c[1]) * (.5 - q * .32), c[2] - b]; if (v < 1) { const h = Math.max(0, c[0] - c[1] - (c[1] - c[2]) * .75) * .5 * (1 - v); c = [c[0], c[1] + h, c[2]]; } return sat(setL(c, clamp(170 + (l - 150) * .72, 98, 218) * v + clamp(190 + (l - 150) * .42, 136, 220) * (1 - v)), 1.02 + (k - 1.02) * v).map(Math.round); }
export function shopTint(c) { const l = lum(c), m = Math.max(...c) - Math.min(...c); let o = sat(c, m > 24 ? 1.9 : 1.15); return setL(o, clamp(l * 1.05 + (m > 24 ? 14 : 4), 40, 215)).map(Math.round); }

// La couleur relevée, un peu plus affirmée et propre à chaque bâtiment : deux voisins de même pierre ne sont jamais tout à fait identiques
const NUANCE = [[9, 0, -13], [12, 3, -20], [10, -4, -7], [2, 2, -3], [14, -2, -18], [-5, 1, 3], [8, 5, -16], [13, -6, -10]];
export function nuance(c, sd) { const n = NUANCE[Math.floor(hash(sd, 41) * 7.999)], m = Math.max(...c) - Math.min(...c), k = clamp(1.25 - m / 60, .25, 1); return setL(sat(c, m > 40 ? 1.15 : 1.4).map((v, i) => v + n[i] * k), clamp(lum(c) + (hash(sd, 43) - .5) * 26, 84, 226)).map(Math.round); }

// Styles. w, h, y : proportions pour le dessin lointain (textures.js) ; m : matière du mur ; sill/head : allège et linteau en mètres ; d : profondeur des baies
// sur : 1 bandeau plat, 2 linteau de brique, 3 pierre avec corniche, 4 bois ; cor : 1 moulure, 2 modillons, 3 grande corniche, 4 génoise, 5 débord en bois, 6 couvertine
const M = MAT; export const WIN = [
  { w: .42, y: .12, h: .72, rail: 1, sur: 3, frame: 'w', cor: 3, m: M.TAILLE, sill: .08, head: .5, d: .28, base: 1, refend: 1, coch: .7, lam: 1 },          // HAUSS
  { w: .38, y: .20, h: .60, sur: 1, frame: 'w', cor: 1, shut: .55, m: M.CREPI, sill: .8, head: .5, d: .24, base: 1, coch: .4, coin: .4, fleur: .2, lam: 1 }, // CLASSIC
  { w: .52, y: .28, h: .46, frame: 'd', m: M.CREPI, sill: .9, head: .5, d: .16, cor: 6, garage: .4, deux: 1 },                                             // RENDER
  { w: .72, y: .06, h: .78, frame: 'w', loggia: 1, m: M.CREPI, sill: .06, head: .45, d: .3, cor: 6, deux: 1 },                                             // BALCONY
  { w: .60, y: .28, h: .48, frame: 'w', m: M.BETON, sill: .9, head: .45, d: .2, cor: 6, deux: 1 },                                                          // PANEL
  null,                                                                                                                                                  // GLASS
  { w: .38, y: .22, h: .58, frame: 'w', sur: 2, cor: 2, m: M.BRIQUE, sill: .8, head: .55, d: .22, base: 1 },                                                // BRICK
  null,                                                                                                                                                  // METAL
  { w: .32, y: .28, h: .48, frame: 'w', shut: .7, m: M.CREPI, sill: .95, head: .35, d: .22, cor: 5, garage: .5, fleur: .3 },                               // HOUSE
  { w: .38, y: .26, h: .52, frame: 'w', sur: 4, shut: .4, m: M.BOIS, sill: .85, head: .4, d: .1, cor: 5, porche: .6 },                                      // SIDING
  null,                                                                                                                                                  // BLANK
  { w: .36, y: .16, h: .66, sur: 3, frame: 'w', cor: 2, arch: 1, m: M.TAILLE, sill: .7, head: .5, d: .3, base: 1, coch: .6, pil: .45 },          // STONE
  { w: .60, y: .16, h: .60, frame: 'm', slab: 1, m: M.CREPI, sill: .7, head: .5, d: .14, cor: 6, clim: .4, blade: .5, deux: 1 },                            // ASIA
  null,                                                                                                                                                  // TRIM
  { w: .32, y: .26, h: .50, frame: 'w', sur: 3, shut: .65, m: M.MOELLON, sill: .85, head: .5, d: .32, cor: 1, coin: .7, fleur: .35 },                       // RUBBLE  14
  { w: .36, y: .24, h: .52, frame: 'w', sur: 4, shut: .5, m: M.CREPI, sill: .85, head: .4, d: .14, cor: 5, pans: 1, fleur: .55 },                           // TIMBER  15
  { w: .40, y: .20, h: .62, frame: 'w', sur: 1, m: M.BANDES, sill: .7, head: .45, d: .2, cor: 2, base: 1, lam: 0 },                                         // FLEMISH 16
  { w: .34, y: .20, h: .58, frame: 'w', sur: 1, shut: .92, m: M.CREPI, sill: .5, head: .45, d: .26, cor: 4, rail: .35, fleur: .35, coch: .3, clim: .1 },     // MEDIT   17
  { w: .40, y: .22, h: .58, frame: 'w', sur: 4, m: M.BOIS, sill: .7, head: .45, d: .14, cor: 2, bow: .8, perron: 1 },                                       // VICTOR  18
  { w: .38, y: .24, h: .54, frame: 'w', sur: 4, m: M.BOIS, sill: .8, head: .4, d: .1, cor: 1 },                                                             // NORDIC  19
  { w: .36, y: .16, h: .64, frame: 'w', sur: 3, m: M.FAIENCE, sill: .1, head: .5, d: .24, cor: 2, rail: .6, base: 1 },                                      // AZULEJO 20
  { w: .36, y: .22, h: .58, frame: 'w', sur: 2, shut: .75, m: M.BRIQUE, sill: .8, head: .5, d: .26, cor: 4, coch: .5, base: 1 },                            // TOULOUSE 21
  { w: .30, y: .30, h: .42, frame: 'w', shut: .5, m: M.CREPI, sill: 1, head: .5, d: .28, cor: 0, blanc: 1 },                                                // CUBE    22
  { w: .30, y: .26, h: .50, frame: 'd', m: M.TAILLE, sur: 3, cor: 1, nef: 1, d: .5, sill: 1, head: 1 },                                                       // NEF     23
];

export class Fac {
  constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.i = []; this.v = 0; }
  // W : mur (ax, az, tx, tz, nx, nz, y0) ; s le long du mur, y au-dessus du sol, o en avant du mur (négatif : en creux)
  at(W) { this.W = W; return this; }
  vtx(s, y, o, nx, ny, nz, c, k, r, u, v) { const W = this.W; this.p.push(W.ax + W.tx * s + W.nx * o, W.y0 + y, W.az + W.tz * s + W.nz * o); this.n.push(nx * 127, ny * 127, nz * 127, 0); this.c.push(c[0], c[1], c[2], clamp(y * 8, 0, 255)); this.k.push(k, r, u, v); return this.v++; }
  // sh : assombrissement de chacun des quatre coins (creux, dessous de corniche)
  q4(P, n, c, k = 0, r = 0, uv = 0, sh = 0) { const v = this.v, U = [[0, 0], [255, 0], [255, 255], [0, 255]]; for (let i = 0; i < 4; i++) this.vtx(...P[i], ...n, sh ? c.map(x => x * sh[i]) : c, k, r, ...(uv || U)[i]); this.i.push(v, v + 1, v + 2, v, v + 2, v + 3); }
  front(s0, s1, y0, y1, o, c, k, r = 0, sh = 0) { const W = this.W; this.q4([[s1, y0, o], [s0, y0, o], [s0, y1, o], [s1, y1, o]], [W.nx, 0, W.nz], c, k, r, 0, sh); }
  tri(A, B, C, c, k = 0) { const W = this.W, v = this.v, w = q => [W.tx * q[0] + W.nx * q[2], q[1], W.tz * q[0] + W.nz * q[2]], a = w(A), b = w(B), d = w(C), e = b.map((x, i) => x - a[i]), f = d.map((x, i) => x - a[i]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n) || 1; for (const q of [A, B, C]) this.vtx(...q, n[0] / l, n[1] / l, n[2] / l, c, k, 0, 0, 0); this.i.push(v, v + 1, v + 2); }
  // pavé collé au mur ; f : faces voulues (f avant, l côté s1, r côté s0, t dessus, b dessous)
  box(s0, s1, y0, y1, o0, o1, c, f = 'flrtb', k = 0) {
    const { tx, tz } = this.W, dn = [.72, .72, .72, .72]; if (f.includes('f')) this.front(s0, s1, y0, y1, o1, c, k, 0);
    if (f.includes('l')) this.q4([[s1, y0, o0], [s1, y0, o1], [s1, y1, o1], [s1, y1, o0]], [tx, 0, tz], c, k);
    if (f.includes('r')) this.q4([[s0, y0, o1], [s0, y0, o0], [s0, y1, o0], [s0, y1, o1]], [-tx, 0, -tz], c, k);
    if (f.includes('t')) this.q4([[s1, y1, o1], [s0, y1, o1], [s0, y1, o0], [s1, y1, o0]], [0, 1, 0], c, k);
    if (f.includes('b')) this.q4([[s1, y0, o0], [s0, y0, o0], [s0, y0, o1], [s1, y0, o1]], [0, -1, 0], c, k, 0, 0, dn);
  }
  // mur percé : R = rangées [{ y0, y1, H: [{ a, b, y0, y1, arch }] }] triées de bas en haut ; ce qui n'est pas un trou est rempli
  perce(a, b, y0, y1, R, c, k, haut = 0) {
    let y = y0; const f = (s0, s1, p, q, sh) => { if (s1 - s0 > .004 && q - p > .004) this.front(s0, s1, p, q, 0, c, k, 0, sh); };
    for (const r of R) { f(a, b, y, r.y0); let s = a; for (const h of r.H) { f(s, h.a, r.y0, r.y1); f(h.a, h.b, r.y0, h.y0); f(h.a, h.b, h.y1, r.y1); if (h.arch) this.coins(h, c, k); s = h.b; } f(s, b, r.y0, r.y1); y = r.y1; }
    if (haut && y1 - y > .5) { const m = Math.max(y, y1 - 1.1); f(a, b, y, m); f(a, b, m, y1, [1, 1, .74, .74]); } else f(a, b, y, y1);
  }
  arc(h, i, N) { const w = (h.b - h.a) / 2, t = Math.PI * i / N, e = h.arch; return [(h.a + h.b) / 2 + Math.cos(t) * w, h.y1 - e + Math.sin(t) * e]; }
  coins(h, c, k) { const F = [this.W.nx, 0, this.W.nz], N = 8; for (const [s, i0] of [[h.b, 0], [h.a, 4]]) { const v = this.v; this.vtx(s, h.y1, 0, ...F, c, k, 0, 0, 0); for (let i = 0; i <= 4; i++) this.vtx(...this.arc(h, i0 + i, N), 0, ...F, c, k, 0, 0, 0); for (let i = 0; i < 4; i++) this.i.push(v, v + 2 + i, v + 1 + i); } }
  // baie : tableaux (épaisseur du mur), vitre au fond, menuiserie, encadrement, appui, volets
  baie(h, o) {
    const { a, b, y0, y1, arch = 0 } = h, { d, trim, frame, sur = 0, wall, k = 0, r = 0, lite } = o, { tx, tz } = this.W, w = b - a, yt = y1 - arch, F = [this.W.nx, 0, this.W.nz], in1 = mixc(wall, WHITE, .12), g = -d, z = g + .05, S = [.58, 1, 1, .58], S2 = [1, .58, .58, 1];
    this.q4([[a, y0, g], [a, y0, 0], [a, yt, 0], [a, yt, g]], [tx, 0, tz], in1, 0, 0, 0, S); this.q4([[b, y0, 0], [b, y0, g], [b, yt, g], [b, yt, 0]], [-tx, 0, -tz], in1, 0, 0, 0, S2);
    this.q4([[b, y0, 0], [a, y0, 0], [a, y0, g], [b, y0, g]], [0, 1, 0], in1, 0, 0, 0, [1, 1, .6, .6]);
    if (arch) { const N = 8; for (let i = 0; i < N; i++) { const p = this.arc(h, i, N), q = this.arc(h, i + 1, N), t = Math.PI * (i + .5) / N; this.q4([[p[0], p[1], 0], [p[0], p[1], g], [q[0], q[1], g], [q[0], q[1], 0]], [-tx * Math.cos(t), -Math.sin(t), -tz * Math.cos(t)], in1, 0, 0, 0, [.9, .5, .5, .9]); }
      const v = this.v; this.vtx((a + b) / 2, yt, g, ...F, GLASS, MAT.GLASS, r, 128, 190); for (let i = 0; i <= N; i++) this.vtx(...this.arc(h, i, N), g, ...F, GLASS, MAT.GLASS, r, 128, 235); for (let i = 0; i < N; i++) this.i.push(v, v + 1 + i, v + 2 + i); this.front(a, b, yt - .04, yt + .04, z, frame, 0);
    } else this.q4([[a, y1, 0], [b, y1, 0], [b, y1, g], [a, y1, g]], [0, -1, 0], in1, 0, 0, 0, [.8, .8, .45, .45]);
    this.front(a, b, y0, yt, g, GLASS, MAT.GLASS, r);
    const f = Math.min(.09, w * .08), n = o.n || 2; this.front(a, a + f, y0, yt, z, frame, 0); this.front(b - f, b, y0, yt, z, frame, 0); this.front(a, b, y0, y0 + f * 1.3, z, frame, 0); if (!arch) this.front(a, b, y1 - f, y1, z, frame, 0);
    for (let i = 1; i < n; i++) { const x = a + w * i / n; this.front(x - .04, x + .04, y0, arch ? y1 - .02 : y1, z + .005, frame, 0); } if (o.t && !lite) this.front(a, b, yt - (yt - y0) * .3 - .03, yt - (yt - y0) * .3 + .03, z + .005, frame, 0);
    // encadrement en saillie
    const e = sur === 4 ? .13 : .17, p = sur === 3 ? .09 : .055, box = sur && !lite ? 'flr' : 'f';
    if (sur === 1 || sur === 3 || sur === 4) { this.box(a - e, a, y0, yt, 0, p, trim, box); this.box(b, b + e, y0, yt, 0, p, trim, box);
      if (arch) { const v = this.v, N = 8; for (let i = 0; i <= N; i++) { const q = this.arc(h, i, N), t = Math.PI * i / N; this.vtx(q[0], q[1], p, ...F, trim, 0, 0, 0, 0); this.vtx(q[0] + Math.cos(t) * e, q[1] + Math.sin(t) * e, p, ...F, trim, 0, 0, 0, 0); } for (let i = 0; i < N; i++) { const q = v + i * 2; this.i.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } this.box((a + b) / 2 - .13, (a + b) / 2 + .13, y1 - .08, y1 + .34, 0, p + .06, trim, 'flrtb'); }
      else { this.box(a - e, b + e, y1, y1 + e * 1.15, 0, p, trim, 'flrtb'); if (o.fronton) { const m = (a + b) / 2, h2 = o.fronton > 1 ? 0 : .38, t = y1 + e * 1.15; this.box(a - e - .1, b + e + .1, t + .06, t + .18, 0, .24, trim, 'flrtb'); if (h2) { this.tri([b + e + .1, t + .18, .16], [a - e - .1, t + .18, .16], [m, t + .18 + h2, .16], trim); this.q4([[b + e + .1, t + .18, .22], [m, t + .18 + h2, .22], [m, t + .18 + h2, 0], [b + e + .1, t + .18, 0]], [tx * .5, .86, tz * .5], trim); this.q4([[m, t + .18 + h2, .22], [a - e - .1, t + .18, .22], [a - e - .1, t + .18, 0], [m, t + .18 + h2, 0]], [-tx * .5, .86, -tz * .5], trim); } } }
    } else if (sur === 2) { const v = this.v, q = .12; this.vtx(b, y1, .02, ...F, trim, 0, 0, 0, 0); this.vtx(a, y1, .02, ...F, trim, 0, 0, 0, 0); this.vtx(a - q, y1 + .3, .02, ...F, trim, 0, 0, 0, 0); this.vtx(b + q, y1 + .3, .02, ...F, trim, 0, 0, 0, 0); this.i.push(v, v + 1, v + 2, v, v + 2, v + 3); }
    if (o.sill !== 0) this.box(a - e - .05, b + e + .05, y0 - .13, y0, 0, .15, trim, lite ? 'ftb' : 'flrtb');
    if (o.shut) { const sw = Math.min(w / 2, .68), x = sur ? e * .6 : .02; for (const [q, s, sd] of [[a - x - sw, a - x, 'r'], [b + x, b + x + sw, 'l']]) this.box(q, s, y0 - .02, yt + arch * .5, sur ? p : 0, (sur ? p : 0) + .06, o.shutc, 'ft' + (lite ? sd : 'lrb'), MAT.LAMES); }
    if (o.fleur && !lite) this.jardiniere(a + .05, b - .05, y0, o.fleur);
  }
  jardiniere(a, b, y, sd, o = .16) { this.box(a, b, y, y + .2, o, o + .26, WOOD, 'flrt'); const n = Math.max(2, Math.round((b - a) / .32)), F = FLEUR[Math.floor(hash(sd, 5) * 4.99)]; for (let i = 0; i < n; i++) { const s = a + (b - a) * (i + .5) / n, h = .22 + hash(sd, i) * .2, w = (b - a) / n * .72, c = i % 2 ? F : mixc(hex('#4f8a3c'), F, .15); const t = [s, y + .18 + h, o + .13], A = [s - w, y + .16, o + .3], B = [s + w, y + .16, o + .3], C = [s + w, y + .16, o], D = [s - w, y + .16, o]; this.tri(B, A, t, c, MAT.VERT); this.tri(C, B, t, c, MAT.VERT); this.tri(A, D, t, c, MAT.VERT); } }
  railing(s0, s1, y, o1, c, ends = true, h = .92) { const st = this.lite ? .42 : .28, n = Math.max(1, Math.round((s1 - s0) / st)), { tx, tz, nx, nz } = this.W; this.box(s0, s1, y + h - .05, y + h, o1 - .05, o1, c, 'ftb', MAT.METAL); this.box(s0, s1, y + .08, y + .12, o1 - .04, o1 - .01, c, 'f', MAT.METAL); for (let i = 0; i <= n; i++) { const x = s0 + (s1 - s0) * i / n; this.front(x - .022, x + .022, y, y + h - .03, o1 - .02, c, MAT.METAL, 0); } if (ends && o1 > .25) for (const [x, k] of [[s0, -1], [s1, 1]]) { this.q4(k > 0 ? [[x, y + h - .05, 0], [x, y + h - .05, o1], [x, y + h, o1], [x, y + h, 0]] : [[x, y + h - .05, o1], [x, y + h - .05, 0], [x, y + h, 0], [x, y + h, o1]], [tx * k, 0, tz * k], c, MAT.METAL); for (let j = 0; j < 3; j++) { const o = o1 * (j + .5) / 3; this.q4(k > 0 ? [[x, y, o - .016], [x, y, o + .016], [x, y + h, o + .016], [x, y + h, o - .016]] : [[x, y, o + .016], [x, y, o - .016], [x, y + h, o - .016], [x, y + h, o + .016]], [tx * k, 0, tz * k], c, MAT.METAL); } } }
  balcony(s0, s1, y, d, slab, c, solid) { this.box(s0, s1, y - .17, y, 0, d, slab, 'flrtb'); if (solid) { this.box(s0, s1, y, y + .95, d - .08, d, solid, 'ft'); for (const x of [s0, s1 - .08]) this.box(x, x + .08, y, y + .95, 0, d - .08, solid, 'lrt'); } else this.railing(s0, s1, y, d, c); }
  porte(a, b, y1, d, c, o) { // porte pleine à panneaux, imposte vitrée ; arch : porte cochère
    const h = { a, b, y0: 0, y1, arch: o.arch || 0 }, w = b - a, yt = y1 - h.arch, z = -d + .02, c2 = mixc(c, WHITE, .16), c3 = mixc(c, [0, 0, 0], .3), F = [this.W.nx, 0, this.W.nz], n = w > 1.25 ? 2 : 1;
    this.baie(h, { ...o, sill: 0, shut: 0, fleur: 0, n: 1, t: 0 }); const top = h.arch ? yt : y1 - .42; this.front(a + .02, b - .02, -.3, top, z + .05, c, 0); for (let i = 0; i < n; i++) { const p = a + w * i / n + .1, q = a + w * (i + 1) / n - .1; for (const [u, v] of [[.12, .36], [.42, .93]]) { this.front(p, q, top * u, top * v, z + .065, c2, 0); this.front(p + .07, q - .07, top * u + .07, top * v - .07, z + .075, c, 0); } } if (n > 1) this.front((a + b) / 2 - .02, (a + b) / 2 + .02, 0, top, z + .08, c3, 0);
    this.box(a - .16, b + .16, -.5, .1, 0, .34, mixc(o.trim, [96, 92, 88], .35), 'flrt'); }
  garage(a, b, y1, d, c, o) { this.baie({ a, b, y0: 0, y1 }, { ...o, sill: 0, shut: 0, fleur: 0, n: 1, t: 0 }); this.front(a, b, -.3, y1, -d + .06, c, MAT.LAMES); }
  // devanture : bois peint en saillie, vitrine en retrait, enseigne, store
  shop(s0, s1, h, c, o) {
    const w = s1 - s0, fh = o.fas ?? .62, y1 = h - fh, d = .16, g = -.26, { tx, tz } = this.W, c2 = mixc(c, lum(c) > 130 ? [40, 30, 20] : WHITE, .2), dk = mixc(c, [0, 0, 0], .28), { r = .5, awn, seed = 0 } = o, pi = Math.min(.26, w * .07), dw = w > 2.6 ? clamp(w * .28, .95, 1.5) : 0, dl = hash(seed, 3) < .5, D0 = dl ? s0 + pi : s1 - pi - dw, G0 = dl && dw ? s0 + pi + dw : s0 + pi, G1 = !dl && dw ? s1 - pi - dw : s1 - pi;
    this.box(s0, s1, y1, h, 0, d, c, 'flrb'); this.box(s0 - .08, s1 + .08, h - .02, h + .12, 0, d + .16, c2, 'flrtb'); for (const [p, q] of [[s0, s0 + pi], [s1 - pi, s1]]) { this.box(p, q, -.3, y1, g, d, c, 'flr'); if (!this.lite) this.front(p + .05, q - .05, .5, y1 - .2, d + .012, c2, 0); }
    this.box(G0, G1, -.3, .5, g, d - .06, c, 'ft'); if (!this.lite) this.front(G0 + .12, G1 - .12, .08, .4, d - .05, c2, 0); this.front(G0, G1, .5, y1, g, GLASS, MAT.SHOP, r * 255 | 0); this.q4([[s0 + pi, y1, d], [s1 - pi, y1, d], [s1 - pi, y1, g], [s0 + pi, y1, g]], [0, -1, 0], dk, 0, 0, 0, [.8, .8, .45, .45]);
    const n = Math.max(1, Math.round((G1 - G0) / 1.6)); for (let i = 1; i < n; i++) { const x = G0 + (G1 - G0) * i / n; this.box(x - .045, x + .045, .5, y1, g, d - .1, c, 'flr'); } this.front(G0, G1, y1 - .56, y1 - .48, g + .03, c, 0);
    if (dw) { const zd = g - .02; this.box(dl ? D0 + dw - .07 : D0 - .07, dl ? D0 + dw + .07 : D0 + .07, -.3, y1, g, d - .04, c, 'flr'); this.front(D0, D0 + dw, -.1, y1, zd, c, 0); this.front(D0 + .16, D0 + dw - .16, .4, y1 - .55, zd + .02, GLASS, MAT.SHOP, (r * 97 % 1) * 255 | 0); this.front(D0 + .06, D0 + dw - .06, y1 - .44, y1 - .08, zd + .02, GLASS, MAT.SHOP, r * 255 | 0); this.q4([[D0 + dw, 0, d], [D0, 0, d], [D0, 0, zd], [D0 + dw, 0, zd]], [0, 1, 0], [120, 112, 102], 0, 0, 0, [1, 1, .6, .6]); }
    if (awn) { const y = y1 - .02, out = 1.35, dr = .6, k = Math.max(3, Math.round(w / .5)), W = this.W, l = 1 / Math.hypot(out, dr), N = [W.nx * dr * l, out * l, W.nz * dr * l], a2 = o.stripe ? WHITE : mixc(awn, WHITE, .1); for (let i = 0; i < k; i++) { const a = s0 + .05 + (w - .1) * i / k, b = s0 + .05 + (w - .1) * (i + 1) / k, q = i % 2 ? a2 : awn, m = (a + b) / 2, z = out + d; this.q4([[b, y - dr, z], [a, y - dr, z], [a, y, d], [b, y, d]], N, q, MAT.CLOTH); this.q4([[b, y, d - .01], [a, y, d - .01], [a, y - dr, z - .01], [b, y - dr, z - .01]], N.map(v => -v), mixc(q, [0, 0, 0], .3), MAT.CLOTH); this.front(a, b, y - dr - .16, y - dr, z, q, MAT.CLOTH, 0); this.tri([b, y - dr - .16, z], [m, y - dr - .28, z], [a, y - dr - .16, z], q, MAT.CLOTH); }
      for (const [s, k2] of [[s0 + .05, -1], [s1 - .05, 1]]) { const P = [[s, y, d], [s, y - dr, out + d], [s, y - dr, d]]; this.tri(...(k2 > 0 ? [P[2], P[1], P[0]] : P), mixc(awn, [0, 0, 0], .15), MAT.CLOTH); } }
  }
  // colonnade : marches, fûts à huit pans avec base et chapiteau, entablement, mur percé de baies derrière
  colonnade(k, c, wl, H) {
    const R = k.w / 2, a = k.xs[0] - R * 1.5, b = k.xs[k.xs.length - 1] + R * 1.5, o = R * 1.25, dp = o + R * 1.35, { nx, nz, tx, tz } = this.W, y0 = k.y0 > .5 ? k.y0 : 0, dk = mixc(c, [90, 84, 76], .28), n = Math.min(12, Math.round(y0 / .3)), y1 = k.y1;
    for (let i = 0; i < n; i++) this.box(a - .3 - i * .05, b + .3 + i * .05, i === n - 1 ? -.8 : y0 * (1 - (i + 1) / n), y0 * (1 - i / n), 0, dp + .1 + i * .3, i % 2 ? dk : c, 'flrt');
    // mur du fond, à l'abri du portique : porte ou baie en arc au sol, fenêtre droite au-dessus
    const fond = mixc(c, [70, 64, 58], .34), h = y1 - y0, tall = h > 6.5, ya = y0 + (tall ? Math.min(h * .46, 5) : h * .8); this.front(a, b, y0, y1, .02, fond, 0, 0);
    for (let i = 1; i < k.xs.length; i++) { const m = (k.xs[i - 1] + k.xs[i]) / 2, w = clamp((k.xs[i] - k.xs[i - 1] - R) * .62, .9, 2.4); if (k.xs[i] - k.xs[i - 1] - R * 2 < .5) continue; this.fenetre(m - w / 2, m + w / 2, y0 + .06, ya, c, WOOD, Math.min(w / 2, (ya - y0) * .4), 60); if (tall) this.fenetre(m - w * .38, m + w * .38, ya + h * .12, Math.min(y1 - .8, ya + h * .12 + w * 1.5), c, WHITE, 0, 90); }
    for (const x of k.xs) {
      this.box(x - R * 1.25, x + R * 1.25, y0, y0 + .3, o - R * 1.25, o + R * 1.25, dk, 'flrt'); this.box(x - R * 1.3, x + R * 1.3, y1 - .3, y1, o - R * 1.3, o + R * 1.3, c, 'flrb'); this.box(x - R * 1.1, x + R * 1.1, y1 - .62, y1 - .3, o - R * 1.1, o + R * 1.1, dk, 'flrb');
      const v = this.v, N = 10; for (let i = 0; i <= N; i++) { const t = i / N * Math.PI * 2, s = Math.cos(t), d = Math.sin(t); for (const [y, r] of [[y0 + .28, R], [y1 - .6, R * .86]]) this.vtx(x + s * r, y, o + d * r, tx * s + nx * d, 0, tz * s + nz * d, c, 0, 0, 0, 0); } for (let i = 0; i < N; i++) { const q = v + i * 2; this.i.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
    const e = H - y1 < 6.5 ? H - y1 : 1.7, a1 = y1 + e * .38, a2 = y1 + e * .8; this.box(a, b, y1, a1, 0, dp, c, 'flrb'); this.box(a, b, a1, a2, 0, dp - .08, dk, 'flr'); for (let s = a + .4; s < b - .5; s += 1.2) this.box(s, s + .45, a1 + e * .06, a2 - e * .04, dp - .08, dp - .02, c, 'f'); this.box(a - .3, b + .3, a2, y1 + e + .1, 0, dp + .35, c, 'flrtb');
  }
  // baie simple posée devant un mur plein (fond de portique)
  fenetre(a, b, y0, y1, trim, frame, ah, r) { const h = { a, b, y0, y1, arch: ah }, W = this.W; this.W = { ...W, ax: W.ax + W.nx * .12, az: W.az + W.nz * .12 }; this.baie(h, { d: .1, trim, frame, sur: 1, wall: trim, n: 2, t: 1, r, sill: 0 }); this.W = W; }
  lierre(a, b, h, sd) { const n = Math.max(3, Math.round((b - a) / .9)), G = [hex('#4f8f3a'), hex('#5fa044'), hex('#3f7a34'), hex('#76ad4c')]; let up = [], dn = []; for (let i = 0; i <= n; i++) { const t = i / n, s = a + (b - a) * t; up.push([s, h * (.35 + .65 * hash(sd, i) * Math.sin(Math.PI * clamp(t * .9 + .05, 0, 1))), .04]); dn.push([s, -.2, .06]); } for (let i = 0; i < n; i++) { const m = [(up[i][0] + up[i + 1][0]) / 2, Math.min(up[i][1], up[i + 1][1]) * .55, .34], c = j => G[Math.floor(hash(sd, i, j) * 3.99)]; this.tri(up[i + 1], up[i], m, c(1), MAT.VERT); this.tri(up[i], dn[i], m, c(2), MAT.VERT); this.tri(dn[i], dn[i + 1], m, c(3), MAT.VERT); this.tri(dn[i + 1], up[i + 1], m, c(4), MAT.VERT); } }
  pack() { return { n: this.v, p: new Float32Array(this.p), nr: new Int8Array(this.n), c: new Uint8Array(this.c), k: new Uint8Array(this.k), i: new Uint32Array(this.i) }; }
}

// Fiche sans photo : la couleur vient du bâtiment, tout le reste du style
export function guess(W) { return WIN[W.st] || W.st === 5 ? { a: 0, b: W.L, wall: W.col, guess: 1 } : null; }

// Fiche mesurée sur photo → indices : couleur, nombre d'étages, rythme, arcades, balcons, volets. Rien d'autre n'est repris.
export function settle(p, W) {
  if (W.st === 23) return { a: p.a, b: p.b, wall: W.col, m: 1 }; // une église garde partout la même pierre
  const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }, o = { a: p.a, b: p.b, wall: nuance(tidy(p.wall), W.seed + Math.round(p.a * 3)), m: 1 }, H = W.eave, F = p.floors.filter(f => f.y1 < H + .2); if (p.q < .3 || !p.cols.length || !F.length) return o;
  const g = F.slice(1).map((f, i) => (f.y0 + f.y1 - F[i].y0 - F[i].y1) / 2), fh = g.length ? med(g) : 0; if (fh > 2.4 && fh < 5) o.nf = clamp(Math.round((H + .4) / fh), Math.max(1, W.F - 1), W.F + 2);
  const C = p.cols.map(c => c.c), e = C.slice(1).map((c, i) => c - C[i]); if (e.length) o.bay = clamp(med(e), 1.9, 4.6); o.larg = clamp(med(p.cols.map(c => c.w)), .75, 2.2); o.arch = F[0].arch > .62 ? 1 : 0; o.rail = F.filter(f => f.rail > .5).length / F.length; o.cont = F.some(f => f.rail > .5 && f.bal > .55) ? 1 : 0;
  const sh = F.reduce((a, f) => a + f.sh, 0) / F.length, fs = F.filter(f => f.shc && f.sh > .25); o.sh = 0; if (sh > .38 && fs.length) { const c = [0, 1, 2].map(i => med(fs.map(f => f.shc[i]))), m = Math.max(...c) - Math.min(...c), dw = Math.hypot(...c.map((v, i) => v - p.wall[i])); if (dw > 34) { o.sh = 1; o.shc = setL(sat(c, m > 14 ? 1.9 : 1.1), clamp(lum(c) * 1.05 + 18, 70, 228)); } }
  return o;
}

// W : mur complet (g : hauteur du trottoir en trois points, rue : donne sur une rue, prof : ligne haute) ; D : fiches ; shops : [{ s, w, y, h, c }] enseignes réelles
export function dress(g, W, D, shops, cc) {
  g.at(W); g.lite = W.lite; const H = W.eave, K = D[0]?.colo, Ka = K ? K.xs[0] - K.w : 0, Kb = K ? K.xs[K.xs.length - 1] + K.w : 0, gs = W.g || [0, 0, 0], sol = s => { const t = clamp(s / W.L, 0, 1) * 2; return t < 1 ? gs[0] + (gs[1] - gs[0]) * t : gs[1] + (gs[2] - gs[1]) * (t - 1); }, prof = W.prof || [[0, W.H], [W.L, W.H]], Ht = Math.max(H, Math.min(...prof.map(p => p[1])));
  for (const d of D) facade(d); if (K) g.colonnade(K, tidy(K.col), D[0].wall, H);

  function facade(d) {
    const sd = W.seed + (D.length > 1 ? Math.round(d.a * 7) : 0), rn = k => hash(sd, k, 23), wl = d.wall, Lw = lum(wl), L = d.b - d.a, a0 = d.a, b0 = d.b, rue = W.rue !== 0, lite = W.lite;
    if (W.st === 5) return rideau(d, rn); if (W.st === 23) return nef(d, rn);
    const T = d.T || WIN[W.st] || WIN[1]; let k = T.m; if (W.st === 18 && wl[0] > wl[1] * 1.28) k = MAT.BRIQUE; else if (k === MAT.CREPI && W.st === 1 && rn(31) < .22 && Lw > 150) k = MAT.TAILLE;
    const trim = T.blanc ? WHITE : k === MAT.BRIQUE || k === MAT.BANDES ? hex('#efe5d2') : k === MAT.MOELLON ? mixc(wl, hex('#d9cfbd'), .7) : T.pans ? BOIS[Math.floor(hash(sd, 77) * BOIS.length)] : k === MAT.BOIS || k === MAT.FAIENCE ? WHITE : k === MAT.TAILLE ? mixc(wl, WHITE, .38) : Lw > 178 && rn(6) < .6 ? mixc(wl, hex('#b39c7e'), .42) : mixc(wl, WHITE, .72);
    const pal = SHUT[cc] || SHUT[''], shutc = d.shc || pal[Math.floor(rn(5) * .999 * pal.length)], fr0 = rn(7), frame = T.frame === 'd' ? (fr0 < .6 ? DARK : WHITE) : T.frame === 'm' ? hex('#b9c0c2') : fr0 < .16 ? mixc(shutc, [30, 30, 30], .35) : WHITE, porteC = PORTE[Math.floor(rn(10) * .999 * PORTE.length)], pierre = k === MAT.TAILLE ? mixc(wl, [140, 126, 108], .18) : hex('#b9ab94').map((v, i) => v * .6 + wl[i] * .4);
    // étages
    const nf = Math.max(1, d.nf || W.F), mine = shops.filter(s => s.s >= a0 && s.s < b0), top = mine.length ? Math.max(...mine.map(s => s.y + s.h / 2 + .2)) : 0, seul = nf < 2 || H < 4.6, fh = H / nf; let gh = seul ? H : clamp(fh * (T.refend || T.base ? 1.2 : 1.04), 2.6, 4.7); if (top + .3 > gh && H - top > 2.2) gh = top + .3;
    const up = seul ? 0 : Math.max(0, Math.round((H - gh - .3) / Math.max(2.45, (H - gh) / Math.max(1, nf - 1)))), old = T.refend || T.base || T.coin, attic = old && up > 2 && rn(11) < .45, wt = Array.from({ length: up }, (_, j) => (old ? 1.12 - .26 * j / Math.max(1, up - 1) : 1) * (attic && j === up - 1 ? .8 : 1)), ws = wt.reduce((a, b) => a + b, 0) || 1, zone = H - gh - (T.cor === 3 ? .55 : T.cor === 2 ? .4 : .15);
    // travées : rythme propre au bâtiment
    const by = (d.bay || W.bay) * (d.bay ? 1 : .9 + .3 * rn(1)), n = L < 1.7 ? 0 : Math.max(1, Math.round((L - .5) / by)), bw = L / Math.max(1, n), sh = (d.sh ?? (T.shut && rn(4) < T.shut)) && !T.loggia ? 1 : 0, cols = []; let w0 = clamp(d.larg || T.w * by * (.86 + .3 * rn(3)), .75, Math.max(.75, bw - .75)); if (sh) w0 = Math.min(w0, Math.max(.75, (bw - .3) / 2.15)); if (L < 2.6) w0 = Math.min(w0, .9);
    const ry = rn(2); for (let i = 0; i < n; i++) { let c = a0 + bw * (i + .5), w = w0; if (n > 2 && n % 2 && ry < .3 && i === n >> 1 && !sh) w = Math.min(bw - .6, w * 1.45); else if (n > 3 && n % 2 === 0 && ry > .3 && ry < .5) c += (i % 2 ? -1 : 1) * Math.min(.32, (bw - w) * .2); else if (T.deux && hash(sd, i, 5) < .35) w = Math.max(.7, w * .55); cols.push({ c, w }); }
    // bow-window
    const bow = T.bow > rn(18) && L > 4.4 && rue && up > 0 ? (() => { const w = Math.min(3.1, L * .55), s = rn(19) < .5 ? a0 + .25 : b0 - w - .25; return [s, s + w]; })() : null, libre = (s0, s1) => !bow || s1 < bow[0] - .1 || s0 > bow[1] + .1;
    const O = (x = {}) => ({ d: T.d, trim, frame, sur: T.sur || 0, wall: wl, k, lite, t: T.frame === 'w', shutc, ...x }), rows = [], todo = [];
    // rez-de-chaussée
    const taken = K ? [[Ka - .5, Kb + .5]] : [], R0 = { y0: -1.2, y1: 0, H: [] }, trou = (a, b, y1, arch = 0) => { R0.H.push({ a, b, y0: -1.2, y1, arch }); taken.push([a, b]); }, libre0 = (a, b, m = .3) => a > a0 + .08 && b < b0 - .08 && libre(a, b) && !taken.some(([p, q]) => q > a - m && p < b + m);
    const devanture = (a, b, h, c, q, y) => { a = Math.max(a, a0 + .1); b = Math.min(b, b0 - .1); if (b - a < 1.3 || !libre0(a, b, 0)) return; const f = y ? clamp((h - y) * 2, .45, .9) : .6, aw = hash(q + sd, 6) < (cc === 'JP' ? .2 : .55), e = sol((a + b) / 2); trou(a, b, h - f); const opt = { r: hash(q + sd, 4), seed: q + sd, fas: f, awn: aw ? CLOTH[Math.floor(hash(q, sd, 7) * .999 * CLOTH.length)] : 0, stripe: hash(q, sd, 8) < .5 }; todo.push(() => { if (e > .4) { const w = g.W; g.W = { ...w, y0: w.y0 + e - .12 }; g.shop(a, b, h - e + .12, c, opt); g.W = w; } else g.shop(a, b, h, c, opt); }); };
    if (W.gt !== 2) {
      mine.sort((a, b) => a.s - b.s); mine.forEach((s, q) => { if (K && s.s > Ka && s.s < Kb) return; const pr = q ? (mine[q - 1].s + s.s) / 2 : a0, nx = q + 1 < mine.length ? (s.s + mine[q + 1].s) / 2 : b0, hw = Math.min(Math.max(s.w / 2 + .3, 1.7), s.s - pr - .12, nx - s.s - .12); if (hw < .75) return; const e = (d.ground || []).find(e => s.s >= e.a && s.s < e.b); devanture(s.s - hw, s.s + hw, s.y + s.h / 2 + .08, e && e.dw > 24 ? shopTint(e.c) : s.c || SHOPC[Math.floor(hash(s.s, sd) * .999 * SHOPC.length)], Math.round(s.s * 10), s.y); });
      if (!seul) for (const e of d.ground || []) if (e.dw > 26 && e.open > .45 && e.b - e.a < 14) { const m = Math.max(1, Math.round((e.b - e.a) / 5)), hh = Math.min(gh - .15, 3.7); if (hh > 2.6) for (let i = 0; i < m; i++) devanture(e.a + (e.b - e.a) * i / m + .12, e.a + (e.b - e.a) * (i + 1) / m - .12, hh, shopTint(e.c), Math.round(e.a * 10) + i); }
      const ht = Math.min(seul ? H - Math.min(.7, H * .16) : gh - .5, 3.6), pk = n ? Math.floor(rn(9) * .999 * n) : -1, coch = !seul && ht > 2.9 && L > 7 && T.coch > rn(14) && rue; let porte = 0;
      if (rue && n) for (let q = 0; q < n && !porte; q++) { const c = cols[(pk + q) % n], e = sol(c.c), w = coch ? Math.min(2.5, bw * .85) : Math.min(1.25, Math.max(1, w0)), h = coch ? Math.min(ht, 3.5) : Math.min(ht, 2.75), ar = coch || T.arch && rn(20) < .4 ? Math.min(w / 2, h * .3) : 0; if (h - e < 1.95 || !libre0(c.c - w / 2, c.c + w / 2)) continue; porte = 1; trou(c.c - w / 2, c.c + w / 2, h, ar); todo.push(() => { const v = g.W; g.W = { ...v, y0: v.y0 + e }; g.porte(c.c - w / 2, c.c + w / 2, h - e, T.d, porteC, O({ arch: ar, sur: T.sur || 1, r: 90 })); g.W = v; }); }
      if (rue && T.garage > rn(15) && L > 6.5 && ht > 2.1 && !mine.length) { const w = 2.5, h = Math.min(ht, 2.3), s = rn(21) < .5 ? a0 + .7 : b0 - .7 - w; if (sol(s + w / 2) < .5 && libre0(s, s + w)) { trou(s, s + w, h); todo.push(() => g.garage(s, s + w, h, .3, rn(22) < .5 ? WHITE : mixc(porteC, WHITE, .25), O({ sur: 0 }))); } }
      cols.forEach((c, i) => { const s0 = c.c - c.w / 2, s1 = c.c + c.w / 2, e = sol(c.c), y1 = Math.min(ht, seul ? H - .45 : 3.1), y0 = Math.max(Math.min(T.refend || T.deux ? .9 : 1.05, y1 - 1.15), e + .7); if (y1 - y0 < .7 || !libre0(s0, s1, sh ? c.w * .4 : .3)) return; const ar = T.refend || T.arch && rn(20) < .4 ? Math.min(c.w * .5, (y1 - y0) * .32) : 0, h = { a: s0, b: s1, y0, y1, arch: ar }; R0.H.push(h); taken.push([s0, s1]); todo.push(() => g.baie(h, O({ sur: T.refend ? 0 : T.sur || 0, shut: sh && rn(23) < .7 && !ar, n: c.w > 1.75 ? 3 : 2, r: Math.floor(hash(sd + i, 99) * 255), fleur: T.fleur > hash(sd, i, 91) ? sd + i : 0 }))); });
    }
    R0.H.sort((a, b) => a.a - b.a); R0.y1 = R0.H.length ? Math.max(...R0.H.map(h => h.y1)) : 0; if (R0.H.length) rows.push(R0);
    // étages courants
    let y = gh; const noble = T.arch && rn(12) < .35 || d.arch, seg = T.arch && rn(13) < .55, rail = d.m && d.rail !== undefined ? d.rail > .45 : T.rail && rn(24) < T.rail, cont = d.m ? d.cont : T.refend || rn(25) < .4, iron = rn(26) < .82 ? IRON : mixc(shutc, IRON, .5), band = [];
    for (let j = 0; j < up; j++) {
      const h = zone * wt[j] / ws, last = attic && j === up - 1, fw = !last && (T.sill < .2 || rail && (T.refend || j === 0 || j < up - 1)), y0 = y + (last ? h * .34 : fw ? .1 : Math.min(T.sill, h * .34)), y1 = Math.min(y + h - Math.min(T.head, h * .2), y0 + (last ? 1.15 : 2.65)); band.push(y); const row = { y0, y1, H: [] }, ct = fw && cont && !T.loggia && n > 1 && (T.refend ? j === 1 && up > 2 || j === up - 1 && up > 3 && !attic : j === 0);
      if (y1 - y0 > .6) cols.forEach((c, i) => {
        const w = last ? c.w * .8 : c.w, s0 = c.c - w / 2, s1 = c.c + w / 2; if (s0 < a0 + .12 || s1 > b0 - .12 || !libre(s0, s1) || K && s1 > Ka && s0 < Kb && y0 < Math.max(K.y1 + 1.8, H - 6.5)) return; const ar = last ? 0 : j === 0 && noble ? w * .5 : seg ? w * .15 : 0, r = Math.floor(hash(sd + i * 3.1, j * 1.7) * 255), h1 = { a: s0, b: s1, y0, y1, arch: Math.min(ar, (y1 - y0) * .45) }; row.H.push(h1);
        const fl = !fw && T.fleur > hash(sd + i, j, 92) ? r + 1 : 0, sv = sh && !last && !ct && !(ar > w * .3); todo.push(() => { g.baie(h1, O({ sill: fw ? 0 : 1, shut: sv, n: w > 1.75 ? 3 : 2, r, fleur: fl, fronton: T.sur === 3 && old && !lite && j === 0 && rn(27) < .5 ? (i % 2 ? 1 : 2) : 0 }));
          if (T.loggia) g.balcony(s0 - .2, s1 + .2, y0 - .04, 1.15, mixc(wl, GREY, .25), iron, rn(8) < .6 ? mixc(wl, rn(28) < .4 ? CLOTH[Math.floor(rn(29) * 7.99)] : WHITE, .5) : 0); else if (fw && !ct) { if (T.refend || rn(30) < .5) g.railing(s0 - .05, s1 + .05, y0, .16, iron, false, .9); else g.balcony(s0 - .3, s1 + .3, y0 - .04, .5, trim, iron); }
          if (T.slab && !lite && hash(i + sd, j) < T.clim) g.box(s0 + .1, s0 + .85, y0 - .66, y0 - .14, 0, .34, hex('#ecebe4'), 'flrtb'); });
      });
      if (ct && row.H.length) { const s0 = Math.max(a0 + .12, row.H[0].a - .5), s1 = Math.min(b0 - .12, row.H[row.H.length - 1].b + .5); todo.push(() => { g.balcony(s0, s1, y0 - .04, T.refend ? .75 : .85, trim, iron); if (!lite) for (const h of row.H) for (const s of [h.a - .25, h.b + .1]) g.box(s, s + .15, y0 - .62, y0 - .2, 0, .5, trim, 'flr'); }); }
      if (row.H.length) rows.push(row); y += h;
    }
    // murs percés : le rez-de-chaussée peut avoir sa propre matière
    const base = !seul && (T.refend || T.base && k !== MAT.TAILLE && rn(32) < .5 || T.pans), kg = base ? MAT.TAILLE : k, cg = base ? T.pans ? mixc(wl, hex('#c2b299'), .75) : k === MAT.TAILLE ? wl.map(v => v * .95) : pierre.map(v => Math.min(235, v * 1.1)) : wl;
    if (!seul) { g.perce(a0, b0, -1.2, gh, rows.filter(r => r === R0), cg, kg); g.perce(a0, b0, gh, Ht, rows.filter(r => r !== R0), wl, k, 1); } else g.perce(a0, b0, -1.2, Ht, rows, wl, k, 1);
    todo.forEach(f => f());
    // pignon au-dessus de l'égout
    for (let i = 1; i < prof.length; i++) { const [s0, p0] = prof[i - 1], [s1, p1] = prof[i]; if (s1 <= a0 + .01 || s0 >= b0 - .01 || Math.max(p0, p1) < Ht + .05) continue; const at = s => p0 + (p1 - p0) * (s - s0) / (s1 - s0), u = Math.max(s0, a0), v = Math.min(s1, b0); g.q4([[v, Ht, 0], [u, Ht, 0], [u, at(u), 0], [v, at(v), 0]], [W.nx, 0, W.nz], wl, k); if (p1 > p0 && p1 > Ht + 2.6 && s1 < b0 - .6) { const w = .42; g.fenetre(s1 - w, s1 + w, Ht + .5, Ht + 1.6, trim, frame, 0, 40); } }
    if (!rue && lite) return corniche();
    // reliefs
    const lib = []; { let s = a0; for (const [p, q] of taken.slice().sort((x, y) => x[0] - y[0])) { if (p > s) lib.push([s, p]); s = Math.max(s, q); } if (s < b0) lib.push([s, b0]); } const bas = Math.min(.55, gh * .2); if (k !== MAT.BOIS || T.perron) for (const [p, q] of R0.H.filter(h => h.y0 < 0).map(h => [h.a, h.b]).reduce((A, [x, z]) => A.flatMap(([p, q]) => z <= p || x >= q ? [[p, q]] : [[p, x], [z, q]].filter(([u, v]) => v - u > .15)), [[a0, b0]])) g.box(p, q, -1.2, bas, 0, .07, pierre.map(v => v * .86), 'flrt', kg === MAT.TAILLE ? MAT.TAILLE : 0);
    if (!seul && (T.sur || T.cor) && T.cor !== 5 && !T.blanc) { g.box(a0, b0, gh - .08, gh + .1, 0, .13, trim, 'ftb'); if (old && T.sur === 3) band.slice(1).forEach(y => g.box(a0, b0, y - .05, y + .06, 0, .06, trim, 'ftb')); }
    if (T.coin > rn(17) && L > 4) for (const s of [a0, b0 - .55]) g.box(s, s + .55, -1, H - .2, 0, .06, mixc(trim, pierre, .45), 'flr', MAT.TAILLE);
    if (T.pil > rn(16) && n > 2 && up > 0 && bw - w0 > 1.05) for (let i = 0; i <= n; i++) { const s = clamp(a0 + bw * i, a0 + .24, b0 - .24); if (!libre(s - .2, s + .2) || K && s > Ka && s < Kb) continue; g.box(s - .2, s + .2, gh + .1, H - .6, 0, .12, trim, 'flr'); g.box(s - .27, s + .27, H - .6, H - .35, 0, .2, trim, 'flrb'); g.box(s - .27, s + .27, gh + .1, gh + .42, 0, .18, trim, 'flrt'); }
    if (T.pans && !seul) pans(); if (bow) bowWindow(); corniche(); extras();

    function corniche() {
      const ho = Ht > H + .1 ? Ht : H, c = trim; if (T.cor === 1) { g.box(a0, b0, ho - .3, ho - .06, 0, .18, c, 'ftb'); g.box(a0, b0, ho - .06, ho + .1, 0, .38, c, 'ftb'); }
      else if (T.cor === 2 || T.cor === 3) { const o = T.cor === 3 ? .62 : .48; g.box(a0, b0, ho - .62, ho - .34, 0, .12, c, 'ftb'); g.box(a0, b0, ho - .1, ho + .12, 0, o, c, 'ftb'); g.box(a0, b0, ho - .34, ho - .1, 0, o * .42, c, 'fb'); if (!lite) for (let s = a0 + .35; s < b0 - .2; s += .8) g.box(s, s + .18, ho - .32, ho - .1, o * .4, o * .9, c, 'flrb'); }
      else if (T.cor === 4) { const t = hex('#c47a52'); for (let i = 0; i < 3; i++) g.box(a0, b0, ho - .3 + i * .12, ho - .19 + i * .12, 0, .16 + i * .16, i % 2 ? mixc(t, WHITE, .5) : t, 'ftb'); }
      else if (T.cor === 5 && Ht <= H + .1 && prof.every(p => p[1] < Ht + .1)) { const c2 = k === MAT.BOIS ? WHITE : WOOD; g.box(a0, b0, H - .12, H + .05, 0, .55, c2, 'ftb'); if (!lite) for (let s = a0 + .3; s < b0 - .2; s += .9) g.box(s, s + .12, H - .3, H - .12, 0, .48, c2, 'flrb'); }
      else if (T.cor === 6) g.box(a0, b0, ho - .16, ho + .03, 0, .09, mixc(wl, rn(33) < .5 ? DARK : WHITE, .7), 'ftb');
    }
    function pans() { // pans de bois
      const o = .05, B = BOIS[Math.floor(hash(sd, 77) * BOIS.length)], v = (x, y0, y1, w = .15) => g.box(x - w / 2, x + w / 2, y0, y1, 0, o, B, lite ? 'f' : 'flr'), hz = (y, h = .2) => g.box(a0, b0, y, y + h, 0, o + .03, B, 'ftb'); hz(gh + .05, .24); band.slice(1).forEach(y => hz(y - .1)); hz(H - .3);
      const Y = [...band, H - .2]; for (let j = 0; j < up; j++) { v(a0 + .1, Y[j], Y[j + 1]); v(b0 - .1, Y[j], Y[j + 1]); for (let i = 0; i < n; i++) { const c = cols[i], l = i ? (cols[i - 1].c + c.c) / 2 : 0, q = c.w / 2 + .2; v(c.c - q, Y[j], Y[j + 1]); v(c.c + q, Y[j], Y[j + 1]); if (l) { v(l, Y[j], Y[j + 1]); const s0 = cols[i - 1].c + cols[i - 1].w / 2 + .28, s1 = c.c - q - .08; if (s1 - s0 > .7 && hash(sd, i, j) < .75) for (const [p, r] of hash(sd, i, j + 40) < .4 ? [[s0, s1], [s1, s0]] : [[p0(i, j) ? s0 : s1, p0(i, j) ? s1 : s0]]) { const w = .1, y0 = Y[j] + .2, y1 = Y[j + 1] - .15, A = [[p + w, y0, o], [p - w, y0, o], [r - w, y1, o], [r + w, y1, o]]; g.q4(A, [W.nx, 0, W.nz], B); } } } }
      function p0(i, j) { return hash(sd, i, j + 60) < .5; }
    }
    function bowWindow() {
      const [s0, s1] = bow, o = .95, e = .75, P = [[s0, 0], [s0 + e, o], [s1 - e, o], [s1, 0]], w0 = g.W, ht = H - (rn(35) < .5 ? .1 : zone * wt[up - 1] / ws + .3), pt = ([s, q]) => [w0.ax + w0.tx * s + w0.nx * q, w0.az + w0.tz * s + w0.nz * q], Y = [Math.max(0, gh - 1.2), ...band]; if (ht < gh + 1) return;
      for (let i = 0; i < 3; i++) { const A = pt(P[i]), B = pt(P[i + 1]), l = Math.hypot(B[0] - A[0], B[1] - A[1]), tx = (B[0] - A[0]) / l, tz = (B[1] - A[1]) / l; g.at({ ...w0, ax: A[0], az: A[1], tx, tz, nx: tz, nz: -tx, L: l }); const m = i === 1 ? .22 : .16, R = [], win = []; const add = (y, h) => { if (y + h > ht + .1) return; const q = { a: m, b: l - m, y0: y + Math.min(.8, h * .3), y1: y + h - .5 }; if (q.y1 - q.y0 < .7) return; R.push({ y0: q.y0, y1: q.y1, H: [q] }); win.push(q); }; add(0, gh); band.forEach((y, j) => add(y, zone * wt[j] / ws)); g.perce(0, l, -1.2, ht, R, wl, k); win.forEach((q, j) => g.baie(q, O({ d: .1, sur: 0, sill: 1, trim: WHITE, frame: WHITE, n: i === 1 ? 2 : 1, r: Math.floor(hash(sd + i, j) * 255) }))); g.box(0, l, ht - .25, ht + .1, 0, .16, WHITE, 'ftb'); band.forEach(y => { if (y < ht - 1) g.box(0, l, y - .1, y + .08, 0, .08, WHITE, 'ftb'); }); }
      g.at(w0); g.q4([[s1, ht + .1, 0], [s1 - e, ht + .1, o], [s0 + e, ht + .1, o], [s0, ht + .1, 0]], [0, 1, 0], mixc(wl, [90, 90, 96], .6));
    }
    function extras() {
      if (T.cor !== 6 && rue && L > 4) { const s = b0 - .2; g.box(s - .06, s + .06, 0, H - .1, .02, .14, rn(36) < .5 ? hex('#8f9698') : mixc(wl, [90, 90, 90], .4), lite ? 'fl' : 'flr', MAT.METAL); } // descente de gouttière
      if (!rue || lite && rn(38) > .7) return; if ((W.st === 8 || W.st === 14 || W.st === 1 || W.st === 11) && rn(37) < (W.st === 1 || W.st === 11 ? .05 : .16) && L > 5 && !mine.length) { const s = rn(39) < .5 ? a0 : b0 - L * .4; g.lierre(s, s + L * .4, Math.min(H * .85, 9), sd); }
      if (T.blade && mine.length + (W.gt === 1) && H > 6) for (let q = 0; q < 2; q++) if (hash(sd, q, 51) < T.blade) { const s = q ? a0 + .3 : b0 - .5, c = CLOTH[Math.floor(hash(sd, q, 52) * 7.99)], y0 = 3.4 + hash(sd, q) * 1.2, h = Math.min(H - y0 - .3, 3 + hash(q, sd) * 4); if (h > 1.5) { g.box(s, s + .2, y0, y0 + h, .15, 1.05, c, 'f'); for (const f of ['l', 'r']) g.box(s, s + .2, y0, y0 + h, .15, 1.05, c, f, MAT.ENSEIGNE); } }
      if (W.st === 6 && (cc === 'US' || cc === 'CA') && up > 2 && n > 1 && rn(40) < .55) secours();
      if (T.porche > rn(41) && L > 6 && !mine.length && gh > 2.4) { const s0 = a0 + .4, s1 = b0 - .4, y = Math.min(gh - .25, 2.75), o = 1.9; g.box(s0, s1, -.6, .3, .1, o, hex('#a8a29a'), 'flrt'); g.box(s0 - .15, s1 + .15, y, y + .22, 0, o + .15, WHITE, 'flrb'); g.q4([[s1 + .2, y + .22, o + .2], [s0 - .2, y + .22, o + .2], [s0 - .2, y + .85, 0], [s1 + .2, y + .85, 0]], [W.nx * .3, .95, W.nz * .3], hex('#6b625c'), MAT.LAMES); const m = Math.max(2, Math.round((s1 - s0) / 2.6)); for (let i = 0; i <= m; i++) { const x = s0 + .1 + (s1 - s0 - .2) * i / m; g.box(x - .07, x + .07, .3, y, o - .2, o - .06, WHITE, 'flr'); } }
      if (T.perron && !mine.length) { const h = R0.H.find(h => h.y0 < 0); if (h) for (let i = 0; i < 3; i++) g.box(h.a - .15, h.b + .15, -.5, .42 - i * .15, .1, .5 + i * .3, hex('#b9b0a4'), 'flrt'); }
    }
    function secours() { // escaliers de secours new-yorkais
      const i = Math.floor(rn(42) * .999 * n), c = cols[i], s0 = Math.max(a0 + .2, c.c - 1.9), s1 = Math.min(b0 - .2, c.c + 1.9), I = rn(43) < .5 ? IRON : hex('#5b3027'), F = [W.nx, 0, W.nz]; band.forEach((y, j) => { const f = y + .2; g.box(s0, s1, f - .08, f, 0, 1.05, I, 'flrtb', MAT.METAL); g.railing(s0, s1, f, 1.05, I, true, .9); if (j + 1 < band.length) { const y2 = band[j + 1] + .12, p = j % 2 ? s1 - .4 : s0 + .4, q = j % 2 ? s0 + .9 : s1 - .9; for (const o of [.45, .95]) g.q4([[p + .06, f, o], [p - .06, f, o], [q - .06, y2, o], [q + .06, y2, o]], F, I, MAT.METAL); const N = 9; for (let t = 1; t < N; t++) { const x = p + (q - p) * t / N, yy = f + (y2 - f) * t / N; g.q4([[x + .12, yy, .95], [x - .12, yy, .95], [x - .12, yy, .45], [x + .12, yy, .45]], [0, 1, 0], I, MAT.METAL); } } });
    }
  }
  function nef(d, rn) { // église : contreforts, hautes baies, portail et rosace sous le pignon
    const wl = d.wall, L = d.b - d.a, a0 = d.a, k = lum(wl) < 140 && wl[0] - wl[2] > 40 ? MAT.BRIQUE : MAT.TAILLE, trim = mixc(wl, WHITE, .35), n = L < 5 ? L > 2.6 ? 1 : 0 : Math.max(1, Math.round(L / 5.4)), bw = L / Math.max(1, n), hi = Math.max(...prof.map(p => p[1])), pic = prof.reduce((a, b) => b[1] > a[1] ? b : a), face = W.rue && L > 6 && L < 34 && hi > H + 2.5 && pic[0] > L * .25 && pic[0] < L * .75, R = { y0: 0, y1: 0, H: [] }, haut = [], todo = [], F = [W.nx, 0, W.nz];
    const verre = h => () => { g.baie(h, { d: .5, trim, frame: hex('#4a4540'), sur: 1, wall: wl, n: h.b - h.a > 1.3 ? 3 : 2, r: Math.floor(rn(h.a | 0) * 255), sill: 1 }); g.front(h.a + .1, h.b - .1, h.y0 + .1, h.y1 - h.arch, -.47, [255, 255, 255], MAT.VITRAIL, Math.floor(rn(h.a | 0) * 255)); };
    if (face) { const m = pic[0], w = clamp(L * .16, 1.8, 3.6), y = Math.min(H * .7, w * 1.9); R.H.push({ a: m - w / 2, b: m + w / 2, y0: -1.2, y1: y, arch: w / 2 }); todo.push(() => { const h = { a: m - w / 2, b: m + w / 2, y0: 0, y1: y, arch: w / 2 }; g.porte(h.a, h.b, y, .7, hex('#7a3f2a'), { trim, frame: WOOD, sur: 3, wall: wl, arch: w / 2, d: .52, r: 40 }); const r = Math.min(L * .14, (hi - y) * .26, 3.2), cy = Math.min(y + r + 1.6, hi - r * 1.7), N = 14; if (r > .8) { const v = g.v; g.vtx(m, cy, .06, ...F, [255, 255, 255], MAT.VITRAIL, 90, 128, 128); for (let i = 0; i <= N; i++) { const t = i / N * 6.2832; g.vtx(m + Math.cos(t) * r, cy + Math.sin(t) * r, .06, ...F, [255, 255, 255], MAT.VITRAIL, 90, 128 + Math.cos(t) * 120, 128 + Math.sin(t) * 120); } for (let i = 0; i < N; i++) g.i.push(v, v + 1 + i, v + 2 + i); for (let i = 0; i < N; i++) { const t = i / N * 6.2832, u = (i + 1) / N * 6.2832, p = (q, e, o) => [m + Math.cos(q) * e, cy + Math.sin(q) * e, o]; g.q4([p(t, r, .2), p(t, r * 1.18, .2), p(u, r * 1.18, .2), p(u, r, .2)], F, trim); g.q4([p(t, r, .05), p(t, r, .2), p(u, r, .2), p(u, r, .05)], [-W.tx * Math.cos(t), -Math.sin(t), -W.tz * Math.cos(t)], mixc(trim, [0, 0, 0], .25)); } } }); }
    else if (H > 4) for (let i = 0; i < n; i++) { const c = a0 + bw * (i + .5), w = clamp(bw * .3, .7, 1.9), y0 = Math.max(1.6, Math.min(8, H * .26)), nr = H > 17 ? Math.max(1, Math.floor((H - y0 - 1) / (w * 5 + 3.4))) : 1; for (let q = 0; q < nr; q++) { const yb = y0 + q * (H - y0 - .6) / nr, y1 = nr > 1 ? yb + w * 5 : Math.min(H * .84, y0 + w * 5); if (y1 - yb < 1.2) continue; const h = { a: c - w / 2, b: c + w / 2, y0: yb, y1, arch: w / 2 }, Q = q ? (haut[q] ||= { y0: yb, y1, H: [] }) : R; Q.H.push(h); todo.push(verre(h)); } }
    R.y0 = R.H.length ? Math.min(...R.H.map(h => h.y0)) : 0; R.y1 = R.H.length ? Math.max(...R.H.map(h => h.y1)) : 0; g.perce(a0, d.b, -1.2, Ht, R.H.length ? [R, ...haut.filter(Boolean)] : [], wl, k, 1); todo.forEach(f => f());
    for (let i = 1; i < prof.length; i++) { const [s0, p0] = prof[i - 1], [s1, p1] = prof[i]; if (Math.max(p0, p1) > Ht + .02) g.q4([[s1, Ht, 0], [s0, Ht, 0], [s0, p0, 0], [s1, p1, 0]], F, wl, k); }
    if (n > 1 || face) for (let i = 0; i <= n; i++) { if (face && i && i < n) continue; const s = clamp(a0 + bw * i, a0 + .45, d.b - .45), o = 1.1, y = H * .74, c = mixc(wl, trim, .3); g.box(s - .42, s + .42, -1.2, y, 0, o, c, 'flr', k); g.q4([[s + .42, y, o], [s - .42, y, o], [s - .42, y + 1.4, 0], [s + .42, y + 1.4, 0]], [W.nx * .8, .6, W.nz * .8], trim); for (const [x, e] of [[s + .42, 1], [s - .42, -1]]) g.tri(...(e > 0 ? [[x, y, 0], [x, y, o], [x, y + 1.4, 0]] : [[x, y, o], [x, y, 0], [x, y + 1.4, 0]]), c); g.box(s - .5, s + .5, y * .5, y * .5 + .16, 0, o + .1, trim, 'flrt'); }
    g.box(a0, d.b, -1.2, .7, 0, .12, mixc(wl, [90, 84, 78], .3), 'ft', k); g.box(a0, d.b, H - .4, H - .1, 0, .22, trim, 'ftb');
  }
  function rideau(d, rn) { // immeuble de verre : montants et nez de dalle en saillie
    const nf = Math.max(1, W.F), fh = H / nf, n = Math.max(1, Math.round(W.L / (W.bay * .5))), c = rn(3) < .4 ? DARK : rn(3) < .7 ? hex('#c9d0d3') : mixc(W.col, WHITE, .4), o = rn(4) < .5 ? .3 : .14; g.front(0, W.L, -1.2, Ht, 0, mixc(W.col, WHITE, .1), 0); for (let j = 0; j < nf; j++) { const y = j * fh; g.front(.06, W.L - .06, y + (j ? .55 : .1), y + fh - .12, .03, GLASS, MAT.GLASS, Math.floor(hash(W.seed, j) * 255)); g.box(0, W.L, y + fh - .14, y + fh + .06, 0, o * .7, c, 'ftb', MAT.METAL); } const st = W.lite ? 2 : 1; for (let i = 0; i <= n; i += st) { const x = clamp(W.L * i / n, .06, W.L - .06); g.box(x - .05, x + .05, -.5, Ht, 0, o, c, 'flr', MAT.METAL); }
  }
}
export { hex, lum };
