// Bâtiments : volumes, toits, corniches, balcons et cheminées à partir des emprises réelles.
// Le style est déduit du pays, du type, de la hauteur et du voisinage (mitoyen = ancien, isolé = récent…).
import { earcut } from '../vendor/data.js';
import { hash, clamp } from './geo.js';
import { area } from './tiles.js';

export const S = { HAUSS: 0, CLASSIC: 1, RENDER: 2, BALCONY: 3, PANEL: 4, GLASS: 5, BRICK: 6, METAL: 7, HOUSE: 8, SIDING: 9, BLANK: 10, STONE: 11, ASIA: 12, TRIM: 13, RUBBLE: 14, TIMBER: 15, FLEMISH: 16, MEDIT: 17, VICTOR: 18, NORDIC: 19, AZULEJO: 20, TOULOUSE: 21, CUBE: 22, NEF: 23 };
export const G = { HOME: 0, SHOP: 1, NONE: 2 };
export const RK = { SLATE: 0, TILE: 1, ZINC: 2, FLAT: 3, CONCRETE: 4, SHINGLE: 5, BRICK: 6 };

const NAMED = { white: '#f2efe8', black: '#2b2b2d', grey: '#8d8d8d', gray: '#8d8d8d', red: '#9c4a3a', brown: '#7a5a41', beige: '#d9c9a8', yellow: '#dcc27a', green: '#5f7d5c', blue: '#5d7c9c', orange: '#c9804a', silver: '#b7bcc0', cream: '#e8dfc4', tan: '#c8ad85', maroon: '#6d3230', pink: '#d8a9a0', sandstone: '#c9b189', darkgray: '#5a5a5c', lightgray: '#c4c4c2' };
export function rgb(c) {
  if (!c) return null; c = NAMED[c.toLowerCase()] || c;
  if (c[0] === '#' && c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  return /^#[0-9a-f]{6}/i.test(c) ? [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)] : null;
}
const P = s => s.split(' ').map(h => rgb('#' + h));
const PAL = {
  gres: P('d3a08c cb947f d9ab98'), // grès rose des Vosges
  stone: P('ddd5c4 d5ccb9 e4ddce d9d0bd cfc5b2 e0d8c8'),
  cream: P('e8d3a8 ecdfc4 d9b98c f0e6d2 e3c39a d2c4ae ead9c0 dcaf92 efe3bf cfd2c6'),
  warm: P('e8b878 e0975f efcf8c d9835c f0c477 dd7f62 f2dfb4 cf7a55 eed39a e9a48a f4e8cf'),
  latin: P('e8b04a d9674f 5fa8a0 e58f7a 7fb069 f2d16b c96f8f 6f9fc9 f0e2c0 e07b3f'), nord: P('b5423a d99a3e e8d9a8 5f7f96 c96a45 7d8f6a efe6d2 a83c36 d8b25a'), victor: P('e6c7b5 b9cfc9 efe0b0 c9bcd6 a9c2d6 f0e9dc dba79a bcd0a6 8fa9b8'), rose: P('cf8468 d99578 c4775c dba284 e0b090'), moellon: P('c9bda6 b8ab96 d3c4a4 aca495 c2b08f'), granit: P('b3aea6 a39f99 c2bbae 989590'), cube: P('f6f3ec faf7f0 f2eee6 f4ead8'), faience: P('6f93bd 5f8fa0 7fa88f c9a75f 8f9fc4 b98f9f f0e6d6'), rougeN: P('a4513f b0604a 98483a bb7157 a85a48'),
  pastel: P('f0d99a e3b98a bfd2b4 e8bfae b9cbd8 f2e8cc e09f7f ecd08f dcc6c0 a9c4b8'),
  modern: P('e9e6df dcd8cf f0eee9 cfcac0 d9d4c8 c2beb6 e4dcd0 b9b4ab'),
  brick: P('8f5442 9a5e48 7f4a3b a56b50 8a5a49 95614e'),
  brickNY: P('7e4738 8f5a45 a47a5d 6f4338 b39a80 9b8a78'),
  siding: P('e8e6e0 c9d2d6 dcd6c4 b7c0b4 a9b4bd d9cdb6 8d9aa3 c4a58a'),
  concrete: P('b9b6ae a9a69f c7c3ba 9f9c96 d0ccc3'),
  glass: P('5e7482 6b7f88 4d6270 7a8a90 56707a'),
  metal: P('b4b8ba 8f979c c7c9c8 a3a097 6f7f8a d3d2cc'),
  asia: P('d9d4c9 c4bbac b2a898 e3dfd6 9c9084 cdc7bd a88f7a'),
  tuileN: P('8a6350 7c5848 97705a 866457'), briqueN: P('b57a64 a96f5c c08b74 9f6655 bd9379 c9a68c'),
  slate: P('4a4f58 545963 42474f 5a5f68'), tile: P('a5593c b26a48 98503a bd7a55 a8684b'), zinc: P('8b939a 7d868e 979ea4'),
  flat: P('8f8d88 7f7d79 a3a09a 6e6d6a b0ada6'), shingle: P('5b5550 6a625a 4c4a49 77695c'),
};
const pick = (a, s) => a[Math.floor(s * 0.9999 * a.length)];
const BRICKS = new Set(['GB', 'IE', 'NL', 'BE', 'DK']), WARM = new Set(['IT', 'ES', 'PT', 'GR', 'HR', 'MT', 'MA', 'TN', 'DZ', 'MX', 'CU', 'CO', 'BR', 'AR', 'PE', 'CL', 'MC', 'AD']);
const ASIA = new Set(['JP', 'KR', 'TW', 'HK', 'CN', 'VN', 'TH', 'PH', 'ID', 'MY', 'SG', 'IN']), NAM = new Set(['US', 'CA', 'AU', 'NZ']);
const TILEROOF = new Set(['IT', 'ES', 'PT', 'GR', 'HR', 'DE', 'AT', 'CZ', 'PL', 'HU', 'SI', 'SK', 'RO', 'BG', 'RS', 'NL', 'MX', 'TR', 'MC', 'AD', 'CH', 'DK', 'AU']);

export class Geo {
  constructor() { this.p = []; this.n = []; this.uv = []; this.w = []; this.c = []; this.i = []; this.v = 0; }
  vert(x, y, z, nx, ny, nz, u, v, w, c, s) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v); this.w.push(w[0], w[1], w[2], w[3]); this.c.push(c[0], c[1], c[2], s); return this.v++; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  pack(ox, oz) {
    const n = this.v, pos = new Float32Array(n * 3), nr = new Int8Array(n * 4), P0 = this.p, N0 = this.n;
    for (let i = 0; i < n; i++) { pos[i * 3] = P0[i * 3] - ox; pos[i * 3 + 1] = P0[i * 3 + 1]; pos[i * 3 + 2] = P0[i * 3 + 2] - oz; for (let k = 0; k < 3; k++) nr[i * 4 + k] = Math.round(N0[i * 3 + k] * 127); }
    return { n, pos, nr, uv: new Float32Array(this.uv), w: new Float32Array(this.w), c: new Uint8Array(this.c), i: n > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i) };
  }
}

export class EdgeGrid {
  constructor(cell = 20) { this.c = cell; this.m = new Map(); }
  k(i, j) { return i * 1048576 + j; }
  add(ax, az, bx, bz, ref) {
    const c = this.c, e = [ax, az, bx, bz, ref];
    const i0 = Math.floor(Math.min(ax, bx) / c), i1 = Math.floor(Math.max(ax, bx) / c), j0 = Math.floor(Math.min(az, bz) / c), j1 = Math.floor(Math.max(az, bz) / c);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = this.k(i, j); let l = this.m.get(k); if (!l) this.m.set(k, l = []); l.push(e); }
  }
  near(x, z, r, fn) {
    const c = this.c, i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c), j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = this.m.get(this.k(i, j)); if (l) for (const e of l) fn(e); }
  }
}
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9, t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return [Math.hypot(ax + dx * t - px, az + dz * t - pz), t];
}

