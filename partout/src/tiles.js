// Lecture des tuiles vectorielles mondiales Overture (bâtiments, routes, nature, commerces).
import { PMTiles, VectorTile, PbfReader } from '../vendor/data.js';
import { hash, clamp } from './geo.js';

const BUCKET = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com';
const FALLBACK = '2026-12-16.0';

// Overture ne garde que les deux dernières livraisons (60 jours) : on prend toujours la plus récente.
export async function latestRelease() {
  try {
    const t = await (await fetch(`${BUCKET}/?list-type=2&delimiter=/&prefix=tiles/`)).text();
    const all = [...t.matchAll(/<Prefix>tiles\/(\d{4}-\d\d-\d\d\.\d+)\/<\/Prefix>/g)].map(m => m[1]).sort();
    return all.pop() || FALLBACK;
  } catch { return FALLBACK; }
}

const J = (s, d = null) => { if (!s) return d; try { return JSON.parse(s); } catch { return d; } };
export const area = r => { let a = 0; for (let i = 0, n = r.length, j = n - 1; i < n; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a / 2; };

export class TileSource {
  constructor(release, frame, max = 14) { // max : tuiles brutes gardées ; près de 3 Mo pièce en ville, et déjà traduites ailleurs
    this.f = frame; this.max = max; this.pm = {}; this.cache = new Map();
    for (const t of ['buildings', 'transportation', 'base', 'places', 'addresses']) this.pm[t] = new PMTiles(`${BUCKET}/tiles/${release}/${t}.pmtiles`);
  }
  async raw(theme, z, x, y) {
    const k = `${theme}/${z}/${x}/${y}`;
    if (this.cache.has(k)) { const v = this.cache.get(k); this.cache.delete(k); this.cache.set(k, v); return v; }
    const p = (async () => {
      for (let i = 0; i < 4; i++) {
        try { const r = await this.pm[theme].getZxy(z, x, y); return r ? new VectorTile(new PbfReader(new Uint8Array(r.data))).layers : {}; }
        catch (e) { if (i === 3) { this.cache.delete(k); return {}; } await new Promise(r => setTimeout(r, 500 * 2 ** i)); }
      }
    })();
    this.cache.set(k, p);
    if (this.cache.size > this.max) this.cache.delete(this.cache.keys().next().value);
    return p;
  }
  // géométrie d'une entité → anneaux / lignes en mètres locaux
  geom(f, z, x, y) {
    const S = this.f.tileSize(z) / f.extent, [ox, oz] = this.f.tileOrigin(z, x, y);
    return f.loadGeometry().map(r => r.map(p => [ox + p.x * S, oz + p.y * S]));
  }
}

// Regroupe les anneaux d'un polygone MVT : [[extérieur, trou, trou…], …], extérieurs d'aire positive.
export function polygons(rings) {
  const out = []; let sign = 0;
  for (const r0 of rings) {
    const r = r0.length > 1 && r0[0][0] === r0[r0.length - 1][0] && r0[0][1] === r0[r0.length - 1][1] ? r0.slice(0, -1) : r0;
    if (r.length < 3) continue;
    const a = area(r); if (Math.abs(a) < 0.5) continue;
    sign ||= Math.sign(a);
    if (Math.sign(a) === sign) out.push([a > 0 ? r : r.reverse()]);
    else if (out.length) out[out.length - 1].push(a > 0 ? r.reverse() : r);
  }
  return out;
}

export function simplify(r, tol = 0.25) {       // retire les points alignés
  let ch = true; r = r.slice();
  while (ch && r.length > 4) {
    ch = false;
    for (let i = 0; i < r.length && r.length > 4; i++) {
      const a = r[(i + r.length - 1) % r.length], b = r[i], c = r[(i + 1) % r.length];
      const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
      if (l < 0.05 || Math.abs((b[0] - a[0]) * dz - (b[1] - a[1]) * dx) / l < tol) { r.splice(i, 1); i--; ch = true; }
    }
  }
  return r;
}

export const ROAD = {   // largeur chaussée par défaut (double sens, sens unique), rang
  motorway: [15, 11, 9], trunk: [13, 8, 8], primary: [10.5, 7, 7], secondary: [8.5, 6, 6], tertiary: [7, 5, 5],
  residential: [6.6, 4.8, 4], unclassified: [6.2, 4.8, 4], living_street: [5.4, 4.2, 3], service: [3.8, 3.4, 2], unknown: [4, 3.6, 1], track: [2.8, 2.8, 1],
};
export const WALK = { pedestrian: 5, footway: 1.8, path: 1.3, cycleway: 2, steps: 2, bridleway: 1.6 };

const flagsOf = p => {
  const res = { bridge: [], tunnel: [], covered: false };
  for (const f of J(p.road_flags ?? p.rail_flags, [])) for (const v of f.values || []) {
    const b = f.between || [0, 1];
    if (v === 'is_bridge') res.bridge.push(b); else if (v === 'is_tunnel') res.tunnel.push(b); else if (v === 'is_indoor' || v === 'is_covered') res.covered ||= !f.between;
  }
  return res;
};

// Une route coupée au bord de la tuile garde les positions (de 0 à 1) de la route entière : ponts, tunnels et niveaux tomberaient à côté.
// Les carrefours connus des deux côtés donnent l'échelle ; le bout coupé est prolongé tout droit pour que les ponts à cheval aient une hauteur.
const BOUT = 90;
const longs = pts => { const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return S; };
const surLigne = (q, pts, S, b = 2.5) => { let s = -1; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], n = pts[i], dx = n[0] - p[0], dz = n[1] - p[1], l = Math.hypot(dx, dz) || 1e-6, t = clamp(((q[0] - p[0]) * dx + (q[1] - p[1]) * dz) / (l * l), 0, 1), d = Math.hypot(p[0] + dx * t - q[0], p[1] + dz * t - q[1]); if (d < b) { b = d; s = S[i - 1] + l * t; } } return s; };
const hors = (src, z, x, y) => { const U = src.f.tileSize(z), [ox, oz] = src.f.tileOrigin(z, x, y), m = U / 64 - 1; return q => q[0] < ox - m || q[1] < oz - m || q[0] > ox + U + m || q[1] > oz + U + m; };
// tuiles voisines à lire pour situer les ponts et tunnels dont on n'a qu'un bout, puis l'autre bout de ces routes
function suites(src, roads, z, x, y) {
  const U = src.f.tileSize(z), [ox, oz] = src.f.tileOrigin(z, x, y), T = new Map(), ids = new Set();
  for (const r of roads) if (r.flou && (r.drive || r.rail) && r.nu.some(q => q[0] > ox + 5 && q[1] > oz + 5 && q[0] < ox + U - 5 && q[1] < oz + U - 5)) for (const q of [r.nu[0], r.nu[r.nu.length - 1]]) { const dx = q[0] < ox ? -1 : q[0] > ox + U ? 1 : 0, dy = q[1] < oz ? -1 : q[1] > oz + U ? 1 : 0; if (dx || dy) { T.set(dx + ',' + dy, [x + dx, y + dy]); ids.add(r.id); } }
  return { tuiles: [...T.values()], ids };
}
function morceaux(src, layers, z, x, y, ids) {
  const M = new Map(), L = layers.segment, C = layers.connector, bord = hors(src, z, x, y), veut = new Map(); if (!L) return M;
  for (let i = 0; i < L.length; i++) { const f = L.feature(i), p = f.properties; if (!ids.has(p.id) || f.type !== 2) continue; const cons = J(p.connectors, []); for (const c of cons) veut.set(c.connector_id, null); for (const pts of src.geom(f, z, x, y)) if (pts.length > 1) { if (!M.has(p.id)) M.set(p.id, []); M.get(p.id).push({ pts, cons, S: longs(pts), c0: bord(pts[0]), c1: bord(pts[pts.length - 1]) }); } }
  if (C) for (let i = 0; i < C.length; i++) { const f = C.feature(i), id = f.properties.id; if (veut.has(id)) veut.set(id, src.geom(f, z, x, y)[0][0]); }
  for (const l of M.values()) for (const m of l) { m.R = []; if (!m.c0) m.R.push([0, 0]); if (!m.c1) m.R.push([1, m.S[m.S.length - 1]]); for (const c of m.cons) { const q = veut.get(c.connector_id), s = q ? surLigne(q, m.pts, m.S) : -1; if (s >= 0) m.R.push([c.at, s]); } }
  return M;
}
function recale(pts, cons, pos, bord, voisins, id) {
  const c0 = bord(pts[0]), c1 = bord(pts[pts.length - 1]); if (!c0 && !c1) return { pts, f: v => v, sur: true };
  const S = longs(pts), L = S[S.length - 1], R = []; if (!c0) R.push([0, 0]); if (!c1) R.push([1, L]);
  for (const c of cons) { const q = pos.get(c.connector_id); if (!q) continue; const s = surLigne(q, pts, S); if (s >= 0) R.push([c.at, s]); }
  for (const V of voisins || []) for (const m of V?.get(id) || []) for (const [coupe, q, s] of [[c0, pts[0], 0], [c1, pts[pts.length - 1], L]]) { const b = coupe ? surLigne(q, m.pts, m.S, 4) : -1; if (b >= 0) for (const [at, t] of m.R) if (s ? t > b : t < b) R.push([at, s + t - b]); }
  R.sort((a, b) => a[0] - b[0]); const a = R[0], z = R[R.length - 1], sur = R.length > 1 && z[1] - a[1] > 8 && z[0] > a[0], k = sur ? (z[1] - a[1]) / (z[0] - a[0]) : 0;
  const o = pts.slice(), loin = (e, d) => { const p = d ? o[o.length - 1] : o[0], q = d ? o[o.length - 2] : o[1], l = Math.hypot(p[0] - q[0], p[1] - q[1]); return [p[0] + (p[0] - q[0]) / l * e, p[1] + (p[1] - q[1]) / l * e]; }, libre = d => { let e = 0; while (e < BOUT && bord(loin(e + 3, d))) e += 3; return e; }, d0 = c0 ? libre(0) : 0, d1 = c1 ? libre(1) : 0, u = d0 ? loin(d0, 0) : null, v = d1 ? loin(d1, 1) : null; if (u) o.unshift(u); if (v) o.push(v); // ce prolongement ne revient jamais dans la tuile : ce serait une rue qui n'existe pas
  const T = L + d0 + d1; return { pts: o, nu: pts, sur, f: t => (a[1] + (t - a[0]) * k + d0) / T };
}
// routes d'une tuile ; un pont à cheval sur le bord se situe grâce à la tuile voisine
export async function lireRoutes(src, tt, z, x, y) {
  const R = parseRoads(src, tt, z, x, y), { tuiles, ids } = suites(src, R, z, x, y); if (!tuiles.length) return R;
  const V = await Promise.all(tuiles.map(([a, b]) => src.raw('transportation', z, a, b).then(l => morceaux(src, l, z, a, b, ids), () => null))); return parseRoads(src, tt, z, x, y, V);
}
export function parseRoads(src, layers, z, x, y, voisins) {
  const L = layers.segment, out = []; if (!L) return out;
  const pos = new Map(), C = layers.connector; if (C) for (let i = 0; i < C.length; i++) { const f = C.feature(i); pos.set(f.properties.id, src.geom(f, z, x, y)[0][0]); }
  const bord = hors(src, z, x, y);
  for (let i = 0; i < L.length; i++) {
    const f = L.feature(i), p = f.properties; if (f.type !== 2) continue;
    const rail = p.subtype === 'rail'; if (!rail && p.subtype !== 'road') continue;
    const cls = p.class || 'unknown', drive = !rail && cls in ROAD, walk = !rail && cls in WALK;
    if (!rail && !drive && !walk) continue;
    const fl = flagsOf(p), lv = J(p.level_rules, []);
    if (fl.covered && !drive) continue;
    if (lv.some(l => l.value < 0 && !l.between) && !fl.bridge.length) fl.tunnel.push([0, 1]);
    let oneway = 0;
    if (drive) for (const a of J(p.access_restrictions, [])) if (a.access_type === 'denied' && a.when?.heading && !a.when.mode?.every?.(m => m === 'bicycle' || m === 'foot') && !a.when.using) oneway = a.when.heading === 'backward' ? 1 : -1;
    if (cls === 'motorway' && !oneway) oneway = 1;
    const wr = +J(p.width_rules, [])[0]?.value || 0, surf = J(p.road_surface, [])[0]?.value || '';
    let w = rail ? 3 : drive ? ROAD[cls][oneway ? 1 : 0] : WALK[cls];
    if (drive && p.subclass === 'link') w = 5; if (p.subclass === 'driveway' || p.subclass === 'alley') w = 3.2; if (p.subclass === 'parking_aisle') w = 5;
    if (wr > 1 && wr < 40) w = wr;
    const sp = J(p.speed_limits, [])[0]?.max_speed, names = p['@name'] || J(p.names)?.primary || '';
    for (const line of src.geom(f, z, x, y)) {
      const pts = [line[0]]; for (let k = 1; k < line.length; k++) { const q = pts[pts.length - 1]; if (Math.hypot(line[k][0] - q[0], line[k][1] - q[1]) > 0.3) pts.push(line[k]); }
      if (pts.length < 2) continue;
      const con = J(p.connectors, []), k = recale(pts, con, pos, bord, voisins, p.id), iv = l => l.map(v => [clamp(k.f(v[0]), 0, 1), clamp(k.f(v[1]), 0, 1), v[2]]).filter(v => v[1] > v[0]);
      const ici = { bridge: k.sur ? iv(fl.bridge) : [], tunnel: k.sur ? iv(fl.tunnel) : rail && fl.tunnel.length || fl.tunnel.some(v => v[0] <= 0 && v[1] >= 1) ? [[0, 1]] : [], covered: fl.covered };
      out.push({ pts: k.pts, nu: k.nu || k.pts, coupe: !!k.nu, doute: !k.sur && fl.bridge.length > 0, flou: !k.sur && fl.bridge.length + fl.tunnel.length > 0, id: p.id, cls, rail, drive, walk, sub: p.subclass || '', w, w0: w, wr: wr > 1 && wr < 40, oneway, fl: ici, name: names, surf, rank: drive ? ROAD[cls][2] : 0, level: Math.max(0, ...lv.map(l => l.value)), niv: k.sur ? iv(lv.map(l => [...(l.between || [0, 1]), l.value])) : [],
        limit: sp ? (sp.unit === 'mph' ? sp.value * 1.609 : sp.value) : 0, con: con.map(c => c.connector_id), cp: con.map(c => pos.get(c.connector_id)), seed: hash(pts[0][0] * 10, pts[0][1] * 10) });
    }
  }
  return out;
}

