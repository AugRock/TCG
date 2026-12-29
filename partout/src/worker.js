// Fabrique du monde : tourne hors du fil principal, renvoie des maillages prêts à afficher.
import { Frame, hash, clamp } from './geo.js';
import { Dem, demZoom } from './dem.js';
import { TileSource, lireRoutes, parseBuildings, parseBase, parsePlaces, landmarks, columnize, countryOf, area } from './tiles.js';
import { prepare, buildBuildings, inside, segDist, EdgeGrid, S } from './buildings.js';
import { prepareRoads, tirant, buildGround, flanc, K, leftHand, resample, off, fromC, lenOf, union } from './roads.js';
import { profils, aplanir } from './relief.js';
import { Gabarit } from './gabarit.js';
import { Imagery } from './imagery.js';
import { place, proches, tablier } from './lieux.js';
import { Lidar, refine, trees as laserTrees } from './lidar.js';

let F, dem, demFar, src, img, lidar, cc = '', serre = false, villes = 8; // serre : téléphone, on garde le strict nécessaire en mémoire ; villes : quartiers gardés
const city = new Map(), bases = new Map();

const lru = (m, k, max, make) => { if (m.has(k)) { const v = m.get(k); m.delete(k); m.set(k, v); return v; } const v = make(); m.set(k, v); if (m.size > max) m.delete(m.keys().next().value); return v; };
const baseTile = (z, x, y) => lru(bases, `${z}/${x}/${y}`, serre ? 8 : 12, async () => parseBase(src, await src.raw('base', z, x, y), z, x, y));

// plein : avec les lieux connus (commerces, monuments), utiles seulement autour de la voiture ; très lourds dans les grandes villes
async function cityTile(tx, ty, plein) {
  const t = await lru(city, `${tx}/${ty}`, villes, async () => {
    const [bt, tt, base, at] = await Promise.all([src.raw('buildings', 14, tx, ty), src.raw('transportation', 14, tx, ty), baseTile(13, tx >> 1, ty >> 1), cc ? null : src.raw('addresses', 14, tx, ty)]);
    const s = F.tileSize(14), [ox, oz] = F.tileOrigin(14, tx, ty); await dem.ensure(ox - 200, oz - 200, ox + s + 200, oz + s + 200);
    if (!cc) cc = countryOf(at) || countryOf(null, await src.raw('places', 14, tx, ty)) || cc;
    const pose = tablier(F); const list = place(F, parseBuildings(src, bt, 14, tx, ty)); columnize(list); const grid = prepare(list, cc, F.lat, F.lon), roads = await lireRoutes(src, tt, 14, tx, ty), grand = roads.some(r => r.fl.bridge.length && lenOf(r.pts) > 60), large = grand ? await baseTile(11, tx >> 3, ty >> 3) : null, S11 = F.tileSize(11), O11 = F.tileOrigin(11, tx >> 3, ty >> 3), eau = large && tirant(large.water, dem, [O11[0], O11[1], O11[0] + S11, O11[1] + S11]), hauteur = pose || eau ? (x, z) => Math.max(pose ? pose(x, z) : -1e9, eau ? eau(x, z) : -1e9) : undefined, net = prepareRoads(roads, grid, dem, cc, hauteur);
    const bord = s / 64, bandes = profils(roads, net, dem, [ox - bord, oz - bord, ox + s + bord, oz + s + bord], bord, base.water);
    const J = [], L = tt.connector; if (L) for (let i = 0; i < L.length; i++) { const f = L.feature(i), n = net.node.get(f.properties.id); if (n && n.n >= 3) { const q = src.geom(f, 14, tx, ty)[0][0]; J.push([q[0], q[1], n.w]); } }
    return { tx, ty, ox, oz, s, base, list, grid, roads, net, bandes, gab: new Gabarit(net, flanc), J, cc, shops: null };
  });
  if (plein) await (t.plein ??= (async () => { const [pl, at] = await Promise.all([src.raw('places', 14, tx, ty), src.raw('addresses', 14, tx, ty)]); t.cc = countryOf(at) || t.cc; landmarks(src, pl, 14, tx, ty, t.list); for (const b of t.list) b.o = null; t.grid = prepare(t.list, t.cc, F.lat, F.lon); })());
  return t;
}

// Commerces réels → façade la plus proche donnant sur la rue
const rues = t => { if (t.rg) return t.rg; const rg = t.rg = new EdgeGrid(24); for (const s of t.net.surf) if (s.r.drive && s.r.sub !== 'driveway' || s.r.cls === 'pedestrian') for (let i = 1; i < s.pts.length; i++) rg.add(s.pts[i - 1][0], s.pts[i - 1][1], s.pts[i][0], s.pts[i][1], s.w); return rg; };
async function assignShops(t) {
  if (t.shops) return t.shops; const pl = parsePlaces(src, await src.raw('places', 14, t.tx, t.ty), 14, t.tx, t.ty), rg = rues(t);
  const m = new Map();
  for (const p of pl) {
    let best = null, bd = 13;
    t.grid.near(p.x, p.z, 13, e => {
      const b = t.list[e[4]]; if (b.small || b.church || b.corps || b.part && b.minH > 0) return; const L = Math.hypot(e[2] - e[0], e[3] - e[1]); if (L < 2.8) return; let [d, u] = segDist(p.x, p.z, ...e);
      const nx = (e[3] - e[1]) / L, nz = -(e[2] - e[0]) / L; if (d - Math.min(L, 9) * 0.12 >= bd) return;
      const ei = b.ring.findIndex(q => q[0] === e[0] && q[1] === e[1]); if (ei < 0 || b.party[ei]) return;
      const mx = (e[0] + e[2]) / 2 + nx * 5, mz = (e[1] + e[3]) / 2 + nz * 5; let rd = 1e9; rg.near(mx, mz, 14, r => { rd = Math.min(rd, segDist(mx, mz, r[0], r[1], r[2], r[3])[0] - r[4] / 2); }); if (rd > 9) return;
      bd = d - Math.min(L, 9) * 0.12; best = { b, ei, u, L };
    });
    if (!best) continue; let g = m.get(best.b); if (!g) m.set(best.b, g = new Map()); let l = g.get(best.ei); if (!l) g.set(best.ei, l = []); if (l.length < Math.floor(best.L / 4) + 1 && l.length < 6 && !l.some(o => o.name === p.name)) l.push({ u: best.u, name: p.name, cat: p.cat });
  }
  return t.shops = m;
}