// Couleur de crépi : plus franche et un peu plus sombre, le soleil du jeu fait le reste
const punch = (c, j = 0) => { const l = c[0] * .3 + c[1] * .59 + c[2] * .11, k = l > 150 ? 1.25 : 1.08; return c.map(v => clamp(Math.round((l + (v - l) * k) * .93 + j), 12, 240)); };
// Prépare tous les bâtiments d'une tuile : mitoyenneté, hauteur, style, couleurs.
const SACRE = /church|cathedral|chapel|basilica|abbey|monastery/, NOMS = /cath[eé]dral|basili|[eé]glise|\bchurch\b|kathedrale|m[uü]nster\b|\bduomo\b/i;
const eglise = b => { const c = b.cls || b.par?.cls || ''; return SACRE.test(c) || !c && NOMS.test((b.par || b).name); };
// Une tour ou un clocher dessinés à part, collés à une église, en prennent la pierre
function rattache(list) {
  const E = list.filter(b => eglise(b) && b.A > 60); if (!E.length) return;
  for (const b of list) {
    if (b.cls || b.par?.cls || b.corps || b.A > 420 || eglise(b)) continue; const h = b.height || b.par?.height || 0, tour = h / Math.sqrt(b.A) > 1.7 && h > 12 || /\btour\b|clocher|campanil|tower|\bturm\b|torre/i.test((b.par || b).name); if (!tour && !(b.part && !b.par?.name)) continue;
    let C = null; for (const e of E) { if (e.bb[0] > b.bb[2] + 1.6 || e.bb[2] < b.bb[0] - 1.6 || e.bb[1] > b.bb[3] + 1.6 || e.bb[3] < b.bb[1] - 1.6) continue; if (inside(e.ring, b.cx, b.cz)) { C = e; break; } for (const [x, z] of b.ring) for (let i = 0; i < e.ring.length && !C; i++) { const p = e.ring[i], q = e.ring[(i + 1) % e.ring.length]; if (segDist(x, z, p[0], p[1], q[0], q[1])[0] < 1.6) C = e; } if (C) break; }
    if (C) b.par = C.par || C;
  }
}
export function prepare(list, cc, lat, lon = 0) {
  rattache(list);
  const west = NAM.has(cc) && lon < -104 && lon > -170;
  const grid = new EdgeGrid();
  list.forEach((b, bi) => { const r = b.ring; for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length]; grid.add(a[0], a[1], c[0], c[1], bi); } });
  // statistiques locales : hauteur et toiture des bâtiments renseignés autour
  const cell = new Map(), ck = (x, z) => Math.floor(x / 70) * 1048576 + Math.floor(z / 70), all = { f: 0, n: 0, roof: {}, mat: {} };
  for (const b of list) if (!b.part && !b.corps) {
    const k = ck(b.cx, b.cz); let c = cell.get(k); if (!c) cell.set(k, c = { f: 0, n: 0, roof: {} });
    if (b.floors > 1 && b.A > 40) { c.f += b.floors; c.n++; all.f += b.floors; all.n++; }
    if (b.roof) { c.roof[b.roof] = (c.roof[b.roof] || 0) + 1; }
    if (b.roofMat) all.mat[b.roofMat] = (all.mat[b.roofMat] || 0) + 1;
  }
  const near = (b, fn) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const c = cell.get(ck(b.cx + i * 70, b.cz + j * 70)); if (c) fn(c); } };
  const slateVsTile = (all.mat.slate || 0) - (all.mat.roof_tiles || 0);
  const tileRoof = TILEROOF.has(cc) || WARM.has(cc) || (cc === 'FR' && (Math.abs(slateVsTile) > 6 ? slateVsTile < 0 : lat < 46.3));
  const paris = cc === 'FR' && lat > 48.78 && lat < 48.94, old = paris && Math.hypot((lat - 48.862) * 111, (lon - 2.338) * 73) < 3.6; // vieux Paris : presque tout est haussmannien ou plus ancien

  for (let bi = 0; bi < list.length; bi++) {
    const b = list[bi], r = b.ring;
    b.party = []; let pl = 0, per = 0, pdx = 0, pdz = 0;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], q = r[(i + 1) % r.length], dx = q[0] - a[0], dz = q[1] - a[1], l = Math.hypot(dx, dz) || 1e-6, nx = dz / l, nz = -dx / l;
      let hit = 0;
      if (l > 0.8) for (const t of [0.2, 0.5, 0.8]) {
        const px = a[0] + dx * t, pz = a[1] + dz * t; let ok = 0;
        grid.near(px, pz, 1, e => {
          if (ok || e[4] === bi || list[e[4]].corps) return; const ex = e[2] - e[0], ez = e[3] - e[1], el = Math.hypot(ex, ez) || 1;
          if (Math.abs((ex * dx + ez * dz) / (el * l)) > 0.9 && segDist(px, pz, e[0], e[1], e[2], e[3])[0] < 0.75) ok = 1;
        });
        hit += ok;
      }
      if (b.hors?.length && hit < 2 && [.2, .5, .8].filter(t => b.hors.some(o => o.ring.some((p, k) => { const e = o.ring[(k + 1) % o.ring.length], ex = e[0] - p[0], ez = e[1] - p[1]; return Math.abs((ex * dx + ez * dz) / ((Math.hypot(ex, ez) || 1) * l)) > .9 && segDist(a[0] + dx * t, a[1] + dz * t, p[0], p[1], e[0], e[1])[0] < .75; }))).length > 1) hit = 2;
      b.party.push(hit >= 2); per += l;
      if (hit >= 2) { pl += l; const sg = Math.sign(pdx * dx + pdz * dz) || 1; pdx += dx * sg; pdz += dz * sg; }
    }
    b.att = pl / per; b.per = per; b.pdir = pl > 5 ? [pdx, pdz] : null;
    if (!b.part && !b.corps && b.A > 60) { const q = cell.get(ck(b.cx, b.cz)); q.t = (q.t || 0) + 1; if (b.att > .12) q.m = (q.m || 0) + 1; } // part de mitoyens : reconnaît les centres anciens
  }
  // caractère régional
  const FRr = cc === 'FR' ? lon > 6.95 && lat > 47.4 && lat < 49.1 ? 'als' : lat > 50.05 ? 'nord' : lat > 48.6 && lat < 50.05 && lon > -1.2 && lon < 1.6 ? 'norm' : lon < -1.95 && lat > 47.2 ? 'bzh' : lat > 43.1 && lat < 44.35 && lon > .6 && lon < 2.5 ? 'tls' : lat < 44.7 && lon > 3.1 || lat < 43.2 && lon > 2.4 ? 'sud' : lon > 5.7 && lat > 44.4 && lat < 46.6 ? 'alpes' : lat > 45.5 && lat < 46.1 && lon > 4.5 && lon < 5.2 ? 'lyon' : lat < 45.6 ? 'so' : 'cent' : '';
  const GER = ['DE', 'AT', 'CZ', 'PL', 'HU', 'SK', 'CH', 'SI', 'RO'].includes(cc), NOR = ['SE', 'NO', 'FI', 'EE', 'LV', 'IS'].includes(cc), LAT = ['MX', 'CU', 'CO', 'BR', 'PE', 'EC', 'GT', 'BO', 'VE', 'CR', 'PA', 'DO'].includes(cc), SEC = ['MA', 'TN', 'DZ', 'EG', 'LY', 'JO', 'IL', 'PS', 'SA', 'AE', 'OM', 'QA', 'IR', 'IQ', 'SY', 'LB'].includes(cc), SUD = ['IT', 'ES', 'HR', 'MT', 'MC', 'AD', 'GR', 'CY', 'AL', 'ME'].includes(cc), VIC = west && lat > 37.6 && lat < 37.95 && lon < -122.3;
  // style local d'un immeuble ou d'une maison ancienne ; att = part de murs mitoyens
  const local = (s, coeur, home, est) => {
    if (FRr === 'als') return s < (coeur ? .5 : .28) ? S.TIMBER : 0; if (FRr === 'nord') return s < .8 ? S.FLEMISH : 0; if (FRr === 'norm') return coeur ? s < .4 ? S.TIMBER : s < .5 ? S.TOULOUSE : 0 : s < .05 ? S.TIMBER : s < .46 ? S.TOULOUSE : 0; /* Rouen : colombages au centre, brique dans les faubourgs */ if (FRr === 'bzh') return s < .5 ? S.RUBBLE : s < .58 ? S.TIMBER : 0; if (FRr === 'tls') return s < .68 ? S.TOULOUSE : 0; if (FRr === 'sud') return s < .78 ? S.MEDIT : s < .88 ? S.RUBBLE : 0; if (FRr === 'alpes') return s < .4 ? S.RUBBLE : 0; if (FRr === 'so') return home && s < .4 ? S.RUBBLE : 0; if (FRr === 'cent') return s < (home ? .3 : .08) ? S.RUBBLE : 0;
    if (cc === 'GR' || cc === 'CY') return est < 3.6 && s < .8 ? S.CUBE : S.MEDIT; if (SUD || LAT) return s < .86 ? S.MEDIT : 0; if (cc === 'PT') return s < .38 ? S.AZULEJO : S.MEDIT; if (SEC) return s < .8 ? S.CUBE : S.RENDER; if (cc === 'NL' || cc === 'BE' || cc === 'DK' || cc === 'LU') return s < .86 ? S.FLEMISH : 0; if (cc === 'GB' || cc === 'IE') return s < .6 ? S.VICTOR : s < .8 ? S.BRICK : S.STONE; if (GER) return s < (coeur ? .34 : .16) ? S.TIMBER : 0; if (NOR) return s < .75 ? S.NORDIC : 0; if (VIC) return s < .72 ? S.VICTOR : 0; return 0;
  };
  for (let bi = 0; bi < list.length; bi++) {
    const b = list[bi], r = b.ring, P = b.par || b, s = P.seed, s2 = hash(P.cx * 3, P.cz * 11, 5), c = b.cls || P.cls, att = b.att; if (b.par) b.mon ||= P.mon;
    let mi = 0, mt = 0; near(b, q => { mi += q.m || 0; mt += q.t || 0; }); const coeur = mt > 9 && mi / mt > .66;
    const home = /house|detached|bungalow|terrace|semidetached|villa|cabin|farm/.test(c), small = /garage|shed|outbuilding|hut|carport|greenhouse|kiosk|toilets|roof|shelter|service|garages/.test(c) || b.sub === 'outbuilding' || (!c && b.A < 38 && !b.floors && !b.height);
    const dense = (() => { let f = 0, n = 0; if (!c && b.A > 1800 && !b.floors) near(b, q => { f += q.f; n += q.n; }); return n > 4 && f / n > 3.4 ? f / n : 0; })();
    const big = /industrial|warehouse|hangar|supermarket|factory|manufacture|sports|stadium/.test(c) || b.sub === 'industrial' || (!c && b.A > 1800 && !b.floors && !dense);
    const church = eglise(b), arene = /amphith[eé][aâ]t|colosseo|colosseum|coliseum|colis[eé]e|ar[eè]nes? (de|d')|arena di verona/i.test(b.name || P.name) && b.A > 900, civic = /school|university|college|public|civic|government|hospital|museum|library|train_station|townhall|theatre|courthouse/.test(c) || b.sub === 'civic' || b.sub === 'education';
    const office = /office|commercial|bank|hotel|retail/.test(c) || b.sub === 'commercial';
    b.church = church; b.small = small && !arene; b.arene = arene; if (b.mon && b.height && !b.floors && b.A > 700 && b.height < 17 && Math.abs(b.height * 10 - Math.round(b.height * 10)) > 1e-3) b.height = 0; // hauteur estimée par satellite, trop basse pour un monument
    if (!b.part && !b.plain && b.height > 0 && b.height < 2.2) b.height = 0;
    let fl = b.floors, style, col, roof = b.roof, fh;
    if (!fl && !b.height) {
      let f = 0, n = 0; near(b, q => { f += q.f; n += q.n; });
      const loc = n >= 3 ? f / n : all.n > 30 ? all.f / all.n : 0;
      if (small || b.part) fl = 1; else if (home) fl = att > 0.25 && loc ? clamp(Math.round(loc * 0.7 + s - 0.5), 1, 4) : s < 0.35 ? 1 : 2;
      else if (big) fl = 1; else if (church) fl = 4; else if (/theatre|courthouse/.test(c)) fl = 4; else if (civic) fl = 3;
      else if (c || att > 0.2) fl = clamp(Math.round((loc || (att > 0.25 ? 3 : 2)) + s * 1.6 - 0.8), 1, 12);
      else fl = b.A < 220 ? (s < 0.4 ? 1 : 2) : clamp(Math.round(loc || 3), 1, 8);
    }
    const est = fl || b.height / 3.2;
    // style
    if (b.plain) style = S.BLANK;
    else if (small) style = /garage|garages|shed|hangar/.test(c) ? S.BLANK : S.RENDER;
    else if (big) style = S.METAL;
    else if (arene) style = S.BLANK; else if (church) style = S.NEF; else if (b.mon && est < 12) style = S.STONE;
    else if (b.mat === 'glass' || est > 18 && (NAM.has(cc) ? s < 0.55 : s < 0.35)) style = S.GLASS;
    else if (b.mat === 'brick') style = S.BRICK;
    else if (est > 11) style = NAM.has(cc) ? (s < 0.5 ? S.BRICK : S.PANEL) : s < 0.5 ? S.PANEL : S.BALCONY;
    else if (ASIA.has(cc)) style = est > 6 ? (s < 0.4 ? S.GLASS : S.PANEL) : S.ASIA;
    else if (west && !office && est < 7) style = s < .5 || home ? S.SIDING : S.RENDER;
    else if (NAM.has(cc)) style = home || (!c && att < 0.15 && b.A < 300) ? S.SIDING : office && s < 0.35 ? S.GLASS : S.BRICK;
    else if (BRICKS.has(cc)) style = office && est > 4 && s < 0.4 ? S.GLASS : civic ? S.STONE : S.BRICK;
    else if (old && est >= 2.5 && est < 9) style = s < .72 ? S.HAUSS : s < .88 ? S.CLASSIC : s < .96 ? S.STONE : S.BALCONY;
    else if (coeur && !civic && est >= 2.4 && est <= 7.4) style = s < .74 ? S.CLASSIC : s < .92 ? S.STONE : S.BALCONY;
    else if (home) style = att > 0.25 ? S.CLASSIC : S.HOUSE;
    else if (civic) style = att > 0.1 || s < 0.4 ? S.STONE : S.RENDER;
    else if (office && att < 0.15) style = est > 3 && s < 0.6 ? S.GLASS : S.RENDER;
    else if (paris && est >= 4) style = att > 0.12 ? (s < 0.8 ? S.HAUSS : s < 0.9 ? S.CLASSIC : S.BALCONY) : s < 0.5 ? S.BALCONY : S.PANEL;
    else if (dense) style = s < .6 ? S.STONE : S.CLASSIC;
    else if (att > 0.18) style = est > 7 ? S.BALCONY : s < 0.86 ? S.CLASSIC : S.RENDER;
    else if (est < 2.6 && b.A < 350) style = S.HOUSE;
    else style = est > 3.5 && s < 0.7 ? S.BALCONY : S.RENDER;
    { const vieux = (style === S.CLASSIC || style === S.HOUSE || style === S.STONE && !civic && !b.mon && !church || style === S.BRICK && !NAM.has(cc) || style === S.SIDING && VIC || (SUD || LAT || SEC || cc === 'PT') && (style === S.RENDER || style === S.BALCONY && est < 6)) && !small && !b.mat && !b.part && est < 8.5; if (vieux) style = local(hash(b.cx, b.cz, 31), coeur, home || att < .15, est) || style; }
    fh = { [S.HAUSS]: 3.35, [S.CLASSIC]: 3.25, [S.RENDER]: 2.9, [S.BALCONY]: 2.85, [S.PANEL]: 2.85, [S.GLASS]: 3.7, [S.BRICK]: 3.2, [S.METAL]: 7, [S.HOUSE]: 2.75, [S.SIDING]: 2.8, [S.BLANK]: 2.7, [S.STONE]: 4, [S.ASIA]: 2.95 }[style] || 3;
    // toit
    const RS = { half_hipped: 'hipped', side_hipped: 'hipped', gambrel: 'gabled', saltbox: 'gabled', double_saltbox: 'gabled', sawtooth: 'flat', round: 'gabled', onion: 'dome', spherical: 'dome', cone: 'pyramidal', butterfly: 'flat', quadruple_saltbox: 'hipped' };
    roof = RS[roof] || roof;
    if (!roof) {
      if (style === S.HAUSS) roof = 'mansard';
      else if (b.part || big || style === S.GLASS || style === S.PANEL || (ASIA.has(cc) && s < 0.8) || est > 8) roof = 'flat';
      else if (church) roof = 'gabled';
      else if (small) roof = c === 'roof' || b.A > 60 ? 'flat' : 'gabled';
      else if (style === S.BRICK && NAM.has(cc) || west && est > 1.6 && s2 < .75) roof = 'flat';
      else if (style === S.HOUSE || style === S.SIDING || home) roof = s2 < 0.62 ? 'gabled' : 'hipped';
      else if (style === S.CUBE) roof = 'flat'; else if (style >= S.RUBBLE && style !== S.CUBE) roof = b.A > 900 ? 'hipped' : style === S.VICTOR && VIC && s2 < .4 ? 'flat' : 'gabled';
      else if (style === S.CLASSIC || style === S.BRICK || style === S.STONE) {
        const cnt = {}; near(b, q => { for (const k in q.roof) cnt[k] = (cnt[k] || 0) + q.roof[k]; });
        const fl2 = cnt.flat || 0, pi = (cnt.gabled || 0) + (cnt.hipped || 0) + (cnt.mansard || 0);
        roof = fl2 + pi > 4 && s2 < fl2 / (fl2 + pi) * 0.8 ? 'flat' : b.A > 900 ? 'hipped' : 'gabled';
      } else roof = 'flat';
    }
    b.roof = roof;
    const mats = { roof_tiles: RK.TILE, tile: RK.TILE, tiles: RK.TILE, slate: RK.SLATE, metal: RK.ZINC, zinc: RK.ZINC, copper: RK.ZINC, concrete: RK.CONCRETE, tar_paper: RK.FLAT, gravel: RK.FLAT, eternit: RK.SLATE, asphalt: RK.SHINGLE };
    b.rk = mats[b.roofMat] ?? (roof === 'flat' ? RK.FLAT : style === S.HAUSS ? RK.ZINC : NAM.has(cc) && cc !== 'AU' ? RK.SHINGLE : big ? RK.ZINC : tileRoof || style === S.MEDIT || style === S.TOULOUSE && cc === 'FR' && lat < 46 || style === S.TIMBER && (FRr !== 'norm' || s2 < .3) || style === S.FLEMISH ? RK.TILE : RK.SLATE);
    b.rcol = rgb(b.roofCol) || pick([PAL.slate, PAL.tile, PAL.zinc, PAL.flat, PAL.concrete, PAL.shingle, PAL.brick][b.rk], s2); if (FRr === 'norm' && b.rk === RK.TILE && !b.roofCol) b.rcol = pick(PAL.tuileN, s2 * 7 % 1);
    { const m = Math.max(...b.rcol); if (m < 62) b.rcol = b.rcol.map(v => v + 62 - m); }
    if (b.roofMat === 'copper') b.rcol = [106, 158, 140];
    // couleur de façade
    col = arene ? [214, 192, 152] : rgb(b.col) || (b.mat === 'brick' ? pick(PAL.brick, s2) : b.mat === 'concrete' ? pick(PAL.concrete, s2) : null) || pick(
      style === S.RUBBLE ? (FRr === 'bzh' ? PAL.granit : PAL.moellon) : style === S.TIMBER ? (FRr === 'norm' ? PAL.cream : PAL.pastel) : style === S.FLEMISH ? PAL.rougeN : style === S.MEDIT ? (LAT ? PAL.latin : PAL.warm) : style === S.VICTOR ? (VIC ? PAL.victor : PAL.brick) : style === S.NORDIC ? PAL.nord : style === S.AZULEJO ? PAL.faience : style === S.TOULOUSE ? (FRr === 'norm' ? PAL.briqueN : PAL.rose) : style === S.CUBE ? (SEC ? PAL.moellon : PAL.cube) : FRr === 'lyon' && style === S.CLASSIC ? PAL.warm : style === S.NEF && (FRr === 'als' || cc === 'DE' && lon < 9.5 && lat < 50.5) ? PAL.gres : style === S.NEF && FRr === 'tls' ? PAL.rose : style === S.NEF && (cc === 'NL' || cc === 'DK' || cc === 'PL') ? PAL.brick : style === S.HAUSS || style === S.STONE || style === S.NEF || old ? PAL.stone : style === S.BRICK ? (NAM.has(cc) ? PAL.brickNY : PAL.brick) : style === S.GLASS ? PAL.glass : style === S.METAL ? PAL.metal : style === S.SIDING ? PAL.siding
        : style === S.PANEL ? PAL.concrete : west && style === S.RENDER ? (s < .75 ? PAL.pastel : PAL.warm) : style === S.ASIA ? PAL.asia : WARM.has(cc) ? PAL.warm : ['DE', 'AT', 'CZ', 'PL', 'HU', 'SK', 'CH', 'SE', 'NO', 'FI', 'RU', 'UA', 'EE', 'LV', 'LT'].includes(cc) ? PAL.pastel
          : style === S.CLASSIC || style === S.HOUSE ? PAL.cream : PAL.modern, s2);
    const j = (hash(P.cx, P.cz, 9) - 0.5) * 14; if (WARM.has(cc) && !rgb(b.col) && (style === S.BALCONY || style === S.PANEL)) col = col.map((v, i) => v * .5 + [236, 226, 208][i] * .5); /* immeubles modernes : teintes plus sages */ b.col3 = punch(col, j);
    b.style = style;
    // axe du faîtage : parallèle à la rue pour les mitoyens, sinon le grand côté
    let best = null;
    const dirs = b.pdir ? [[-b.pdir[1], b.pdir[0]]] : r.map((a, i) => { const q = r[(i + 1) % r.length]; return [q[0] - a[0], q[1] - a[1]]; });
    for (const d of dirs) {
      const l = Math.hypot(d[0], d[1]); if (l < 1.5 && dirs.length > 1) continue; const ux = d[0] / (l || 1), uz = d[1] / (l || 1);
      let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9;
      for (const q of r) { const u = q[0] * ux + q[1] * uz, v = -q[0] * uz + q[1] * ux; a0 = Math.min(a0, u); a1 = Math.max(a1, u); c0 = Math.min(c0, v); c1 = Math.max(c1, v); }
      const A = (a1 - a0) * (c1 - c0); if (!best || A < best.A) best = { A, ux, uz, a0, a1, c0, c1 };
    }
    best ||= { A: b.A, ux: 1, uz: 0, a0: b.bb[0], a1: b.bb[2], c0: b.bb[1], c1: b.bb[3] };
    if (!b.pdir && (best.a1 - best.a0 < best.c1 - best.c0) !== b.across) best = { A: best.A, ux: -best.uz, uz: best.ux, a0: best.c0, a1: best.c1, c0: -best.a1, c1: -best.a0 };
    b.ax = best; b.rect = b.A / best.A;
    const hw = (best.c1 - best.c0) / 2; let rh = b.roofH;
    if (!rh) rh = roof === 'flat' ? 0 : roof === 'mansard' ? 3.4 : roof === 'skillion' ? clamp(hw * 0.35, 0.6, 3) : roof === 'dome' ? hw : roof === 'pyramidal' ? clamp(hw * (b.part ? 1.4 : 0.7), 1, 14)
      : clamp(hw * (church ? 1.3 : b.rk === RK.TILE ? 0.5 : b.rk === RK.ZINC ? 0.3 : 0.85), 0.6, church ? 9 : est < 2.6 ? 4.2 : 5);
    let H = b.height || b.minH + fl * fh + rh + (b.church ? 0 : 0.3);
    if (b.part && !b.height) H = Math.max(H, b.minH + 2.5);
    rh = Math.min(rh, (H - b.minH) * (roof === 'pyramidal' || roof === 'dome' ? 1 : 0.62));
    b.eave = H - rh; b.rh = rh; b.H = H; b.fh = fh;
    b.fl = Math.max(1, Math.round((b.eave) / fh)); if (b.floors && !b.minH) b.fl = Math.max(1, b.floors);
    if (style === S.METAL || church) b.fl = 1;
  }
  return grid;
}