const num = v => { const n = +v; return isFinite(n) ? n : 0; };
export function parseBuildings(src, layers, z, x, y) {
  const out = [], S = src.f.tileSize(z), [ox, oz] = src.f.tileOrigin(z, x, y);
  const parts = layers.building_part, withParts = new Set(), par = new Map(); // par : l'enveloppe d'un bâtiment décrit morceau par morceau
  if (parts) for (let i = 0; i < parts.length; i++) withParts.add(parts.feature(i).properties.building_id);
  const add = (L, isPart) => {
    if (!L) return;
    for (let i = 0; i < L.length; i++) {
      const f = L.feature(i), p = f.properties; if (f.type !== 3 || p.is_underground === true) continue;
      const env = !isPart && p.has_parts && withParts.has(p.id), P0 = isPart ? par.get(p.building_id) : null;
      for (const poly of polygons(src.geom(f, z, x, y))) {
        let r = poly[0], x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
        for (const [a, b] of r) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); z0 = Math.min(z0, b); z1 = Math.max(z1, b); }
        const m = S * 62 / 4096, holes = poly.slice(1);
        // à cheval sur deux tuiles : [ce qui dépasse, ce qui est chez nous]. Une seule des deux le construit ; s'il est long des deux côtés, chacune fait sa moitié
        const bords = [[ox - x0, x1 - ox], [oz - z0, z1 - oz], [x1 - ox - S, ox + S - x0], [z1 - oz - S, oz + S - z0]];
        let loin = bords.some(([o, i]) => o > m && i <= m); const coupe = !loin && bords.some(([o]) => o > m); if (loin && !env && !P0) continue; // une enveloppe ou un morceau d'à côté reste utile à connaître
        if (coupe) {
          r = clipRect(r, ox, oz, ox + S, oz + S); if (r.length < 3 || area(r) < 1) continue;
          x0 = Math.max(x0, ox); z0 = Math.max(z0, oz); x1 = Math.min(x1, ox + S); z1 = Math.min(z1, oz + S);
        }
        r = simplify(r); const A = area(r); if (A < 3) continue;
        let cx = 0, cz = 0; for (const q of r) { cx += q[0]; cz += q[1]; } cx /= r.length; cz /= r.length;
        if ([ox - cx, oz - cz, cx - ox - S, cz - oz - S].some((d, k) => d >= 0 && !(bords[k][1] > m))) { loin = true; if (!env && !P0) continue; }
        cx = clamp(cx, ox + .2, ox + S - .2); cz = clamp(cz, oz + .2, oz + S - .2);
        const o = { ring: r, holes: holes.map(h => simplify(h)).filter(h => Math.abs(area(h)) > 4), A, cx, cz, bb: [x0, z0, x1, z1], part: isPart,
          cls: p.class || '', sub: p.subtype || '', height: num(p.height), floors: num(p.num_floors), minH: num(p.min_height) || num(p.min_floor) * 3.1,
          roof: p.roof_shape || '', roofH: num(p.roof_height), roofMat: p.roof_material || '', roofCol: p.roof_color || '', roofDir: p.roof_direction, across: p.roof_orientation === 'across',
          col: p.facade_color || '', mat: p.facade_material || '', name: p['@name'] || '', ml: !!p['@geometry_source'] && !/OpenStreetMap|Esri/.test(p['@geometry_source']), seed: hash(cx * 7, cz * 7) };
        if (env) { o.nus = 0; o.corps = 1; o.hors = []; o.loin = loin; o.coupe = coupe; const q = par.get(p.id); if (!q || q.A < A) par.set(p.id, o); continue; }
        if (loin) { if (P0 && !P0.coupe && o.minH < 3) { P0.nus += A; P0.hors.push(o); } continue; }
        if (P0) { o.par = P0; if (o.minH < 3) P0.nus += A; if (!o.height && o.roofH > 14 && o.roofH > 3 * Math.sqrt(A)) continue; } // flèche sans hauteur connue : donnée douteuse
        out.push(o);
      }
    }
  };
  add(layers.building, false); add(parts, true); const L = unghost(out); L.env = [...par.values()].filter(e => !e.loin);
  for (const e of L.env) if (e.A > 60 && e.nus < e.A * .8) L.push(e); // morceaux incomplets : le relevé laser donnera le reste du volume
  return L;
}