const COL = {
  forest: '#46542f', wood: '#46542f', scrub: '#6b7148', shrub: '#767a50', shrubbery: '#5c6a3c', heath: '#7a7350', grass: '#68793f', meadow: '#76834a', garden: '#64763f', park: '#67793f', village_green: '#667a3e', flowerbed: '#6d7a45', recreation_ground: '#6a7b42', golf_course: '#6c8443', cemetery: '#7f8367', grave_yard: '#7f8367', dog_park: '#75784c',
  pitch: '#5d7a44', playground: '#9b8a6c', farmland: '#8f8456', crop: '#87814f', farmyard: '#8f8672', orchard: '#6f7845', vineyard: '#7c7a4a', allotments: '#6f7445', plant_nursery: '#6d7846', barren: '#a39a82', sand: '#cdbb92', beach: '#d3c39b', bare_rock: '#8f8a82', rock: '#8f8a82', scree: '#97928a', cliff: '#8a8478', glacier: '#eef3f6', snow: '#eef2f5', wetland: '#66704e', marsh: '#66704e', mangrove: '#4c5c38', moss: '#7b8458',
  urban: '#928d83', residential: '#8c8a78', commercial: '#918c84', industrial: '#8d8981', retail: '#918c84', construction: '#9a8c74', brownfield: '#8f866f', railway: '#857d72', pedestrian: '#aaa39a', plaza: '#aaa39a', parking: '#6f6e6c', military: '#7d8060', quarry: '#a89a80', landfill: '#8d8467', school: '#8f8b80', hospital: '#8f8b80', university: '#8f8b80', track: '#a4654a', stadium: '#8f8b80', aerodrome: '#7f8757',
};
const canvas = (w, h) => new OffscreenCanvas(w, h);
const path = (c, r) => { c.moveTo(r[0][0], r[0][1]); for (let i = 1; i < r.length; i++) c.lineTo(r[i][0], r[i][1]); };

async function terrain({ z, x, y, res }) {
  const s = F.tileSize(z), [ox, oz] = F.tileOrigin(z, x, y), D = z >= 14 ? dem : demFar[z] ??= new Dem(F, Math.max(5, z - 2)), N = 32;
  const bz = z >= 14 ? 13 : z >= 12 ? 11 : 9, sh = z - bz; // au loin, des tuiles plus larges : dix fois moins à télécharger
  const [, b] = await Promise.all([D.ensure(ox - s * .1, oz - s * .1, ox + s * 1.1, oz + s * 1.1), baseTile(bz, x >> sh, y >> sh)]);
  const cv = canvas(res, res), c = cv.getContext('2d'), mk = canvas(res >> 1, res >> 1), m = mk.getContext('2d', { willReadFrequently: true });
  const setup = (g, R) => { g.setTransform(R / s, 0, 0, R / s, -ox * R / s, -oz * R / s); g.lineCap = g.lineJoin = 'round'; }; setup(c, res); setup(m, res >> 1);
  c.fillStyle = '#7d8058'; c.fillRect(ox, oz, s, s); m.fillStyle = '#000'; m.fillRect(ox, oz, s, s);
  const ortho = await img?.draw(c, F, z, x, y, res, ox, oz, s);
  if (!ortho) for (const a of b.areas) { const col = COL[a.c] || COL[a.s]; if (!col || a.k === 0 && z >= 15 && a.c === 'urban' && 0) continue; c.fillStyle = col; c.beginPath(); for (const r of a.poly) { path(c, r); c.closePath(); } c.fill('evenodd'); }
  else for (const a of b.areas) if (a.c === 'beach' || a.c === 'sand') { c.globalAlpha = .85; c.fillStyle = '#ddd0b0'; c.beginPath(); for (const r of a.poly) { path(c, r); c.closePath(); } c.fill('evenodd'); c.globalAlpha = 1; } // plages : jamais verdies
  m.fillStyle = '#fff'; c.fillStyle = '#4e6066';
  for (const w of b.water) for (const g of ortho ? [m] : [m, c]) { g.beginPath(); for (const r of w.poly) { path(g, r); g.closePath(); } g.fill('evenodd'); }
  for (const l of b.lines) if (l.t === 'stream') for (const g of ortho ? [m] : [m, c]) { g.strokeStyle = g.fillStyle; g.lineWidth = Math.max(2.5, s / res); g.beginPath(); path(g, l.pts); g.stroke(); }
  // rues et toits peints sur le sol pour la vue lointaine
  if (z >= 14 && !ortho) {
    const t = await cityTile(x >> (z - 14), y >> (z - 14));
    const near = r => r.pts.some(p => p[0] > ox - 60 && p[1] > oz - 60 && p[0] < ox + s + 60 && p[1] < oz + s + 60) || r.len > 200;
    const rs = t.net.surf.filter(q => q.r.drive && near(q.r));
    c.strokeStyle = '#a39e95'; for (const q of rs) if (q.r.sl) { c.lineWidth = q.w + q.r.sl + q.r.sr; c.beginPath(); path(c, q.pts); c.stroke(); }
    for (const p of b.parking) { c.fillStyle = '#6b6b6a'; c.beginPath(); path(c, p.ring); c.fill(); }
    for (const q of rs) { c.strokeStyle = /unpaved|gravel|dirt|ground/.test(q.r.surf) || q.r.cls === 'track' ? '#a09073' : '#646465'; c.lineWidth = q.w; c.beginPath(); path(c, q.pts); c.stroke(); }
    if (z < 16) for (const q of t.list) if (q.bb[2] > ox && q.bb[3] > oz && q.bb[0] < ox + s && q.bb[1] < oz + s) { c.fillStyle = `rgb(${q.rcol})`; c.beginPath(); path(c, q.ring); c.fill(); }
  }
  // relief
  const h = new Float32Array((N + 1) ** 2), nr = new Int8Array((N + 1) ** 2 * 4), md = m.getImageData(0, 0, res >> 1, res >> 1).data; let lo = 1e9, hi = -1e9;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const X = ox + s * i / N, Z = oz + s * j / N, k = j * (N + 1) + i, pi = Math.min((res >> 1) - 1, i * (res >> 1) / N | 0), pj = Math.min((res >> 1) - 1, j * (res >> 1) / N | 0);
    let v = D.h(X, Z); if (md[(pj * (res >> 1) + pi) * 4] > 128) v = Math.max(v, D.mer < 0 ? z < 16 ? -5 : v : z < 16 ? -.3 : -1.5); h[k] = v; const n = D.normal(X, Z, Math.max(6, s / N * .6)); nr[k * 4] = n[0] * 127; nr[k * 4 + 1] = n[1] * 127; nr[k * 4 + 2] = n[2] * 127; lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  const color = cv.transferToImageBitmap(), mask = mk.transferToImageBitmap();
  return [{ h, nr, color, mask, ox, oz, s, lo, hi, ortho: !!ortho, water: b.water.length > 0 }, [h.buffer, nr.buffer, color, mask]];
}

