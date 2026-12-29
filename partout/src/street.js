// Façades proches : choisit pour chaque mur les photos de rue libres (Panoramax) prises le plus en face, les fait mesurer par l'atelier
// (studio.js), puis affiche la façade redessinée en volumes. Sans photo, la façade est devinée d'après le style du bâtiment.
import * as THREE from '../vendor/three.js';
import { VectorTile, PbfReader } from '../vendor/data.js';
import { segDist } from './buildings.js';
import { clamp } from './geo.js';
import { BAY } from './textures.js';

const API = 'https://api.panoramax.xyz/api', D = Math.PI / 180, CELL = 12, PV = 65000, PI = 98000;
const CAMH = m => /imajbox|ladybug/i.test(m) ? 2.35 : /max|insta|qoocam|theta|r105/i.test(m) ? 2.3 : 2.1;

export class Street {
  constructor(scene, M, q) {
    this.q = q; this.M = M; this.scene = scene; this.photos = q.photo > 0; this.memo = new Map(); this.gen = 0;
    this.ws = Array.from({ length: q.photo > 0 ? 2 : 1 }, () => { const w = new Worker(new URL('./studio.js', import.meta.url), { type: 'module' }); w.load = 0; w.onmessage = e => this.recv(e.data, w); return w; });
    this.pages = Array.from({ length: q.pages }, () => { // réserves de géométrie réutilisées en boucle
      const g = new THREE.BufferGeometry(), at = (n, T, s, nm) => { const a = new THREE.BufferAttribute(new T(PV * s), s, nm); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; }; const P = { p: at('position', Float32Array, 3), nr: at('normal', Int8Array, 4, true), c: at('color', Uint8Array, 4, true), k: at('aK', Uint8Array, 4, true) }; P.i = new THREE.BufferAttribute(new Uint16Array(PI), 1); P.i.setUsage(THREE.DynamicDrawUsage); g.setIndex(P.i); g.setDrawRange(0, 0);
      const m = new THREE.Mesh(g, M.fac); m.frustumCulled = false; m.castShadow = q.shadow >= 2048; m.receiveShadow = true; m.visible = false; m.matrixAutoUpdate = false; scene.add(m); return Object.assign(P, { g, m, v: 0, n: 0, walls: [] });
    }); this.reset(null);
  }
  reset(w) { this.w = w; this.gen++; this.tiles = new Map(); this.grid = new Map(); this.todo = new Map(); this.busy = 0; this.live = new Map(); this.n = 0; this.shots = 0; this.fails = 0; this.on = this.photos; this.tick = 0; this.memo.clear(); this.stamp = this.seen = 0; this.page = 0; this.essai = null; this.wait = 0; this.t0 = performance.now(); for (const w2 of this.ws) { w2.load = 0; w2.postMessage({ type: 'reset', gen: this.gen }); } for (const P of this.pages) { P.v = P.n = 0; P.walls = []; P.g.setDrawRange(0, 0); P.m.visible = false; } }