// Certains bâtiments ne viennent pas de la carte mais d'une détection automatique sur photo aérienne : camions, tentes, sculptures.
// Là où le quartier a été dessiné à la main, une petite détection isolée n'est donc pas un bâtiment.
function unghost(list) {
  if (!list.some(b => b.ml)) return list;
  const N = 120, g = new Map(), k = (x, z) => Math.floor(x / N) + ',' + Math.floor(z / N);
  for (const b of list) { const c = k(b.cx, b.cz); g.get(c)?.push(b) || g.set(c, [b]); }
  return list.filter(b => {
    if (b.ml && b.height > 0 && b.height < 2.4) return false; // plus bas qu'une porte
    if (!b.ml || b.cls || b.name || b.floors || b.A > 200) return true;
    let osm = 0, n = 0;
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const q of g.get(k(b.cx + i * N, b.cz + j * N)) || []) {
      if (q === b) continue; n++; if (!q.ml) osm++;
      if (!q.ml && q.bb[0] < b.bb[2] + 2.5 && q.bb[2] > b.bb[0] - 2.5 && q.bb[1] < b.bb[3] + 2.5 && q.bb[3] > b.bb[1] - 2.5) return true;
    }
    return n < 12 || osm < n * .85;
  });
}

export function clipRect(r, x0, z0, x1, z1) {
  const cut = (pts, ax, v, s) => {
    const o = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], da = (a[ax] - v) * s, db = (b[ax] - v) * s;
      if (da >= 0) o.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    return o;
  };
  r = cut(r, 0, x0, 1); r = cut(r, 0, x1, -1); r = cut(r, 1, z0, 1); return cut(r, 1, z1, -1);
}