function boxBlur(a, w, r) {
  const t = new Float32Array(a.length), k = 1 / (2 * r + 1);
  for (let y = 0; y < w; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { t[y * w + x] = s * k; s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[clamp(y, 0, w - 1) * w + x]; for (let y = 0; y < w; y++) { a[y * w + x] = s * k; s += t[Math.min(w - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
}

async function cityChunk({ x, y, lod }) {
  const s = F.tileSize(16), [ox, oz] = F.tileOrigin(16, x, y), B = [ox, oz, ox + s, oz + s], [t, las] = await Promise.all([cityTile(x >> 2, y >> 2, !lod).then(t => dem.ensure(ox - 200, oz - 200, ox + s + 200, oz + s + 200).then(() => t)), Promise.race([lidar.get(x, y, lod), new Promise(r => setTimeout(r, lod ? 7000 : 4500))])]), near = (q, m) => q[0] > ox - m && q[1] > oz - m && q[0] < ox + s + m && q[1] < oz + s + m;
  const sol0 = aplanir(dem, t.bandes, ox, oz, s); // le relief, aplani sous les rues
  const list = t.list.filter(b => b.cx >= ox && b.cz >= oz && b.cx < ox + s && b.cz < oz + s), out = { ox, oz, s, cc: t.cc, niv: sol0.niv }, tr = [sol0.niv.g.buffer];
  for (const b of list) { b.o ??= { ax: b.ax, roof: b.roof, eave: b.eave, rh: b.rh, H: b.H, fl: b.fl, libre: null, lid: null, dirL: null }; Object.assign(b, b.o); if (las) refine(b, las, sol0, lod, t.list); if (b.corps && !b.lid && !b.libre && b.A > 250) { let h = 0, n = 0; for (const q of t.list.concat(b.hors)) if (q.par === b && q.minH < 3 && q.H) { h += (q.eave || q.H) * q.A; n += q.A; } if (n) { b.eave = b.H = clamp(h / n * .8, 4, 60); b.rh = 0; b.roof = 'flat'; b.fl = Math.max(1, Math.round(b.eave / (b.fh || 3.3))); b.lid = { t: 'flat' }; } } } // on repart toujours des données de la carte
  const put = g => { for (const k in g) if (g[k]?.buffer) tr.push(g[k].buffer); return g; };
  const shops = lod ? null : await assignShops(t), bg = buildBuildings(list, sol0, lod, shops);
  out.wall = put(bg.wall.pack(ox, oz)); out.roof = put(bg.roof.pack(ox, oz)); if (bg.rail.v) out.rail = put(bg.rail.pack(ox, oz));
  let ymax = -1e9, ymin = 1e9; for (const b of list) { ymax = Math.max(ymax, b.y + b.H + 6); ymin = Math.min(ymin, b.y); } out.ymax = ymax; out.ymin = ymin;
  const trees = [], T = (X, Z, k, sc, sd, w = sc) => trees.push(X, sol0.h(X, Z) - .05, Z, sc, k, sd, w); let vrais = null;
  if (las) { // vrais arbres, vus par le laser
    const m = 320, bc = canvas(m, m), c = bc.getContext('2d', { willReadFrequently: true }), e = 8, q = m / (s + 2 * e); c.setTransform(q, 0, 0, q, (e - ox) * q, (e - oz) * q); c.fillStyle = c.strokeStyle = '#fff'; c.lineWidth = 1.6; for (const b of t.list) if (b.bb[2] > ox - e && b.bb[3] > oz - e && b.bb[0] < ox + s + e && b.bb[1] < oz + s + e) { c.beginPath(); path(c, b.ring); c.closePath(); c.fill(); c.stroke(); }
    c.lineCap = 'butt'; for (const b of t.net.bridges) { c.lineWidth = 2 * flanc(b) + 3; c.beginPath(); path(c, b.prof); c.stroke(); } // le laser voit le tablier d'un pont en hauteur : ce n'est pas un arbre
    const d = c.getImageData(0, 0, m, m).data, mask = (X, Z) => { const i = (X - ox + e) * q | 0, j = (Z - oz + e) * q | 0; return i < 0 || j < 0 || i >= m || j >= m || d[(j * m + i) * 4 + 3] > 90; }; vrais = laserTrees(las, B, mask, lod ? 11 : 3.8, lod ? 360 : 900); const alt = sol0.h(ox + s / 2, oz + s / 2);
    for (const [X, Z, H, r0] of vrais) { const r = clamp(r0, H * .17, H * .4), h = hash(X * 9, Z * 9), pin = alt > 1500 ? h < .85 : H > 9 && H / r > 4.6 ? h < .75 : alt > 800 && h < .4; T(X, Z, pin ? 1 : H < 3.8 && r > 1 ? 3 : 0, pin ? H / 8.9 : H < 3.8 && r > 1 ? H / 1.5 : H / 8.5, h, pin ? clamp(r / 2.3, .5, 2.2) : H < 3.8 && r > 1 ? r / .8 : clamp(r / 2.6, .42, 2.3)); }
  }
  const pres = (X, Z, d) => vrais.some(v => Math.abs(v[0] - X) < d && Math.abs(v[1] - Z) < d);
  const base = t.base, inB = (X, Z) => X >= B[0] && X < B[2] && Z >= B[1] && Z < B[3];
  for (const q of base.trees) if (inB(q.x, q.z)) { const h = hash(q.x * 9, q.z * 9); if (vrais) { if (!lod && !pres(q.x, q.z, 3.5)) T(q.x, q.z, q.shrub ? 3 : q.needle ? 1 : 0, .42 + h * .15, h); continue; } if (lod && h > .75) continue; T(q.x, q.z, q.shrub ? 3 : q.palm ? 2 : q.needle ? 1 : 0, q.shrub ? 1 : 0.75 + h * .6, h); }
  if (!vrais) for (const l of base.rows) for (const q of resample(l, 8)) if (inB(q[0], q[1])) { const h = hash(q[0] * 9, q[1] * 9); T(q[0], q[1], 0, .8 + h * .45, h); }

  if (lod) {
    if (!vrais) {
    // forêts lointaines clairsemées
    const st = 15; for (let X = Math.ceil(ox / st) * st; X < ox + s; X += st) for (let Z = Math.ceil(oz / st) * st; Z < oz + s; Z += st) {
      const px = X + (hash(X, Z) - .5) * 12, pz = Z + (hash(Z, X) - .5) * 12; if (!inB(px, pz)) continue;
      const a = base.areas.find(a => (a.c === 'forest' || a.c === 'wood') && inside(a.poly[0], px, pz) && !a.poly.slice(1).some(h => inside(h, px, pz))); if (!a) continue;
      let ok = true; t.grid.near(px, pz, 4, () => { ok = false; }); if (ok) T(px, pz, a.needle || F.lat > 58 ? 1 : 0, 1.1 + hash(X, Z, 3) * .5, hash(X, Z, 4));
    } }
    out.trees = new Float32Array(t.gab.arbres(trees, sol0.h, () => true)); tr.push(out.trees.buffer); return [out, tr];
  }

  const g = buildGround(t.net, base, sol0, B, t.cc, t.J.filter(j => near(j, 30)), list);
  out.ground = put(g.G.pack(ox, oz)); if (g.M.k.length) out.marks = put(g.M.pack(ox, oz)); if (g.wat.k.length) out.water = put(g.wat.pack(ox, oz)); out.decks = g.decks; out.para = g.para; if (g.land.i.length) { const l = g.land.pack(ox, oz); out.land = { n: l.n, pos: l.pos, i: l.i }; tr.push(l.pos.buffer, l.i.buffer); }
  out.fac = new Float32Array(bg.fac); tr.push(out.fac.buffer); out.blds = new Uint32Array(bg.blds); tr.push(out.blds.buffer); if (g.glis.length) { const L = new Float32Array(bg.edges.length + g.glis.length); L.set(bg.edges); L.set(g.glis, bg.edges.length); bg.edges = L; } out.edges = new Float32Array(bg.edges); tr.push(out.edges.buffer);

  // carte d'occupation du morceau (1,6 m/px) : sert à placer arbres et voitures, et à connaître la surface sous les roues
  const R = 512, oc = canvas(R, R), o = oc.getContext('2d', { willReadFrequently: true }); o.setTransform(R / s, 0, 0, R / s, -ox * R / s, -oz * R / s);
  const fillC = (P, col) => { o.fillStyle = col; o.beginPath(); for (const r of P) { path(o, fromC(r)); o.closePath(); } o.fill('evenodd'); };
  o.fillStyle = '#000'; o.fillRect(ox, oz, s, s); fillC(g.green, '#400'); fillC(g.water, '#f00'); fillC(g.ped, '#00f'); fillC(g.side, '#800'); fillC(g.hard, '#c00');
  o.fillStyle = '#0f0'; for (const b of t.list) if (b.bb[2] > ox && b.bb[3] > oz && b.bb[0] < ox + s && b.bb[1] < oz + s) { o.beginPath(); path(o, b.ring); o.closePath(); o.fill(); }
  const od = o.getImageData(0, 0, R, R).data, at = (X, Z) => { const i = clamp((X - ox) / s * R | 0, 0, R - 1), j = clamp((Z - oz) / s * R | 0, 0, R - 1), k = (j * R + i) * 4; return od[k + 1] > 128 ? 5 : od[k + 2] > 128 ? 6 : od[k] > 230 ? 4 : od[k] > 170 ? 3 : od[k] > 100 ? 2 : od[k] > 30 ? 1 : 0; };
  const surf = new Uint8Array(R * R); for (let i = 0; i < R * R; i++) surf[i] = od[i * 4 + 1] > 128 ? 5 : od[i * 4 + 2] > 128 ? 6 : od[i * 4] > 230 ? 4 : od[i * 4] > 170 ? 3 : od[i * 4] > 100 ? 2 : od[i * 4] > 30 ? 1 : 0;
  out.surf = surf; tr.push(surf.buffer);

  // végétation des bois, parcs et jardins
  const st = 7.5; let low = 0; for (const b of list) if (b.fl <= 2) low++; const garden = list.length > 6 && low / list.length > 0.55;
  if (!vrais) for (let X = Math.ceil(ox / st) * st; X < ox + s; X += st) for (let Z = Math.ceil(oz / st) * st; Z < oz + s; Z += st) {
    const px = X + (hash(X * 3, Z) - .5) * 7, pz = Z + (hash(Z * 3, X) - .5) * 7, h = hash(X, Z, 7); if (!inB(px, pz)) continue; const k = at(px, pz); if (k > 1) continue;
    const a = base.areas.filter(a => a.k > 0 && inside(a.poly[0], px, pz) && !a.poly.slice(1).some(q => inside(q, px, pz))).pop();
    if (a && (a.c === 'forest' || a.c === 'wood')) { T(px, pz, a.needle || F.lat > 58 ? 1 : 0, .8 + h * .6, h); continue; }
    if (a && /pitch|parking|construction|railway|cemetery|playground|plaza|pedestrian|track|stadium|farmland|meadow/.test(a.c)) continue;
    let clear = true; t.grid.near(px, pz, 3, e => { if (segDist(px, pz, e[0], e[1], e[2], e[3])[0] < 2.6) clear = false; }); if (!clear) continue;
    if (a && /scrub|heath/.test(a.c)) { if (h < .5) T(px, pz, 3, .8 + h, h); } else if (garden && h < .2) T(px, pz, h < .1 ? 3 : h < .125 ? 1 : 0, .5 + h * 2, h * 5); else if (a && a.c === 'park' && !base.trees.length && h < .12) T(px, pz, 0, .9 + h * 3, h * 8);
  }
  if (vrais) for (let i = trees.length - 7; i >= 0; i -= 7) { // le laser voit le haut du feuillage : le tronc, lui, n'est jamais sur la chaussée
    const x = trees[i], z = trees[i + 2], libre = (X, Z) => { const k = at(X, Z); return k !== 3 && k !== 5 && k !== 4; }; if (libre(x, z)) continue; let p = null; for (let r = 1.2; r < 7 && !p; r += 1.2) for (let a = 0; a < 8; a++) { const X = x + Math.cos(a * .7854) * (r + .7), Z = z + Math.sin(a * .7854) * (r + .7); if (inB(X, Z) && libre(X, Z)) { p = [X, Z]; break; } }
    if (p) { trees[i] = p[0]; trees[i + 1] = sol0.h(p[0], p[1]) - .05; trees[i + 2] = p[1]; } else trees.splice(i, 7);
  }
  { const T2 = t.gab.arbres(trees, sol0.h, (X, Z) => { const k = at(X, Z); return k !== 5 && k !== 4; }); trees.length = 0; for (const v of T2) trees.push(v); }
  { const g = rues(t); for (let i = 0; i < trees.length; i += 7) { if (trees[i + 4] > 3) continue; let pres = 0; const x = trees[i], z = trees[i + 2]; g.near(x, z, 22, e => { if (!pres && segDist(x, z, e[0], e[1], e[2], e[3])[0] < 24) pres = 1; }); if (!pres) trees[i + 4] += 4; } } // loin des rues : arbre plus simple
  for (const m of proches(F)) if (!m.b) for (let i = trees.length - 7; i >= 0; i -= 7) if (Math.hypot(trees[i] - m.x, trees[i + 2] - m.z) < (m.vide || m.R * .85)) trees.splice(i, 7); // pas d'arbre dans un monument
  out.trees = new Float32Array(trees); tr.push(out.trees.buffer);

  // mobilier urbain
  const props = {}, prop = (k, X, Z, rot, dy = 0) => { const y = sol0.h(X, Z) + dy, p = t.gab.objet(k, X, Z, y, (a, b) => { const s = at(a, b); return s !== 5 && s !== 4; }); if (!p) return null; (props[k] ??= []).push(p[0], p[0] === X && p[1] === Z ? y : sol0.h(p[0], p[1]) + dy, p[1], rot); return p; }, lh = leftHand(t.cc), lamps = [], lampG = new EdgeGrid(24);
  const lamp = (X, Z) => { const n = g.nearest(X, Z, 14); if (n && n.d < n.s.w / 2 + .3) { const k = (n.s.w / 2 + .6) / Math.max(.2, n.d) || 1; const sx = n.d < .2 ? -n.tz * (n.s.w / 2 + .6) : (X - n.x) * k, sz = n.d < .2 ? n.tx * (n.s.w / 2 + .6) : (Z - n.z) * k; X = n.x + sx; Z = n.z + sz; } const p = prop('lamp', X, Z, n ? Math.atan2(-(n.z - Z), n.x - X) : 0, .12); if (p) { lamps.push(p); lampG.add(p[0], p[1], p[0], p[1], 0); } };
  for (const p of base.props) {
    if (!inB(p.x, p.z)) continue; const n = g.nearest(p.x, p.z, 12), rot = n ? Math.atan2(-(n.z - p.z), n.x - p.x) : hash(p.x, p.z) * 6.28, dy = at(p.x, p.z) === 2 ? .13 : 0;
    if (p.t === 'street_lamp') lamp(p.x, p.z);
    else if (p.t === 'traffic_signals' || p.t === 'stop' || p.t === 'give_way') {
      if (!n || n.d > 3) continue; for (const d of n.s.r.oneway ? [n.s.r.oneway] : p.t === 'traffic_signals' ? [1, -1] : [p.back ? -1 : 1]) { const sd = (lh ? -1 : 1) * d, k = n.s.w / 2 + .55, X = n.x - n.tz * k * sd, Z = n.z + n.tx * k * sd; prop(p.t === 'traffic_signals' ? 'signal' : p.t === 'stop' ? 'stop' : 'yield', X, Z, Math.atan2(n.tz * d, -n.tx * d), .13); }
    } else if (p.t === 'bus_stop') { if (at(p.x, p.z) !== 3) prop(p.shelter ? 'shelter' : 'busstop', p.x, p.z, rot, dy); }
    else { const k = { bench: 'bench', waste_basket: 'bin', bollard: 'bollard', fire_hydrant: 'hydrant', catenary_mast: 'mast', recycling: 'recycling', post_box: 'postbox', power_pole: 'pole', utility_pole: 'pole', power_tower: 'pylon', bicycle_parking: 'bikes', street_cabinet: 'cabinet' }[p.t]; if (k && at(p.x, p.z) !== 5 && (k === 'mast' || at(p.x, p.z) !== 3)) prop(k, p.x, p.z, rot, dy); }
  }
  for (const q of g.dr) if (q.r.sl && q.r.sub !== 'driveway') g.walk(q.pts, 27, (X, Z, tx, tz) => { const sg = hash(X, Z) < .5 ? 1 : -1, k = q.w / 2 + .6, px = X - tz * k * sg, pz = Z + tx * k * sg; if (!inB(px, pz) || at(px, pz) === 5 || g.blocked(X, Z, 3)) return; let ok = true; lampG.near(px, pz, 19, e => { if (Math.hypot(e[0] - px, e[1] - pz) < 19) ok = false; }); if (ok) lamp(px, pz); });
  for (const [X, y, Z, rot] of g.lampes) { (props.lamp ??= []).push(X, y, Z, rot); lamps.push([X, Z]); }
  // terrasses devant les cafés et restaurants, bacs à plantes, et chaises occupées
  const sits = [], sol = (X, Z) => { const k = at(X, Z); return k === 2 || k === 6; }; let nt = 0;
  for (const b of list) { const m = shops.get(b); if (m) for (const [ei, l] of m) {
    const a = b.ring[ei], q = b.ring[(ei + 1) % b.ring.length], L = Math.hypot(q[0] - a[0], q[1] - a[1]), tx = (q[0] - a[0]) / L, tz = (q[1] - a[1]) / L, nx = tz, nz = -tx, rot = Math.atan2(-tz, tx), W = L / l.length, tri = l.slice().sort((p, r) => p.u - r.u);
    tri.forEach((o, i) => {
      const u0 = W * i, manger = /restaurant|cafe|coffee|bar$|_bar|bar_|pub|brasserie|bistro|food|eat|pizz|ice_cream|tea|bakery|dining/.test(o.cat), h = hash(a[0] + i * 3, a[1]), P = (u, d) => [a[0] + tx * u + nx * d, a[1] + tz * u + nz * d], libre = (u, d) => { const [X, Z] = P(u, d); return inB(X, Z) && sol(X, Z); };
      if (!manger) { if (h < .3 && W > 3.4) for (const e of [.45, W - .45]) { const [X, Z] = P(u0 + e, .42); if (inB(X, Z) && sol(X, Z)) prop('bac', X, Z, rot, .13); } return; }
      const rangs = [1.15, 3.2, 5.2].filter((d, k) => k ? libre(u0 + W / 2, d + 1.6) && libre(u0 + W / 2, d + .8) : libre(u0 + W / 2, 2.1)).slice(0, h < .5 ? 2 : 3);
      rangs.forEach((d, k) => { for (let u = u0 + 1.05; u < u0 + W - .8 && nt < 90; u += 2.15) {
        if (!k && Math.abs(u - u0 - W / 2) < .9 && W > 5) continue; const [X, Z] = P(u, d); if (!inB(X, Z) || !sol(X, Z) || g.blocked(X, Z, .5)) continue; if (!prop('table' + (h * 3 | 0), X, Z, rot, .13)) continue; nt++;
        if (k || rangs.length === 1 && sol(...P(u, 2.9))) prop('parasol' + (h * 97 % 5 | 0), X, Z, rot, .13);
        for (const s of [-1, 1]) if (hash(X * 9 + s, Z * 9) < .55) sits.push(X + tx * s * .62, sol0.h(X, Z) + .13, Z + tz * s * .62, s > 0 ? rot + Math.PI : rot, hash(X * 5 + s, Z * 5) * .92);
      } });
      if (rangs.length > 1) for (const e of [.2, W - .2]) { const [X, Z] = P(u0 + e, rangs[rangs.length - 1]); if (inB(X, Z) && sol(X, Z)) prop('bac', X, Z, rot + Math.PI / 2, .13); }
    });
  } }
  for (const k of ['shelter', 'busstop']) if (props[k]) for (let i = 0; i < props[k].length; i += 4) for (let j = 0; j < 3; j++) { const x = props[k][i], z = props[k][i + 2], h = hash(x + j, z), X = x + (h - .5) * 3, Z = z + (hash(z, x + j) - .5) * 3; if (h < .55 && inB(X, Z) && sol(X, Z)) sits.push(X, sol0.h(X, Z) + .13, Z, h * 11, .935 + h * .1); } // on attend le bus
  for (let i = 0; props.bench && i < props.bench.length; i += 4) { const h = hash(props.bench[i], props.bench[i + 2]); if (h < .45) sits.push(props.bench[i], props.bench[i + 1], props.bench[i + 2], props.bench[i + 3], h * 2); }
  // chemins des passants : trottoirs, rues piétonnes et allées, plus fréquentés devant les commerces
  const walks = [], sg2 = new EdgeGrid(24); for (const b of list) { const m = shops.get(b); if (m) for (const ei of m.keys()) { const a = b.ring[ei]; sg2.add(a[0], a[1], a[0], a[1], 0); } }
  const file = (pts, o, poids) => { let c = [], vit = 0; const fin = () => { if (c.length >= 9) walks.push(poids * (1 + Math.min(4, vit / (c.length / 3) * 1.1)), c.length / 3, ...c); c = []; vit = 0; }; const Q = resample(pts, 5); for (let i = 0; i < Q.length; i++) { const p = Q[Math.max(0, i - 1)], n = Q[Math.min(Q.length - 1, i + 1)], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, X = Q[i][0] - (n[1] - p[1]) / l * o, Z = Q[i][1] + (n[0] - p[0]) / l * o; if (!inB(X, Z) || !sol(X, Z)) { fin(); continue; } c.push(X, sol0.h(X, Z) + (at(X, Z) === 2 ? .13 : .06), Z); sg2.near(X, Z, 18, () => { vit += .5; }); } fin(); };
  for (const q of g.segs) { const r = q.r; if (r.drive ? r.sub === 'driveway' : !r.walk && r.cls !== 'pedestrian') continue; if (r.drive) { const u = .02 + (r.urban || 0) * 1.4; for (const [sg, l] of [[1, r.sr], [-1, r.sl]]) if (l > .5) file(q.pts, sg * (q.w / 2 + clamp(l * .55, .4, 1.4)), u); } else if (r.cls === 'pedestrian') for (const o of [-1.7, 1.7]) file(q.pts, o, 1.8); else if (r.cls !== 'steps' && r.cls !== 'cycleway') file(q.pts, 0, list.length > 8 ? .22 : .01); }
  out.walks = new Float32Array(walks); out.sits = new Float32Array(sits); tr.push(out.walks.buffer, out.sits.buffer);
  out.props = {}; for (const k in props) { out.props[k] = new Float32Array(props[k]); tr.push(out.props[k].buffer); }
  out.lamps = new Float32Array(lamps.flat());

  // voitures garées
  const cars = [], park = (X, Z, rot, q) => { if (inB(X, Z) && t.gab.voie(X, Z, 3, q, false)[0] >= 1.15 && t.gab.pont(X, Z, sol0.h(X, Z), 2)[0] > 1.2) cars.push(X, sol0.h(X, Z), Z, rot, hash(X * 5, Z * 5)); };
  const arb = new EdgeGrid(12); for (let i = 0; i < trees.length; i += 7) if (trees[i + 4] % 4 < 3) arb.add(trees[i], trees[i + 2], trees[i], trees[i + 2], 0); for (const [X, Z] of lamps) arb.add(X, Z, X, Z, 0);
  for (const q of g.dr) { // par petits groupes, jamais une file continue ; la chaussée garde la place de se croiser
    const r = q.r; if (!r.pk || lenOf(q.pts) < 18) continue; const [a, b, e] = r.pk, taux = .3 + hash(r.seed * 31, 2) * .45;
    for (const [sg, k0] of [[1, b], [-1, a]]) if (k0) g.walk(q.pts, 5.9, (X, Z, tx, tz) => { if (hash(X * 7, Z * 7) > .82 || hash(Math.floor(X / 26) + sg * 9, Math.floor(Z / 26)) > taux || g.blocked(X, Z, 6)) return; const k = q.w / 2 + e - .97, px = X - tz * k * sg, pz = Z + tx * k * sg, c = q.w / 2 + e + .25; if (at(X - tz * (q.w / 2 - .4) * sg, Z + tx * (q.w / 2 - .4) * sg) !== 3) return; for (const u of [-1.8, 0, 1.8]) { const m = at(X - tz * c * sg + tx * u, Z + tx * c * sg + tz * u); if (m === 5 || m === 4) return; }
      let ok = true; arb.near(px, pz, 3, t => { const dx = t[0] - px, dz = t[1] - pz; if (Math.abs(dx * tx + dz * tz) < 2.6 && Math.abs(-dx * tz + dz * tx) < 1.3) ok = false; }); if (ok && inB(px, pz)) { const avant = cars.length; park(px, pz, Math.atan2(-tz, tx) + ((lh ? -sg : sg) > 0 || r.oneway ? 0 : Math.PI), q); if (e && cars.length > avant) cars[cars.length - 4] += .07; } });
  }
  for (const { p } of g.lots) {
    const r = p.ring; if (r.length < 3) continue; let bl = 0, d = [1, 0]; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > bl) { bl = l; d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; } }
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const q of r) { const u = q[0] * d[0] + q[1] * d[1], v = -q[0] * d[1] + q[1] * d[0]; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const pos = (u, v) => [u * d[0] - v * d[1], u * d[1] + v * d[0]], a = Math.atan2(-d[1], d[0]), W = v1 - v0, put2 = (u, v, rot) => { const [X, Z] = pos(u, v); if (inside(r, X, Z) && !p.holes.some(h => inside(h, X, Z)) && hash(X * 7, Z * 7) < .5 && hash(Math.floor(X / 17), Math.floor(Z / 17)) < .62) park(X, Z, rot); };
    if (W < 3.6) for (let u = u0 + 2.8; u < u1 - 2; u += 5.6) put2(u, (v0 + v1) / 2, a);
    else if (W < 7.5) for (let u = u0 + 1.4; u < u1 - 1; u += 2.6) put2(u, (v0 + v1) / 2, a + Math.PI / 2);
    else for (let v = v0 + 2.7; v < v1 - 2; v += 16) for (const dv of [0, 11]) if (v + dv < v1 - 2) for (let u = u0 + 1.8; u < u1 - 1; u += 2.6) if (u - u0 > 6 && u1 - u > 6 || dv === 0) put2(u, v + dv, a + (dv ? -1 : 1) * Math.PI / 2);
  }
  out.cars = new Float32Array(cars); tr.push(out.cars.buffer);

  // enseignes et plaques de rue
  const signs = [];
  for (const b of list) { const m = shops.get(b); if (m) for (const [ei, l] of m) { const a = b.ring[ei], q = b.ring[(ei + 1) % b.ring.length], L = Math.hypot(q[0] - a[0], q[1] - a[1]), nx = (q[1] - a[1]) / L, nz = -(q[0] - a[0]) / L, fh = b.eave / b.fl; l.sort((p, r) => p.u - r.u); l.forEach((o, i) => { const t2 = (i + .5) / l.length, w = Math.min(L / l.length * .86, 5.4), h = clamp(fh * .15, .42, .62); signs.push({ x: a[0] + (q[0] - a[0]) * t2 + nx * .16, y: b.y + Math.min(fh, 4.6) * .86, z: a[1] + (q[1] - a[1]) * t2 + nz * .16, nx, nz, w, h, t: o.name, c: o.cat, k: 0 }); }); } }
  const seen = new Set();
  for (const j of t.J) if (inB(j[0], j[1])) for (const q of g.dr) {
    if (!q.r.name) continue; const e = [q.pts[0], q.pts[q.pts.length - 1]]; const i = Math.hypot(e[0][0] - j[0], e[0][1] - j[1]) < 1.5 ? 0 : Math.hypot(e[1][0] - j[0], e[1][1] - j[1]) < 1.5 ? 1 : -1; if (i < 0) continue; const k = q.r.name + Math.round(j[0] / 25) + ',' + Math.round(j[1] / 25); if (seen.has(k)) continue; seen.add(k);
    const n = i ? q.pts[q.pts.length - 2] : q.pts[1], l = Math.hypot(n[0] - e[i][0], n[1] - e[i][1]) || 1, tx = (n[0] - e[i][0]) / l, tz = (n[1] - e[i][1]) / l, dd = j[2] / 2 + 3.2, o = q.w / 2 + .75, X = j[0] + tx * dd - tz * o, Z = j[1] + tz * dd + tx * o; if (at(X, Z) >= 3 || t.gab.voie(X, Z, 1)[0] < .4 || t.gab.pont(X, Z, sol0.h(X, Z), 3)[0] < .4) continue;
    // la plaque est parallèle à la rue qu'elle nomme
    signs.push({ x: X, y: sol0.h(X, Z) + 2.75, z: Z, nx: tz, nz: -tx, w: clamp(q.r.name.length * .085 + .25, .9, 2.2), h: .42, t: q.r.name, c: t.cc, k: 1 });
  }
  out.signs = signs;

  // masque du sol : lumière des lampadaires, ombre au pied des bâtiments
  const M = 512, mask = new Uint8ClampedArray(M * M * 4), ao = new Float32Array(M * M);
  for (let i = 0; i < M * M; i++) ao[i] = surf[i] === 5 ? 1 : 0; boxBlur(ao, M, 2); boxBlur(ao, M, 3); const town = new Float32Array(M * M); for (let i = 0; i < M * M; i++) town[i] = surf[i] === 5 ? 1.15 : surf[i] === 3 || surf[i] === 2 || surf[i] === 6 ? .8 : surf[i] === 1 ? -.3 : 0; boxBlur(town, M, 26); boxBlur(town, M, 16);
  const lt = new Float32Array(M * M), px = M / s; for (const [X, Z] of lamps) { const cx = (X - ox) * px, cz = (Z - oz) * px, rr = 17 * px; for (let j = Math.max(0, cz - rr | 0); j < Math.min(M, cz + rr); j++) for (let i = Math.max(0, cx - rr | 0); i < Math.min(M, cx + rr); i++) { const d2 = ((i - cx) ** 2 + (j - cz) ** 2) / (px * px); lt[j * M + i] += 1 / (1 + d2 / 22) ** 1.5 * Math.max(0, 1 - d2 / 289); } }
  for (let i = 0; i < M * M; i++) { mask[i * 4 + 1] = Math.min(255, lt[i] * 200 + clamp((town[i] - .45) / .4, 0, 1) * 34); mask[i * 4 + 2] = Math.min(255, ao[i] * 255); mask[i * 4 + 3] = clamp((town[i] - .34) / .2, 0, 1) * 255; }
  out.mask = mask; tr.push(mask.buffer);
  return [out, tr];
}

async function nav({ x, y }) { // réseau routier d'une tuile, pour la carte, les noms de rue et la circulation
  const t = await cityTile(x, y), roads = [];
  for (const r of t.roads) if ((r.drive || r.cls === 'pedestrian') && r.len > 1) { const p = new Float32Array(r.nu.length * 2); r.nu.forEach((q, i) => { p[i * 2] = q[0]; p[i * 2 + 1] = q[1]; }); roads.push({ p, name: r.name, cls: r.cls, w: r.w, oneway: r.oneway, limit: r.limit, drive: r.drive, con: r.con, rank: r.rank, sub: r.sub, urban: r.urban, pk: r.pk, tun: r.fl.tunnel.length > 0, pont: r.fl.bridge.length > 0 }); }
  return [{ roads, cc: t.cc, box: [t.ox, t.oz, t.s], water: t.base.water.filter(w => w.poly[0].length > 3).map(w => w.poly[0].map(q => [Math.round(q[0]), Math.round(q[1])])).slice(0, 80) }, []];
}

let ready; onmessage = async e => {
  const { id, type } = e.data;
  try {
    if (type === 'init') { serre = !!e.data.serre; villes = e.data.villes || 8; F = new Frame(e.data.lat, e.data.lon); dem = new Dem(F, demZoom(F)); demFar = {}; src = new TileSource(e.data.release, F, serre ? 6 : 12); img = new Imagery(e.data.imagery); lidar = new Lidar(F, e.data.fin); city.clear(); bases.clear(); postMessage({ id, r: 1 }); return; }
    const [r, tr] = await { terrain, city: cityChunk, nav }[type](e.data); postMessage({ id, r }, tr);
  } catch (err) { postMessage({ id, err: String(err?.stack || err) }); }
};