  async tile(x, y) { // liste des photos d'une tuile z15
    const k = x + '/' + y; if (this.tiles.has(k)) return; this.tiles.set(k, 0); const g = this.gen;
    try {
      const r = await fetch(`${API}/map/15/${x}/${y}.mvt`); if (!r.ok || r.status === 204) { this.tiles.set(k, 1); return; } const L = new VectorTile(new PbfReader(new Uint8Array(await r.arrayBuffer()))).layers.pictures; if (g !== this.gen) return; this.tiles.set(k, 1); if (!L) return;
      const f = this.w.f, s = f.tileSize(15), [ox, oz] = f.tileOrigin(15, x, y), now = Date.now(), best = new Map();
      for (let i = 0; i < L.length; i++) {
        const q = L.feature(i), p = q.properties, pano = p.type === 'equirectangular', im = /3TX/.test(p.model || ''); if (!pano && !im || p.heading === undefined) continue;
        const c = q.loadGeometry()[0][0], X = ox + c.x / L.extent * s, Z = oz + c.y / L.extent * s, age = (now - Date.parse(p.ts?.replace(' ', 'T').replace(/\+00$/, 'Z'))) / 3.15e10 || 6, pro = /imajbox|ladybug/i.test(p.model || '');
        const bad = age * .07 + (pro ? 0 : .35) + clamp((p.gps_accuracy ?? 4) - 2, 0, 8) * .08 + (p.h_pixel_density && p.h_pixel_density < 12 ? .3 : 0), key = Math.floor(X / 2.5) + ',' + Math.floor(Z / 2.5) + (pano ? '' : ',' + Math.round(p.heading / 45)), b = best.get(key); if (b && b.bad <= bad) continue;
        best.set(key, { id: p.id, x: X, z: Z, az: p.heading * D, bad, pano, pro, h: CAMH(p.model || ''), fov: pano ? 0 : 95 });
      }
      for (const p of best.values()) { const k2 = Math.floor(p.x / CELL) * 65536 + Math.floor(p.z / CELL); let l = this.grid.get(k2); if (!l) this.grid.set(k2, l = []); l.push(p); this.n++; } this.stamp++;
    } catch { this.tiles.delete(k); if (++this.fails > 6) this.on = false; }
  }
  near(x, z, r) { const o = []; for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) { const l = this.grid.get(i * 65536 + j); if (l) for (const p of l) if (Math.hypot(p.x - x, p.z - z) < r) o.push(p); } return o; }
  clear(p, x, z) { // rien entre l'appareil et le mur ?
    const dx = x - p.x, dz = z - p.z, L = Math.hypot(dx, dz), n = Math.ceil(L / 7); let hit = false;
    for (let i = 0; i < n && !hit; i++) { const mx = p.x + dx * (i + .5) / n, mz = p.z + dz * (i + .5) / n; this.w.collide(mx, mz, 4.2, e => { if (hit || e[4]) return; const ex = e[2] - e[0], ez = e[3] - e[1], d = dx * ez - dz * ex; if (Math.abs(d) < 1e-6) return; const t = ((e[0] - p.x) * ez - (e[1] - p.z) * ex) / d, u = ((e[0] - p.x) * dz - (e[1] - p.z) * dx) / d; if (t > .02 && t < .965 && u > 0 && u < 1) hit = true; }); }
    return !hit;
  }
  plan(c, i) { // choisit les panoramas d'un mur
    const F = c.fac, ax = F[i], az = F[i + 1], bx = F[i + 2], bz = F[i + 3], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L, nx = tz, nz = -tx, y0 = F[i + 4], H = F[i + 5];
    const P = this.near((ax + bx) / 2, (az + bz) / 2, L / 2 + 34), C = []; for (const p of P) { const d = (p.x - ax) * nx + (p.z - az) * nz; if (d > 2.2 && d < 34) C.push({ p, d, s: (p.x - ax) * tx + (p.z - az) * tz }); } if (!C.length) return null;
    const n = Math.max(1, Math.round(L / 3)), st = []; let cur = null, ok = 0;
    for (let k = 0; k < n; k++) {
      const s = L * (k + .5) / n, X = ax + tx * s, Z = az + tz * s, vis = new Map(), see = q => { let v = vis.get(q); if (v === undefined) vis.set(q, v = this.clear(q.p, X + nx * .05, Z + nz * .05)); return v; }, cost = q => { const a = Math.abs(q.s - s) / q.d, up = H / q.d; return a * 1.1 + Math.max(0, up - 1.6) * .5 + q.d / 26 + Math.max(0, 5 - q.d) * .35 + q.p.bad - (q.p.used ? .5 : 0) + (a > 1.7 ? 5 : a > 1.1 && q.p.bad > .33 ? 1.2 : 0); };
      const R = C.map(q => [cost(q), q]).filter(r => r[0] < 4.5).sort((a, b) => a[0] - b[0]); let pick = null; for (const [v, q] of R.slice(0, 6)) if (see(q)) { pick = [v, q]; break; }
      if (cur && pick && pick[1] !== cur && cost(cur) < pick[0] + 1.2 && see(cur)) pick = [0, cur]; cur = pick ? pick[1] : null; st.push(cur); if (cur) ok++;
    }
    if (ok < n * .55) return null; const seg = []; for (let k = 0; k < n; k++) { let q = st[k]; for (let j = 1; !q; j++) q = st[k - j] || st[k + j]; const l = seg[seg.length - 1]; if (l && l.q === q) l.b = L * (k + 1) / n; else seg.push({ q, a: L * k / n, b: L * (k + 1) / n }); }
    return seg;
  }
  wall(c, i) { // tout ce que l'atelier doit savoir d'un mur
    const F = c.fac, ax = F[i], az = F[i + 1], bx = F[i + 2], bz = F[i + 3], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L, g = c.wallMesh.geometry.attributes, v = F[i + 6], A = g.aW.array, C = g.aC.array, sg = A[v * 4 + 3], eave = Math.min(A[v * 4 + 1], F[i + 5]);
    const y0 = F[i + 4], w = this.w, Q = c.wallMesh.geometry.attributes.position.array, prof = []; for (let q = v; q + 1 < F[i + 7]; q += 2) prof.push([(Q[q * 3] + c.ox - ax) * tx + (Q[q * 3 + 2] + c.oz - az) * tz, Q[q * 3 + 4] - y0]); // ligne haute du mur : suit le pignon
    const gr = [0, .5, 1].map(t => Math.max(0, w.dem.h(ax + tx * L * t + tz * .6, az + tz * L * t - tx * .6) - y0)); let rue = 0; for (const t of L > 14 ? [.2, .5, .8] : [.5]) for (const o of [2.5, 5, 9]) { const q = w.ground(ax + tx * L * t + tz * o, az + tz * L * t - tx * o)[1]; if (q === 3 || q === 2 || q === 6) rue = 1; }
    return { ax, az, tx, tz, nx: tz, nz: -tx, y0, prof, g: gr, rue, L, H: F[i + 5], eave, Hm: Math.min(eave, 34), F: Math.max(1, A[v * 4 + 2]), st: sg & 31, gt: sg >> 5, bay: BAY[sg & 31], col: [C[v * 4], C[v * 4 + 1], C[v * 4 + 2]], seed: C[v * 4 + 3], lite: this.q.photo < 4, cc: this.w.cc };
  }
  shops(c, W) { const o = []; for (const s of c.signMesh?.userData.items || []) if (!s.k) { const dx = s.x - W.ax, dz = s.z - W.az, u = dx * W.tx + dz * W.tz, d = dx * W.nx + dz * W.nz; if (d > -.1 && d < .5 && u > 0 && u < W.L) o.push({ s: u, w: s.w, h: s.h, y: s.y - W.y0, c: s.c }); } return o; }
  ready(px, pz) { if (!this.on || performance.now() - this.t0 > 2500 && !this.n) return true; const [tx, ty] = this.w.f.tileAt(15, px, pz); return this.tiles.get(Math.floor(tx) + '/' + Math.floor(ty)) === 1; }
  update(px, pz) {
    if (!this.w) return; const w = this.w, R = this.q.photoR; if (this.on) { const [tx, ty] = w.f.tileAt(15, px, pz); for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) this.tile(Math.floor(tx + i * .22), Math.floor(ty + j * .22)); }
    if (this.tick++ % 6 || !this.ready(px, pz)) return; let bud = 24; const list = [];
    for (const c of w.cells.values()) { // murs à préparer, du plus proche au plus loin
      if (c.lod !== 0 || !c.fac || c.dead || c.d > R) continue; const n = c.fac.length / 12; if (!c.fst || c.fst.g !== c.fac) c.fst = { g: c.fac, s: new Uint8Array(n) };
      const L = []; for (let k = 0; k < n; k++) if (!c.fst.s[k]) { const i = k * 12, d = segDist(px, pz, c.fac[i], c.fac[i + 1], c.fac[i + 2], c.fac[i + 3])[0]; if (d < R) L.push([d, k]); } L.sort((a, b) => a[0] - b[0]);
      for (const [d, k] of L) { if (bud-- <= 0) break; c.fst.s[k] = 1; const W = this.wall(c, k * 12); if (W.st === 7 || W.st === 10 || W.st === 13 || W.L < .9) continue; if (this.covered(c.fac, k)) { const L1 = { c, k, F: c.fac, W }; this.attach(L1, W.col); const F = c.fac, a = c.wallMesh.geometry.attributes.position, v0 = F[k * 12 + 6], v1 = F[k * 12 + 7]; for (let v = v0 + 1; v < v1; v++) a.array.copyWithin(v * 3, v0 * 3, v0 * 3 + 3); a.addUpdateRange(v0 * 3, (v1 - v0) * 3); a.needsUpdate = true; continue; } const key = c.x + '/' + c.y + '/' + k, shops = this.shops(c, W), me = this.memo.get(key); const L1 = { c, k, F: c.fac, W, d, shops, try: this.stamp }; this.live.set(key, L1);
        if (me) { list.push({ key, W, shops, D: me }); continue; } const seg = this.on && W.L > 2.6 ? this.plan(c, k * 12) : null; if (!seg) { list.push({ key, W, shops, col: c.bcol?.get(c.fac[k * 12 + 11]) }); continue; }
        this.ask(key, L1, seg); }
    }
    if (list.length) this.ws[0].postMessage({ type: 'dress', gen: this.gen, list });
    if (this.on && this.stamp !== this.seen) { let left = 0, n = 0; for (const [key, L] of this.live) { if (L.try === this.stamp || this.memo.has(key) || L.ask || !this.alive(L)) continue; if (n++ > 14) { left = 1; break; } L.try = this.stamp; const seg = L.W.L > 2.6 ? this.plan(L.c, L.k * 12) : null; if (seg) this.ask(key, L, seg); } if (!left) this.seen = this.stamp; }
    while (this.busy < 6 && this.todo.size) { let b = null, bd = 1e9; for (const [p, T] of this.todo) { const d = Math.hypot(p.x - px, p.z - pz) - T.length; if (d < bd) { bd = d; b = p; } }
      const T = this.todo.get(b); this.todo.delete(b); const V = []; if (b.pano && !b.pro && !b.fit) for (const c of w.cells.values()) if (c.lod === 0 && c.fac) for (let i = 0, F = c.fac; i < F.length; i += 12) if (Math.hypot((F[i] + F[i + 2]) / 2 - b.x, (F[i + 1] + F[i + 3]) / 2 - b.z) < 70) V.push(F[i], F[i + 1], F[i + 2], F[i + 3], F[i + 4] + F[i + 5]);
      // un même mur doit rester chez le même ouvrier : on partage par mur, pas par photo
      const by = this.ws.map(() => []); for (const t of T) by[Math.abs(Math.floor(t.W.ax / 45) + Math.floor(t.W.az / 45)) % this.ws.length].push(t); by.forEach((l, i) => { if (!l.length) return; this.busy++; this.ws[i].postMessage({ type: 'photo', gen: this.gen, p: { ...b, y: this.w.ground(b.x, b.z)[0] + b.h }, V: new Float32Array(V), T: l }); }); }
  }
  ask(key, L, seg) { L.ask = 1; for (const g of seg) { g.q.p.used = 1; let t = this.todo.get(g.q.p); if (!t) this.todo.set(g.q.p, t = []); t.push({ key, W: L.W, shops: L.shops, n: seg.length, a: g.a, b: g.b }); } }
  get left() { return this.todo.size + this.busy; }
  recv(m) {
    if (m.gen !== this.gen) return; if (m.done) { this.busy--; this.shots++; return; } if (m.fit) return; if (m.D) this.memo.set(m.key, m.D); const L = this.live.get(m.key); if (!L) return; const { c, k, W } = L; if (!this.alive(L)) { this.live.delete(m.key); return; } L.ask = 0; if (m.none) return;
    if (L.S && !m.D && m.col === undefined) return; if (!this.put(L, m.g)) { if (!L.S) c.fst.s[k] = m.g.n && m.g.n <= PV && m.g.i.length <= PI ? 2 : 3; return; } // pas de place : l'ancienne façade reste ou, à défaut, le mur garde ses fenêtres dessinées
    if (m.col) this.paint(c, c.fac[k * 12 + 11], m.col); this.attach(L, m.col || c.bcol?.get(c.fac[k * 12 + 11]) || W.col);
  }
  dist(L) { const [x, z] = this.pos || [0, 0], W = L.W; return segDist(x, z, W.ax, W.az, W.ax + W.tx * W.L, W.az + W.tz * W.L)[0]; }
  put(L, g) { // range la façade dans une réserve. Tout est plein : les plus proches de la voiture passent avant les plus lointaines, qui reprennent leurs fenêtres dessinées
    const nv = g.n, ni = g.i.length; if (!nv || nv > PV || ni > PI) return false; const old = L.S;
    let P = this.pages[this.page]; const tient = P => P.v + nv <= PV && P.n + ni <= PI; if (!tient(P)) P = this.pages.find(tient);
    if (!P) {
      const d0 = this.dist(L) + 12; let best = null, bv = 0; for (const Q of this.pages) { let v = PV, n = PI; for (const S of Q.walls) if (S !== old && this.alive(S.L) && (S.d = this.dist(S.L)) < d0) { v -= S.av[1]; n -= S.at[1]; } if (v >= nv && n >= ni && v > bv) { bv = v; best = Q; } }
      if (!best) return false;
      P = best; let v = PV - nv, n = PI - ni; const vise = PV * .2; for (const S of P.walls) if (S !== old && this.alive(S.L)) { v -= S.av[1]; n -= S.at[1]; } const L2 = P.walls.filter(S => S !== old && this.alive(S.L) && S.d >= d0).sort((a, b) => b.d - a.d), va = new Set(P.walls.filter(S => S === old || !this.alive(S.L)));
      for (const S of L2) { if (v >= vise && n >= vise) break; v += S.av[1]; n += S.at[1]; va.add(S); this.drop(S.L); if (this.alive(S.L) && S.d < this.q.photoR * 1.15) S.L.c.fst.s[S.L.k] = 2; } this.tasse(P, va);
    }
    if (old && old.P.walls.includes(old)) { this.wipe(old); old.P.walls.splice(old.P.walls.indexOf(old), 1); } this.page = this.pages.indexOf(P);
    P.p.array.set(g.p, P.v * 3); P.nr.array.set(g.nr, P.v * 4); P.c.array.set(g.c, P.v * 4); P.k.array.set(g.k, P.v * 4); for (let i = 0; i < ni; i++) P.i.array[P.n + i] = g.i[i] + P.v; for (const [a, s] of [[P.p, 3], [P.nr, 4], [P.c, 4], [P.k, 4]]) { a.addUpdateRange(P.v * s, nv * s); a.needsUpdate = true; } P.i.addUpdateRange(P.n, ni); P.i.needsUpdate = true;
    L.S = { L, P, at: [P.n, ni], av: [P.v, nv] }; P.v += nv; P.n += ni; P.walls.push(L.S); P.g.setDrawRange(0, P.n); P.m.visible = true; return true;
  }
  tasse(P, va) { // retire des façades d'une réserve et resserre les autres : la place est vraiment rendue
    let v = 0, n = 0; const I = P.i.array; P.walls = P.walls.filter(S => { if (va.has(S)) return false; const [v0, nv] = S.av, [n0, ni] = S.at; if (v0 !== v) for (const [a, s] of [[P.p, 3], [P.nr, 4], [P.c, 4], [P.k, 4]]) a.array.copyWithin(v * s, v0 * s, (v0 + nv) * s); if (v0 !== v || n0 !== n) for (let i = 0; i < ni; i++) I[n + i] = I[n0 + i] - v0 + v; S.av = [v, nv]; S.at = [n, ni]; v += nv; n += ni; return true; });
    P.v = v; P.n = n; for (const [a, s] of [[P.p, 3], [P.nr, 4], [P.c, 4], [P.k, 4]]) { a.clearUpdateRanges(); if (v) { a.addUpdateRange(0, v * s); a.needsUpdate = true; } } P.i.clearUpdateRanges(); if (n) { P.i.addUpdateRange(0, n); P.i.needsUpdate = true; } P.g.setDrawRange(0, n); P.m.visible = n > 0;
  }
  wipe(S) { S.P.i.array.fill(0, S.at[0], S.at[0] + S.at[1]); S.P.i.addUpdateRange(...S.at); S.P.i.needsUpdate = true; }
  alive(L) { return !L.c.dead && L.F === L.c.fac; } // un quartier reconstruit rend ses anciennes façades caduques
  drop(L) { this.live.delete(L.c.x + '/' + L.c.y + '/' + L.k); if (!this.alive(L)) return; L.S = null; L.c.fst.s[L.k] = 0; for (const [a, o, s] of L.saved || []) { a.array.set(s, o); a.addUpdateRange(o, s.length); a.needsUpdate = true; } L.saved = null; }
  sweep(px, pz) {
    this.pos = [px, pz]; if (this.tick % 45) return;
    for (const [k, L] of this.live) if (!this.alive(L)) this.live.delete(k); // sinon tout le quartier quitté resterait en mémoire avec ses murs
    for (const [p, T] of this.todo) if (Math.hypot(p.x - px, p.z - pz) > this.q.photoR * 2 + 40) { this.todo.delete(p); for (const t of T) { const L = this.live.get(t.key); if (L) { L.ask = 0; L.try = -1; } } } // photos d'une rue déjà passée
    if (this.memo.size > 1500) for (const k of this.memo.keys()) { this.memo.delete(k); if (this.memo.size <= 1100) break; }
    if (this.tiles.size > 16 && ![...this.tiles.values()].includes(0)) { this.tiles.clear(); this.grid.clear(); this.n = 0; } // les listes de photos proches sont relues
    let libre = 0; for (const P of this.pages) { const va = P.walls.filter(S => !this.alive(S.L)); if (va.length) { for (const S of va) this.wipe(S); P.walls = P.walls.filter(S => !va.includes(S)); } if (!P.walls.length && P.v) { P.v = P.n = 0; P.g.setDrawRange(0, 0); P.m.visible = false; } let v = PV, n = PI; for (const S of P.walls) { v -= S.av[1]; n -= S.at[1]; } if (v > PV * .3 && n > PI * .3) libre = 1; } // murs déchargés
    if (!this.essai || libre || Math.hypot(px - this.essai[0], pz - this.essai[1]) > 15) { this.essai = [px, pz]; for (const c of this.w.cells.values()) if (c.lod === 0 && c.fst && c.fst.g === c.fac) for (let k = 0, s = c.fst.s; k < s.length; k++) if (s[k] === 2) s[k] = 0; } // murs refusés faute de place : on réessaie tous les 15 m
  }
  paint(c, b, col) { // la couleur mesurée vaut pour tout le bâtiment, même vu de loin
    c.bcol ??= new Map(); if (c.bcol.has(b) || !c.blds) return; c.bcol.set(b, col); const a = c.wallMesh.geometry.attributes.aC, A = a.array, v0 = c.blds[b * 2], v1 = c.blds[b * 2 + 1]; if (!(v1 > v0)) return; const o = [A[v0 * 4], A[v0 * 4 + 1], A[v0 * 4 + 2]]; for (let v = v0; v < v1; v++) if (A[v * 4] === o[0] && A[v * 4 + 1] === o[1] && A[v * 4 + 2] === o[2]) { A[v * 4] = col[0]; A[v * 4 + 1] = col[1]; A[v * 4 + 2] = col[2]; } a.addUpdateRange(v0 * 4, (v1 - v0) * 4); a.needsUpdate = true;
  }
  covered(F, k) { // mur entièrement caché par un autre plus grand, dans le même plan (bâtiment et partie de bâtiment superposés)
    const i = k * 12, ax = F[i], az = F[i + 1], L = Math.hypot(F[i + 2] - ax, F[i + 3] - az), tx = (F[i + 2] - ax) / L, tz = (F[i + 3] - az) / L, y0 = F[i + 4], y1 = y0 + F[i + 5];
    for (let j = 0; j < F.length; j += 12) { if (j === i) continue; const dx = F[j] - ax, dz = F[j + 1] - az, d = dx * tz - dz * tx; if (d > .4 || d < -.12) continue; const ex = F[j + 2] - ax, ez = F[j + 3] - az, d2 = ex * tz - ez * tx; if (d2 > .4 || d2 < -.12) continue; const a = dx * tx + dz * tz, b = ex * tx + ez * tz; if (b <= a || a > .25 || b < L - .25) continue; if (F[j + 4] > y0 + .4 || F[j + 4] + F[j + 5] < y1 - .2) continue; const same = Math.abs(F[j + 5] - F[i + 5]) < .2 && Math.abs(b - a - L) < .3 && Math.abs(d) < .02; if (!same || j < i) return true; } return false;
  }
  attach(L, col) { // le mur dessiné de loin devient uni, ses ornements laissent place à la façade détaillée
    const { c, k } = L, F = c.fac, i = k * 12, g = c.wallMesh.geometry; let a = g.attributes.aP; if (!a) { a = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aP', a); }
    const v0 = F[i + 6], v1 = F[i + 7], v2 = F[i + 8]; for (let v = v0; v < v1; v++) { a.array[v * 4] = 1; for (let j = 0; j < 3; j++) a.array[v * 4 + 1 + j] = col[j] / 255; } a.addUpdateRange(v0 * 4, (v1 - v0) * 4); a.needsUpdate = true;
    if (L.saved) return; L.saved = [[a, v0 * 4, new Float32Array((v1 - v0) * 4)]]; const hide = (at, s, n) => { if (n <= 0) return; L.saved.push([at, s * 3, at.array.slice(s * 3, (s + n) * 3)]); for (let j = 1; j < n; j++) at.array.copyWithin((s + j) * 3, s * 3, s * 3 + 3); at.addUpdateRange(s * 3, n * 3); at.needsUpdate = true; };
    hide(g.attributes.position, v1, v2 - v1); if (c.railMesh) hide(c.railMesh.geometry.attributes.position, F[i + 9], F[i + 10] - F[i + 9]);
  }
}