export function parseBase(src, layers, z, x, y) {
  const out = { props: [], trees: [], rows: [], areas: [], water: [], lines: [], parking: [], crossings: [] };
  const S = src.f.tileSize(z), [ox, oz] = src.f.tileOrigin(z, x, y), inT = q => q[0] >= ox && q[1] >= oz && q[0] < ox + S && q[1] < oz + S;
  const I = layers.infrastructure;
  const POINT = new Set(['street_lamp', 'bench', 'waste_basket', 'bollard', 'fire_hydrant', 'traffic_signals', 'stop', 'give_way', 'bus_stop', 'catenary_mast', 'recycling', 'post_box', 'power_pole', 'utility_pole', 'power_tower', 'bicycle_parking', 'crossing', 'street_cabinet', 'block']);
  if (I) for (let i = 0; i < I.length; i++) {
    const f = I.feature(i), p = f.properties, c = p.class;
    if (f.type === 1) {
      if (!POINT.has(c)) continue;
      const q = src.geom(f, z, x, y)[0][0]; if (!inT(q)) continue;
      const t = p.source_tags || '';
      if (c === 'crossing') { if (!/unmarked|"crossing:markings":"no"/.test(t)) out.crossings.push([q[0], q[1], /traffic_signals/.test(t) ? 1 : 0]); }
      else out.props.push({ t: c, x: q[0], z: q[1], back: /"direction":"backward"|direction":"backward/.test(t), shelter: /"shelter":"yes"/.test(t), name: p['@name'] || '' });
    } else if (c === 'parking' && f.type === 3) {
      if (/underground|multi-storey|rooftop/.test(p.source_tags || '')) continue;
      for (const poly of polygons(src.geom(f, z, x, y))) out.parking.push({ ring: poly[0], holes: poly.slice(1), side: /street_side|lane|on_kerb/.test(p.source_tags || '') });
    } else if (f.type === 2 && (c === 'fence' || c === 'wall' || c === 'hedge' || c === 'retaining_wall' || c === 'city_wall' || c === 'guard_rail')) {
      for (const l of src.geom(f, z, x, y)) out.lines.push({ t: c, pts: l, h: num(p.height) });
    }
  }
  const T = layers.land;
  if (T) for (let i = 0; i < T.length; i++) {
    const f = T.feature(i), p = f.properties;
    if (f.type === 1) {
      if (p.class !== 'tree' && p.class !== 'shrub') continue;
      const q = src.geom(f, z, x, y)[0][0]; if (!inT(q)) continue;
      out.trees.push({ x: q[0], z: q[1], shrub: p.class === 'shrub', needle: /needleleaved|Pinus|Cedrus|Picea|Abies|Cupressus/.test(p.source_tags || ''), palm: /Palm|palm|Phoenix|Trachycarpus|Washingtonia/.test(p.source_tags || '') });
    } else if (f.type === 2) { if (p.class === 'tree_row') for (const l of src.geom(f, z, x, y)) out.rows.push(l); }
    else for (const poly of polygons(src.geom(f, z, x, y))) out.areas.push({ poly, c: p.class, s: p.subtype, needle: /needleleaved/.test(p.source_tags || ''), k: 2 });
  }
  for (const [name, k] of [['land_cover', 0], ['land_use', 1]]) {
    const L = layers[name]; if (!L) continue;
    for (let i = 0; i < L.length; i++) {
      const f = L.feature(i), p = f.properties; if (f.type !== 3) continue;
      for (const poly of polygons(src.geom(f, z, x, y))) out.areas.push({ poly, c: p.class || p.subtype, s: p.subtype, surf: p.surface || '', k });
    }
  }
  const W = layers.water;
  if (W) for (let i = 0; i < W.length; i++) {
    const f = W.feature(i), p = f.properties; if (num(p.level) < 0) continue;
    if (f.type === 3) for (const poly of polygons(src.geom(f, z, x, y))) out.water.push({ poly, sea: p.subtype === 'ocean', pool: p.class === 'swimming_pool' || p.class === 'reflecting_pool' || p.class === 'fountain' });
    else if (f.type === 2 && (p.class === 'river' || p.class === 'canal' || p.class === 'stream')) for (const l of src.geom(f, z, x, y)) out.lines.push({ t: 'stream', pts: l, h: 0 });
  }
  out.areas.sort((a, b) => a.k - b.k || Math.abs(area(b.poly[0])) - Math.abs(area(a.poly[0])));
  return out;
}

const SHOP = /restaurant|bar|pub|cafe|coffee|bakery|patisserie|store|shop|pharmacy|bank|hotel|hair|beauty|salon|florist|butcher|supermarket|grocer|optician|boutique|cinema|theat|fast_food|pizza|ice_cream|laundr|real_estate|bookmaker|tobacco|jewel|book|gym|market|brasserie|bistro|cheese|wine|nail|barber|post_office|insurance|travel_agency|retail/;
export function parsePlaces(src, layers, z, x, y) {
  const L = layers.place, out = []; if (!L) return out;
  for (let i = 0; i < L.length; i++) {
    const f = L.feature(i), p = f.properties;
    if (p.confidence < 0.55 || p.operating_status === 'permanently_closed') continue;
    const cat = J(p.taxonomy)?.primary || p.basic_category || ''; if (!SHOP.test(cat)) continue;
    const n = J(p.brand)?.names?.primary || p['@name']; if (!n || n.length > 34) continue;
    const q = src.geom(f, z, x, y)[0][0];
    out.push({ x: q[0], z: q[1], name: n, cat, conf: p.confidence });
  }
  return out.sort((a, b) => b.conf - a.conf);
}
export function countryOf(addr, places) {
  const n = {}; const tally = c => { if (c) n[c] = (n[c] || 0) + 1; };
  const A = addr?.address; if (A) for (let i = 0; i < Math.min(A.length, 20); i++) tally(A.feature(i).properties.country);
  const P = places?.place; if (P) for (let i = 0; i < Math.min(P.length, 40); i++) tally(J(P.feature(i).properties.addresses)?.[0]?.country);
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

// Monuments : beaucoup n'ont ni nature ni hauteur dans les données de bâtiments, mais leur nom figure parmi les lieux
const LM = [
  ['theatre', /opera_and_ballet|theatre_venue/, /th[eéè][aâ]t|teatr|oper|opér|playhouse/i, 380],
  ['church', /place_of_worship/, /[eé]glise|church|cath[eé]d|basili|chapel|notre.dame|^saint|^st\.? |^sainte|abb[ea]y|iglesia|chiesa|kirche|\bdom\b|igreja|kerk/i, 140],
  ['museum', /museum/, /mus[eé]|muz/i, 500], ['townhall', /city_hall|town_hall|government_office/, /h[oô]tel de ville|mairie|city hall|town hall|rathaus|ayuntamiento|municipio/i, 260],
  ['courthouse', /courthouse/, /./, 400], ['train_station', /train_station/, /gare|station|bahnhof|estaci|stazione/i, 700],
];
export function landmarks(src, layers, z, x, y, list) {
  const L = layers.place; if (!L) return; const inside = (r, X, Z) => { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > Z !== r[j][1] > Z && X < (r[j][0] - r[i][0]) * (Z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) k = !k; return k; };
  for (let i = 0; i < L.length; i++) {
    const f = L.feature(i), p = f.properties; if (p.confidence < .72) continue; const cat = (J(p.taxonomy)?.primary || '') + ' ' + (p.basic_category || ''), n = p['@name'] || '', t = LM.find(l => l[1].test(cat) && l[2].test(n)); if (!t) continue;
    const [X, Z] = src.geom(f, z, x, y)[0][0]; let b = null, bd = t[0] === 'church' ? .5 : 14; for (const q of list.env?.length ? list.concat(list.env) : list) { if (q.cls || q.part || q.A < t[3] || X < q.bb[0] - 14 || X > q.bb[2] + 14 || Z < q.bb[1] - 14 || Z > q.bb[3] + 14) continue; let d = 14; if (inside(q.ring, X, Z)) d = 0; else for (let k = 0; k < q.ring.length; k++) { const a = q.ring[k], c = q.ring[(k + 1) % q.ring.length], ex = c[0] - a[0], ez = c[1] - a[1], u = Math.max(0, Math.min(1, ((X - a[0]) * ex + (Z - a[1]) * ez) / (ex * ex + ez * ez || 1))); d = Math.min(d, Math.hypot(a[0] + ex * u - X, a[1] + ez * u - Z)); } if (d < bd) { bd = d; b = q; } }
    if (b) { b.cls = t[0]; b.name ||= n; b.mon = 1; }
  }
}

// Colonnes commémoratives : l'emprise n'est qu'un petit carré très haut → socle, fût rond, chapiteau, sommet
export function columnize(list) {
  // l'enveloppe d'une colonne déjà décrite morceau par morceau cacherait ses propres morceaux
  const disc = (b, r, n = 10) => Array.from({ length: n }, (_, k) => [b.cx + Math.cos(k / n * 6.2832) * r, b.cz + Math.sin(k / n * 6.2832) * r]);
  for (let i = list.length - 1; i >= 0; i--) { const b = list[i]; if (b.A > 120 || b.minH > 0 || b.height < 15 || b.height / Math.sqrt(b.A) < 3) continue; const near = list.filter(q => q !== b && q.part && Math.hypot(q.cx - b.cx, q.cz - b.cz) < Math.sqrt(b.A) * .5); if (!near.some(q => q.A < b.A * .6 && q.height > b.height * .8 && !q.minH)) continue; list.splice(i, 1); for (const q of near) { q.plain = 1; if (q.A < 16) { q.ring = disc(q, Math.sqrt(q.A / 3.05)); q.A = Math.abs(area(q.ring)); } } }
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i], S = Math.sqrt(b.A); if (b.part || b.floors || b.height < 15 || b.A > 95 || b.A < 5 || b.height / S < 3.2 || /church|tower|apart|resid|office/.test(b.cls) || /ob[eé]lis/i.test(b.name)) continue;
    const [p, q] = b.ring, l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / l, uz = (q[1] - p[1]) / l, H = b.height, sq = r => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [b.cx + (ux * u - uz * v) * r, b.cz + (uz * u + ux * v) * r]), ro = (r, n = 10) => Array.from({ length: n }, (_, k) => [b.cx + Math.cos(k / n * 6.2832) * r, b.cz + Math.sin(k / n * 6.2832) * r]);
    const mk = (ring, minH, height, roof = 'flat', roofH = 0) => ({ ...b, ring, holes: [], A: Math.abs(area(ring)), bb: [b.cx - S, b.cz - S, b.cx + S, b.cz + S], part: minH > 0, plain: 1, minH, height, roof, roofH }), hs = S * .5;
    list.splice(i, 1, mk(sq(hs), 0, H * .05), mk(sq(hs * .78), H * .05, H * .15), mk(sq(hs * .9), H * .15, H * .17), mk(ro(hs * .52), H * .17, H * .87), mk(sq(hs * .7), H * .87, H * .9), mk(ro(hs * .3, 6), H * .9, H, 'pyramidal', H * .05));
  }
}