const cutHalf = (r, nx, nz, c) => {           // garde nx*x+nz*z >= c
  const o = [];
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], da = a[0] * nx + a[1] * nz - c, db = b[0] * nx + b[1] * nz - c;
    if (da >= 0) o.push(a); if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return o;
};
export function inset(r, d) {                 // rentre un anneau d'aire positive de d mètres ; les petits côtés qui disparaissent se referment en un point
  const n = r.length, o = [];
  for (let i = 0; i < n; i++) {
    const a = r[(i + n - 1) % n], b = r[i], c = r[(i + 1) % n];
    let x1 = b[0] - a[0], z1 = b[1] - a[1], x2 = c[0] - b[0], z2 = c[1] - b[1]; const l1 = Math.hypot(x1, z1), l2 = Math.hypot(x2, z2); x1 /= l1; z1 /= l1; x2 /= l2; z2 /= l2;
    let mx = -z1 - z2, mz = x1 + x2; const m = Math.hypot(mx, mz); if (m < 0.3) return null; mx /= m; mz /= m;
    const k = Math.min(d * 2.6, d / Math.max(0.3, mx * -z1 + mz * x1));
    o.push([b[0] + mx * k, b[1] + mz * k]);
  }
  const back = i => { const a = r[i], b = r[(i + 1) % n], c = o[i], e = o[(i + 1) % n]; return (b[0] - a[0]) * (e[0] - c[0]) + (b[1] - a[1]) * (e[1] - c[1]); };
  let shut = 0; for (let i = 0; i < n; i++) if (back(i) <= 0.02) { const a = r[i], b = r[(i + 1) % n], c = o[i], e = o[(i + 1) % n]; if (++shut > n - 4 || Math.hypot(b[0] - a[0], b[1] - a[1]) > d * 2) return null; o[i] = o[(i + 1) % n] = [(c[0] + e[0]) / 2, (c[1] + e[1]) / 2]; }
  if (shut) { for (let i = 0; i < n; i++) if (back(i) < -0.02 || !inside(r, o[i][0], o[i][1])) return null; }
  const A = area(o); return A > 1 && A < area(r) ? o : null;
}

export function buildBuildings(list, dem, lod, shops) {
  const wall = new Geo(), roof = new Geo(), rail = new Geo(), edges = [], fac = [], blds = [];
  const W = [0, 0, 0, 0];
  for (const b of list) {
    if (b.corps && !b.lid && !b.libre) continue;
    const r = b.ring, n = r.length; if (lod && b.A < 25) continue; if (blds.length) blds[blds.length - 1] = wall.v; const bi = blds.length / 2; blds.push(wall.v, wall.v);
    let y0 = 1e9, ym = -1e9; for (const q of r) { const h = dem.h(q[0], q[1]); y0 = Math.min(y0, h); ym = Math.max(ym, h); }
    b.y = y0; const base = b.minH > 0 ? y0 + b.minH : y0 - 1.2, eave = y0 + b.eave, s = (b.church && b.par || b).seed, sd = Math.floor(s * 255);
    const { ux, uz, a0, a1, c0, c1 } = b.ax, vc = (c0 + c1) / 2, hw = Math.max(0.5, (c1 - c0) / 2), uc = (a0 + a1) / 2, hl = Math.max(0.5, (a1 - a0) / 2);
    let type = b.roof, rh = b.rh, ins = null, flat = 0; const lib = b.libre, lid = !lib && b.lid;
    if (!lid && (type === 'gabled' && (b.rect < 0.74 || b.holes.length) || type === 'hipped' && (b.rect < 0.8 || b.holes.length || hl < hw * 1.02 && b.rect < 0.8))) type = 'inset';
    if (type === 'mansard') { ins = inset(r, 1.3) || inset(r, 0.7); if (!ins) type = 'flat'; }
    const comble = b.rk === RK.SLATE && !b.part && !b.church && !b.mon && b.fl >= 3 && (b.style === S.CLASSIC || b.style === S.STONE || b.style === S.HAUSS); // immeubles anciens sous ardoise : grands combles raides, lucarnes, souches de brique
    if (type === 'inset' && lid) { for (const d of [lid.D, lid.D * .7, lid.D * .45, .7]) if ((ins = inset(r, d))) break; if (!ins) type = 'flat'; }
    else if (type === 'inset') { for (const d of comble ? [4.2, 3.2, 2.2, 1.5] : [3.4, 2.4, 1.5]) if ((ins = inset(r, d))) { rh = comble ? Math.min(d * 1.2, 4.6) : Math.min(rh, d * (b.rk === RK.TILE ? 0.55 : 0.85)); break; } if (!ins) type = 'flat'; }
    if ((type === 'pyramidal' || type === 'dome') && b.rect < 0.55) type = 'flat';
    if (!['flat', 'gabled', 'hipped', 'pyramidal', 'dome', 'skillion', 'mansard', 'inset', 'libre'].includes(type)) type = 'flat';
    if (type === 'flat') flat = lod || b.part ? 0 : 0.45;
    const U = q => q[0] * ux + q[1] * uz, V = q => -q[0] * uz + q[1] * ux;
    let hz = null;
    if (type === 'gabled') hz = q => eave + rh * clamp(1 - Math.abs(V(q) - vc) / hw, 0, 1);
    else if (type === 'skillion') {
      let dx = -uz, dz = ux; if (lid && b.dirL) [dx, dz] = b.dirL; else if (b.roofDir !== undefined) { const a = +b.roofDir * Math.PI / 180; if (isFinite(a)) { dx = -Math.sin(a); dz = Math.cos(a); } }
      let m0 = 1e9, m1 = -1e9; for (const q of r) { const v = q[0] * dx + q[1] * dz; m0 = Math.min(m0, v); m1 = Math.max(m1, v); } hz = q => eave + rh * ((q[0] * dx + q[1] * dz) - m0) / Math.max(1, m1 - m0);
    }
    // murs
    const ring = (rg, party, hole, ri = 0) => {
      const m = rg.length;
      for (let i = 0; i < m; i++) {
        const a = rg[i], q = rg[(i + 1) % m], dx = q[0] - a[0], dz = q[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.12 || b.corps && party?.[i]) continue;
        const nx = dz / L, nz = -dx / L, blank = party?.[i] || b.church && L < 3;
        const sh = !lod && !hole && shops?.get(b)?.has(i), g = b.minH > 0 ? G.NONE : sh ? G.SHOP : G.HOME;
        W[0] = L; W[1] = b.eave; W[2] = b.fl; W[3] = b.arene ? S.BLANK + 160 : blank ? S.BLANK + (b.church && b.H > 14 ? 4 : g) * 32 : b.style + g * 32; // 4 : mur d'église ouvragé
        const w = W.slice(), top = eave + (type === 'flat' ? flat : 0);
        // points hauts : suit la pente du toit sur les pignons
        const tops = [[0, hz ? hz(a) : top]]; // t le long de a→q
        if (type === 'gabled') { const va = V(a) - vc, vq = V(q) - vc; if (va * vq < -0.01) { const t = va / (va - vq); tops.push([t, eave + rh]); } }
        tops.push([1, hz ? hz(q) : top]); if (lib) { tops.length = 0; for (const [t, h] of lib.edge[ri][i]) tops.push([t, y0 + h]); }
        const v0 = wall.v, r0 = rail.v, id = [], c = b.col3, bv = b.minH > 0 ? b.minH : -1.2;
        for (const [t, y] of tops) { const x = a[0] + dx * t, z = a[1] + dz * t, u = L * (1 - t); id.push([wall.vert(x, base, z, nx, 0, nz, u, bv, w, c, sd), wall.vert(x, y, z, nx, 0, nz, u, y - y0, w, c, sd)]); }
        for (let k = 0; k + 1 < id.length; k++) wall.quad(id[k + 1][0], id[k][0], id[k][1], id[k + 1][1]);
        const v1 = wall.v;
        if (!lod && !hole) {
          if (b.minH <= 0.5) edges.push(a[0], a[1], q[0], q[1]);
          if (!blank && L > 2.2) details(b, a, q, L, nx, nz, dx / L, dz / L, y0, eave, sh);
          if (!party?.[i] && L > 0.9 && b.minH <= 0.5 && b.H > 2.4) fac.push(a[0], a[1], q[0], q[1], y0, Math.max(...tops.map(t => t[1])) - y0, v0, v1, wall.v, r0, rail.v, bi);
        }
        if (flat && L > 0.5) { // acrotère : face intérieure
          const w2 = [L, 1, 1, S.TRIM + 64], k = 0.25;
          const A1 = [a[0] - nx * k, a[1] - nz * k], B1 = [q[0] - nx * k, q[1] - nz * k];
          wall.quad(wall.vert(A1[0], eave, A1[1], -nx, 0, -nz, 0, 0, w2, c, sd), wall.vert(B1[0], eave, B1[1], -nx, 0, -nz, L, 0, w2, c, sd), wall.vert(B1[0], top, B1[1], -nx, 0, -nz, L, .4, w2, c, sd), wall.vert(A1[0], top, A1[1], -nx, 0, -nz, 0, .4, w2, c, sd));
          wall.quad(wall.vert(q[0], top, q[1], 0, 1, 0, 0, 0, w2, c, sd), wall.vert(a[0], top, a[1], 0, 1, 0, L, 0, w2, c, sd), wall.vert(A1[0], top, A1[1], 0, 1, 0, L, .2, w2, c, sd), wall.vert(B1[0], top, B1[1], 0, 1, 0, 0, .2, w2, c, sd));
        }
      }
    };
    ring(r, b.party, false); b.holes.forEach((h, i) => ring(h, null, true, i + 1));
    // toits
    const rw = [b.rk, b.cx, b.cz, 1], rc = b.rcol;
    const face = (pts, hf, nrm, uvf, holes) => {
      if (pts.length < 3) return; const fl = [], hi = []; for (const q of pts) fl.push(q[0], q[1]);
      if (holes) for (const h of holes) { hi.push(fl.length / 2); for (const q of h) fl.push(q[0], q[1]); }
      const t = earcut(fl, hi), id = []; for (let i = 0; i < fl.length; i += 2) { const q = [fl[i], fl[i + 1]], uv = uvf(q); id.push(roof.vert(q[0], hf(q), q[1], nrm[0], nrm[1], nrm[2], uv[0], uv[1], rw, rc, sd)); }
      for (let i = 0; i < t.length; i += 3) {
        const [p, q, s3] = [t[i], t[i + 1], t[i + 2]], cr = (fl[q * 2] - fl[p * 2]) * (fl[s3 * 2 + 1] - fl[p * 2 + 1]) - (fl[s3 * 2] - fl[p * 2]) * (fl[q * 2 + 1] - fl[p * 2 + 1]);
        cr < 0 ? roof.i.push(id[p], id[q], id[s3]) : roof.i.push(id[p], id[s3], id[q]);
      }
    };
    const slopeN = (dx, dz, k) => { const l = 1 / Math.hypot(k, 1); return [dx * k * l, l, dz * k * l]; };  // (dx,dz) = sens de la descente
    const vx = -uz, vz = ux, planeUV = (dx, dz, k) => { const m = Math.hypot(1, k); return q => [q[0] * -dz + q[1] * dx, -(q[0] * dx + q[1] * dz) * m]; };
    const strip = (o, i2, ya, yb) => { // bandeau incliné entre deux anneaux
      for (let i = 0; i < o.length; i++) {
        const j = (i + 1) % o.length, a = o[i], q = o[j], c = i2[i], d = i2[j], L = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, nx = (q[1] - a[1]) / L, nz = -(q[0] - a[0]) / L;
        const run = Math.abs((c[0] - a[0]) * nx + (c[1] - a[1]) * nz) || 0.01, N = slopeN(nx, nz, (yb - ya) / run), sl = Math.hypot(run, yb - ya);
        const tx = (q[0] - a[0]) / L, tz = (q[1] - a[1]) / L, u = p => (p[0] - a[0]) * -tx + (p[1] - a[1]) * -tz;
        roof.quad(roof.vert(q[0], ya, q[1], ...N, u(q), 0, rw, rc, sd), roof.vert(a[0], ya, a[1], ...N, 0, 0, rw, rc, sd), roof.vert(c[0], yb, c[1], ...N, u(c), sl, rw, rc, sd), roof.vert(d[0], yb, d[1], ...N, u(d), sl, rw, rc, sd));
      }
    };
    const FL = q => [q[0], q[1]];
    if (type === 'libre') for (const t of lib.T) { // facettes du relevé ; les pans raides (tours, pignons) sont en pierre
      const [p, q, s3] = [t[0], t[2], t[1]].map(k => lib.P[k]), e = [q[0] - p[0], q[2] - p[2], q[1] - p[1]], f = [s3[0] - p[0], s3[2] - p[2], s3[1] - p[1]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n) || 1, N = n.map(v => v / l), dh = Math.max(p[2], q[2], s3[2]) - Math.min(p[2], q[2], s3[2]), raide = b.church || b.mon ? N[1] < .4 : N[1] < .22 && dh > 2.6, h = Math.hypot(N[0], N[2]) || 1, tx = -N[2] / h, tz = N[0] / h, G = raide ? wall : roof, wv = raide ? [9, 9, 1, S.BLANK + 96] : rw, m = 1 / Math.max(.3, h);
      const id = [p, q, s3].map(k => G.vert(k[0], y0 + k[2], k[1], ...N, k[0] * tx + k[1] * tz, raide ? k[2] : N[1] > .985 ? k[1] : k[2] * m, wv, raide ? b.col3 : rc, sd)); G.i.push(...id);
    }
    else if (type === 'flat') { face(r, () => eave, [0, 1, 0], FL, b.holes); }
    else if (type === 'gabled') {
      const k = rh / hw;
      face(cutHalf(r, vx, vz, vc), hz, slopeN(vx, vz, k), planeUV(vx, vz, k)); face(cutHalf(r, -vx, -vz, -vc), hz, slopeN(-vx, -vz, k), planeUV(-vx, -vz, k));
    } else if (type === 'skillion') { const e = 1, dx = (hz([1, 0]) - hz([0, 0])) / e, dz = (hz([0, 1]) - hz([0, 0])) / e, k = Math.hypot(dx, dz) || 1e-6; face(r, hz, slopeN(-dx / k, -dz / k, k), planeUV(-dx / k, -dz / k, k)); }
    else if (type === 'hipped') {
      const hh = Math.min(hw, hl), k = rh / hh, hf = q => eave + k * clamp(Math.min(hw - Math.abs(V(q) - vc), hl - Math.abs(U(q) - uc)), 0, hh);
      for (const sg of [1, -1]) {
        // grands pans : hw - sg*v <= hl ± u
        let p = cutHalf(r, vx * sg, vz * sg, vc * sg);
        p = cutHalf(p, vx * sg - ux, vz * sg - uz, vc * sg - uc + hw - hl); p = cutHalf(p, vx * sg + ux, vz * sg + uz, vc * sg + uc + hw - hl);
        face(p, hf, slopeN(vx * sg, vz * sg, k), planeUV(vx * sg, vz * sg, k));
        p = cutHalf(r, ux * sg, uz * sg, uc * sg);
        p = cutHalf(p, ux * sg - vx, uz * sg - vz, uc * sg - vc + hl - hw); p = cutHalf(p, ux * sg + vx, uz * sg + vz, uc * sg + vc + hl - hw);
        face(p, hf, slopeN(ux * sg, uz * sg, k), planeUV(ux * sg, uz * sg, k));
      }
    } else if (type === 'inset' || type === 'mansard') {
      strip(r, ins, eave, eave + rh);
      const in2 = type === 'mansard' && !b.holes.length ? inset(ins, 2.2) : null;
      if (in2) { strip(ins, in2, eave + rh, eave + rh + 0.55); face(in2, () => eave + rh + 0.55, [0, 1, 0], FL); } else face(ins, () => eave + rh, [0, 1, 0], FL, b.holes);
      if ((type === 'mansard' || comble && rh > 2.5) && !lod) dormers(b, r, ins, eave, rh);
    } else if (type === 'pyramidal' || type === 'dome') {
      const steps = type === 'dome' ? 7 : 1; let prev = r, py = eave;
      for (let k = 1; k <= steps; k++) {
        const a = k / steps * Math.PI / 2, f = type === 'dome' ? Math.max(0.02, Math.cos(a)) : 0.02, y = eave + rh * (type === 'dome' ? Math.sin(a) : 1);
        const cur = r.map(q => [b.cx + (q[0] - b.cx) * f, b.cz + (q[1] - b.cz) * f]); strip(prev, cur, py, y); prev = cur; py = y;
      }
    }
    const box = (g, x, z, ax, az, w, d, ya, yb, wv, c) => { // pavé orienté
      const px = -az, pz = ax, C = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([i, j]) => [x + ax * i + px * j, z + az * i + pz * j]);
      for (let i = 0; i < 4; i++) { const p = C[i], q = C[(i + 1) % 4], L = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = (q[1] - p[1]) / L, nz = -(q[0] - p[0]) / L; g.quad(g.vert(q[0], ya, q[1], nx, 0, nz, 0, 0, wv, c, sd), g.vert(p[0], ya, p[1], nx, 0, nz, L, 0, wv, c, sd), g.vert(p[0], yb, p[1], nx, 0, nz, L, yb - ya, wv, c, sd), g.vert(q[0], yb, q[1], nx, 0, nz, 0, yb - ya, wv, c, sd)); }
      g.quad(g.vert(C[3][0], yb, C[3][1], 0, 1, 0, 0, 0, wv, c, sd), g.vert(C[2][0], yb, C[2][1], 0, 1, 0, 1, 0, wv, c, sd), g.vert(C[1][0], yb, C[1][1], 0, 1, 0, 1, 1, wv, c, sd), g.vert(C[0][0], yb, C[0][1], 0, 1, 0, 0, 1, wv, c, sd));
    };
    if (b.church && !b.part && b.A > 150 && !lib && !lid) { // clocher
      const e = s < 0.5 ? a0 + hw * 0.55 : a1 - hw * 0.55, x = ux * e + vx * vc, z = uz * e + vz * vc, t = clamp(hw * 0.42, 1.8, 5), top = eave + rh + t * 2.2;
      box(wall, x, z, ux, uz, t, t, base, top, [t * 2, top - y0, 5, S.STONE + 64], b.col3);
      const sq = [[-t, -t], [t, -t], [t, t], [-t, t]].map(([i, j]) => [x + ux * i + vx * j, z + uz * i + vz * j]); strip(sq, sq.map(q => [x + (q[0] - x) * .03, z + (q[1] - z) * .03]), top, top + t * 4.2);
    }
    if (!lod && b.A > 45 && !b.small && !lib && !b.church && !b.part && !b.mon) {
      if (b.rk === RK.SLATE || b.rk === RK.TILE || b.rk === RK.ZINC || b.rk === RK.SHINGLE) {
        if (b.style !== S.METAL && (b.style !== S.STONE || comble) && type !== 'flat') {
          const nC = b.style === S.HAUSS || comble ? 3 : s < 0.25 && !b.att ? 1 : 2;
          for (let k = 0; k < nC; k++) {
            const m = comble && type === 'inset' ? 4 : .5, u = k === 0 ? a0 + m : k === 1 ? a1 - m : uc, v = vc + (b.style === S.HAUSS || comble ? (k - 1) * hw * 0.5 : (hash(b.cx, k) - 0.5) * hw * 0.5), x = ux * u + vx * v, z = uz * u + vz * v;
            if (!inside(r, x, z)) continue; const y = eave + rh;
            box(roof, x, z, ux, uz, comble ? .42 : 0.3, comble ? 1.5 : b.style === S.HAUSS ? 1.1 : 0.45, eave, y + (comble ? 1.9 : type === 'gabled' ? 0.9 : 1.3), [RK.BRICK, 0, 0, 0], comble ? pick([[178, 98, 72], [168, 104, 82], [186, 112, 84]], s) : b.style === S.HAUSS ? [168, 130, 104] : pick([[150, 96, 76], [196, 184, 164], [170, 140, 118]], s));
          }
        }
      } else if (b.A > 140 && type === 'flat') { // locaux techniques sur toits-terrasses
        const k = Math.min(3, 1 + Math.floor(b.A / 500));
        for (let i = 0; i < k; i++) { const u = a0 + (a1 - a0) * (0.25 + 0.5 * hash(b.cx, i, 1)), v = c0 + (c1 - c0) * (0.3 + 0.4 * hash(b.cz, i, 2)), x = ux * u + vx * v, z = uz * u + vz * v; if (inside(r, x, z)) box(roof, x, z, ux, uz, 1 + hash(i, b.cx) * 1.8, 1 + hash(b.cz, i) * 1.2, eave, eave + 1.1 + hash(i, b.cz, 3) * 1.6, [RK.CONCRETE, 0, 0, 0], [172, 170, 164]); }
      }
    }
  }
  function ledge(a, q, L, nx, nz, tx, tz, y, pr, h, c, sd, u0 = 0, u1 = 1) {
    const w = [L, 1, 1, S.TRIM + 64], A = [a[0] + tx * L * u0, a[1] + tz * L * u0], B = [a[0] + tx * L * u1, a[1] + tz * L * u1], A1 = [A[0] + nx * pr, A[1] + nz * pr], B1 = [B[0] + nx * pr, B[1] + nz * pr], l = L * (u1 - u0), g = wall;
    g.quad(g.vert(B1[0], y, B1[1], nx, 0, nz, 0, 0, w, c, sd), g.vert(A1[0], y, A1[1], nx, 0, nz, l, 0, w, c, sd), g.vert(A1[0], y + h, A1[1], nx, 0, nz, l, h, w, c, sd), g.vert(B1[0], y + h, B1[1], nx, 0, nz, 0, h, w, c, sd));
    g.quad(g.vert(B1[0], y + h, B1[1], 0, 1, 0, 0, 0, w, c, sd), g.vert(A1[0], y + h, A1[1], 0, 1, 0, l, 0, w, c, sd), g.vert(A[0], y + h, A[1], 0, 1, 0, l, pr, w, c, sd), g.vert(B[0], y + h, B[1], 0, 1, 0, 0, pr, w, c, sd));
    g.quad(g.vert(B[0], y, B[1], 0, -1, 0, 0, 0, w, c, sd), g.vert(A[0], y, A[1], 0, -1, 0, l, 0, w, c, sd), g.vert(A1[0], y, A1[1], 0, -1, 0, l, pr, w, c, sd), g.vert(B1[0], y, B1[1], 0, -1, 0, 0, pr, w, c, sd));
    if (u0 > 0) g.quad(g.vert(A1[0], y, A1[1], -tx, 0, -tz, 0, 0, w, c, sd), g.vert(A[0], y, A[1], -tx, 0, -tz, pr, 0, w, c, sd), g.vert(A[0], y + h, A[1], -tx, 0, -tz, pr, h, w, c, sd), g.vert(A1[0], y + h, A1[1], -tx, 0, -tz, 0, h, w, c, sd));
    if (u1 < 1) g.quad(g.vert(B[0], y, B[1], tx, 0, tz, 0, 0, w, c, sd), g.vert(B1[0], y, B1[1], tx, 0, tz, pr, 0, w, c, sd), g.vert(B1[0], y + h, B1[1], tx, 0, tz, pr, h, w, c, sd), g.vert(B[0], y + h, B[1], tx, 0, tz, 0, h, w, c, sd));
  }
  function railing(a, L, nx, nz, tx, tz, y, pr, h, kind, sd, u0, u1) {
    const A = [a[0] + tx * L * u0, a[1] + tz * L * u0], B = [a[0] + tx * L * u1, a[1] + tz * L * u1], A1 = [A[0] + nx * pr, A[1] + nz * pr], B1 = [B[0] + nx * pr, B[1] + nz * pr], l = L * (u1 - u0), w = [kind, 0, 0, 0], c = kind ? [225, 225, 222] : [28, 28, 30];
    const q = (p, o, ln, x, z) => rail.quad(rail.vert(o[0], y, o[1], x, 0, z, 0, 0, w, c, sd), rail.vert(p[0], y, p[1], x, 0, z, ln, 0, w, c, sd), rail.vert(p[0], y + h, p[1], x, 0, z, ln, 1, w, c, sd), rail.vert(o[0], y + h, o[1], x, 0, z, 0, 1, w, c, sd));
    q(A1, B1, l, nx, nz); q(A, A1, pr, -tx, -tz); q(B1, B, pr, tx, tz);
  }
  function details(b, a, q, L, nx, nz, tx, tz, y0, eave, shop) {
    if (b.minH > 0.5 || b.small) return; const sd = Math.floor(b.seed * 255), c = b.col3.map(v => Math.min(255, v * 1.05)), fh = b.eave / b.fl;
    if (b.style === S.HAUSS || b.style === S.CLASSIC || b.style === S.STONE || b.style === S.BRICK && b.fl > 1) {
      ledge(a, q, L, nx, nz, tx, tz, eave - 0.28, 0.42, 0.28, c, sd);
      if (b.style !== S.BRICK && b.fl > 2) ledge(a, q, L, nx, nz, tx, tz, y0 + fh - 0.12, 0.14, 0.2, c, sd);
    } else if (b.style === S.HOUSE || b.style === S.SIDING) ledge(a, q, L, nx, nz, tx, tz, eave - 0.16, 0.45, 0.16, [235, 232, 225], sd);
    if (L < 5) return;
    if (b.style === S.HAUSS) for (const f of [2, b.fl - 1]) if (f > 1 && f < b.fl) { ledge(a, q, L, nx, nz, tx, tz, y0 + f * fh - 0.16, 0.65, 0.16, c, sd, 0.02, 0.98); railing(a, L, nx, nz, tx, tz, y0 + f * fh, 0.62, 0.95, 0, sd, 0.02, 0.98); }
    if (b.style === S.BALCONY && L > 7) {
      const m = L > 16 ? 2 : 1, wB = 0.3 + b.seed * 0.12;
      for (let k = 0; k < m; k++) for (let f = 1; f < b.fl; f++) { const u = m === 1 ? 0.5 : 0.26 + 0.48 * k, h = wB / m; ledge(a, q, L, nx, nz, tx, tz, y0 + f * fh - 0.18, 1.25, 0.18, c, sd, u - h, u + h); railing(a, L, nx, nz, tx, tz, y0 + f * fh, 1.22, 1.0, b.seed < 0.5 ? 1 : 0, sd, u - h, u + h); }
    }
  }
  function dormers(b, r, ins, eave, rh) {  // lucarnes des toits mansardés
    const sd = Math.floor(b.seed * 255);
    for (let i = 0; i < r.length; i++) {
      const a = r[i], q = r[(i + 1) % r.length], L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (b.party[i] || L < 5) continue;
      const tx = (q[0] - a[0]) / L, tz = (q[1] - a[1]) / L, nx = tz, nz = -tx, n = Math.max(1, Math.round(L / 3.1));
      for (let k = 0; k < n; k++) {
        const u = L * (k + 0.5) / n, x = a[0] + tx * u - nx * 0.25, z = a[1] + tz * u - nz * 0.25, w = 0.65, y = eave + 0.35, h = 1.75, c = [205, 202, 194], wv = [w * 2, h, 1, S.TRIM + 96];
        const p = (s, d) => [x + tx * s - nx * d, z + tz * s - nz * d], A = p(-w, 0), B = p(w, 0), A2 = p(-w, 1.3), B2 = p(w, 1.3), g = wall, rz = [RK.ZINC, b.cx, b.cz, 1];
        g.quad(g.vert(B[0], y, B[1], nx, 0, nz, 0, 0, wv, c, sd), g.vert(A[0], y, A[1], nx, 0, nz, 2 * w, 0, wv, c, sd), g.vert(A[0], y + h, A[1], nx, 0, nz, 2 * w, h, wv, c, sd), g.vert(B[0], y + h, B[1], nx, 0, nz, 0, h, wv, c, sd));
        const R = roof, side = (P0, P1, sx) => R.quad(R.vert(P1[0], y, P1[1], tx * sx, 0, tz * sx, 0, 0, rz, b.rcol, sd), R.vert(P0[0], y, P0[1], tx * sx, 0, tz * sx, 1.3, 0, rz, b.rcol, sd), R.vert(P0[0], y + h, P0[1], tx * sx, 0, tz * sx, 1.3, h, rz, b.rcol, sd), R.vert(P1[0], y + h, P1[1], tx * sx, 0, tz * sx, 0, h, rz, b.rcol, sd));
        side(A2, A, -1); side(B, B2, 1);
        R.quad(R.vert(B[0], y + h, B[1], 0, 1, 0, 0, 0, rz, b.rcol, sd), R.vert(A[0], y + h, A[1], 0, 1, 0, 1, 0, rz, b.rcol, sd), R.vert(A2[0], y + h + .15, A2[1], 0, 1, 0, 1, 1, rz, b.rcol, sd), R.vert(B2[0], y + h + .15, B2[1], 0, 1, 0, 0, 1, rz, b.rcol, sd));
      }
    }
  }
  if (blds.length) blds[blds.length - 1] = wall.v; return { wall, roof, rail, edges, blds, fac };
}
export function inside(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }
