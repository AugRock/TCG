// Gestion du monde : demande les morceaux aux workers selon la distance, les affiche, les libère.
import * as THREE from '../vendor/three.js';
import { Dem, demZoom } from './dem.js';
import { hash, clamp, livre, rend } from './geo.js';
import { chunkMat, plain, patch, U, LEAFV, carMaterial } from './materials.js';
import { treeGeo, propGeos, simpleCar, tinyCar } from './models.js';
import { EdgeGrid } from './buildings.js';
import { signAtlas } from './signs.js';
import { correction } from './relief.js';

const CARCOL = ['#c9cbcc', '#8b8f93', '#1d1f22', '#f1f1ee', '#3b4650', '#7a1f1f', '#27446b', '#5b5f58', '#b7a88c', '#e7e7e3', '#2a2c2f', '#596b78'];

const PETIT = /^(table|parasol|bac|bench|bin|bollard|hydrant|bikes|cabinet|postbox|recycling|shelter)/;
export class World {
  constructor(frame, scene, M, q, release, imagery) {
    this.f = frame; this.scene = scene; this.M = M; this.q = q; this.dem = new Dem(frame, demZoom(frame)); this.cells = new Map(); { const d = this.dem, h = d.h.bind(d); d.h = (x, z) => { const c = this.cellAt(x, z); return c?.niv ? h(x, z) + correction(c.niv, x, z) : h(x, z); }; } /* le même terrain aplani que dans les ateliers */ this.nodes = new Map(); this.navs = new Map(); this.cc = ''; this.onNav = null; this.errors = [];
    this.root = new THREE.Group(); scene.add(this.root); this.seq = 0; this.wait = new Map(); this.busy = []; this.queue = []; this.bm = { drop: 0 };
    this.workers = Array.from({ length: q.workers }, () => { const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.load = 0; w.onmessage = e => { const { id, r, err } = e.data, p = this.wait.get(id); if (!p) return; this.wait.delete(id); w.load--; err ? p.no(err) : p.ok(r); }; w.onerror = e => this.errors.push('worker ' + e.message); w.postMessage({ id: 0, type: 'init', fin: q.near > 260, serre: q.map < 1024, villes: Math.max(4, Math.ceil(q.villes / q.workers)), lat: frame.lat, lon: frame.lon, release, imagery }); return w; });
    this.trees = [0, 1, 2, 3].map(l => [0, 1, 2, 3].map(t => treeGeo(t, l & 1, l > 1))); const CK = ['hatch', 'suv', 'sedan', 'van']; this.carGeo = [CK.map(k => simpleCar(k, true)), CK.map(k => simpleCar(k)), CK.map(k => tinyCar(k))]; this.carMat = carMaterial(); this.pool = null; this.spot = null; this.propMat = plain({ vertexColors: true, roughness: .8, metalness: .05, flatShading: true }, 'prop'); this.headMat = plain({ color: 0xfff2dc, roughness: .4 }, 'lampHead');
    this.leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    this.leafDepth.onBeforeCompile = sh => { sh.uniforms.uSeason = U.uSeason; sh.uniforms.uTime = U.uTime; sh.vertexShader = 'attribute vec4 aL;uniform float uSeason,uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + LEAFV); };
    this.leafDepth.customProgramCacheKey = () => 'leafDepth';
  }
  dispose() {
    this.workers.forEach(w => w.terminate()); this.scene.remove(this.root); for (const c of this.cells.values()) this.free(c); for (const n of this.nodes.values()) this.freeNode(n); this.cells.clear(); this.nodes.clear(); this.navs.clear(); this.wait.clear();
    for (const h of [...(this.pool || []).flat(), ...Object.values(this.pp || {})]) h.dispose(); for (const g of [...this.carGeo.flat(), ...this.trees.flat(), ...Object.values(this.pg || {})]) g.dispose?.();
  }
  call(type, args, tx, ty) { const w = this.workers[Math.abs(tx * 7 + ty * 3) % this.workers.length], id = ++this.seq, t0 = performance.now(), st = (this.stat ??= {})[type + (args.z ?? args.lod ?? '')] ??= [0, 0, 0]; w.load++; return new Promise((ok, no) => { const end = f => v => { const d = performance.now() - t0; st[0]++; st[1] += d; st[2] = Math.max(st[2], d); f(v); }; this.wait.set(id, { ok: end(ok), no: end(no) }); w.postMessage({ id, type, ...args }); }); }

  update(px, pz, fx, fz) {
    const q = this.q; this.dem.ensure(px - 400, pz - 400, px + 400, pz + 400);
    // villes
    const s = this.f.tileSize(16), [cx, cy] = this.f.tileAt(16, px, pz), r = Math.ceil(q.far / s), want = [];
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const x = Math.floor(cx) + i, y = Math.floor(cy) + j, [ox, oz] = this.f.tileOrigin(16, x, y), dx = Math.max(ox - px, 0, px - ox - s), dz = Math.max(oz - pz, 0, pz - oz - s), d = Math.hypot(dx, dz); if (d > q.far) continue;
      const k = x + '/' + y, c = this.cells.get(k) || {}, lod = d < q.near ? 0 : d > q.near + 120 || c.lod !== 0 ? 1 : 0, ah = ((ox + s / 2 - px) * fx + (oz + s / 2 - pz) * fz) / (Math.hypot(ox + s / 2 - px, oz + s / 2 - pz) + 1);
      if (!this.cells.has(k)) this.cells.set(k, c); c.k = k; c.x = x; c.y = y; c.want = lod; c.d = d; if (c.lod !== lod && c.pend !== lod) want.push({ p: d * (1.25 - .4 * ah) + (lod ? 250 : 0), run: () => this.loadCell(c, lod), tx: x >> 2, ty: y >> 2 });
    }
    for (const [k, c] of this.cells) if (Math.floor(c.d) >= 0) { const [ox, oz] = this.f.tileOrigin(16, c.x, c.y); if (Math.hypot(ox + s / 2 - px, oz + s / 2 - pz) > q.far + s * 1.6) { this.free(c); this.cells.delete(k); } }
    // terrain : arbre quaternaire
    this.stamp = (this.stamp || 0) + 1; const Z0 = 10, S0 = this.f.tileSize(Z0), [rx, ry] = this.f.tileAt(Z0, px, pz), show = new Set();
    const dist = (z, x, y) => { const S = this.f.tileSize(z), [ox, oz] = this.f.tileOrigin(z, x, y); return Math.hypot(Math.max(ox - px, 0, px - ox - S), Math.max(oz - pz, 0, pz - oz - S)); };
    const node = (z, x, y) => { const k = z + '/' + x + '/' + y; let n = this.nodes.get(k); if (!n) this.nodes.set(k, n = { k, z, x, y }); n.t = this.stamp; return n; };
    const split = (z, d) => z < 16 && d < (z === 15 ? q.near + 130 : this.f.tileSize(z) * .62), ask = n => { if (!n.mesh && !n.pend) want.push({ p: dist(n.z, n.x, n.y) * .6 - (16 - n.z) * 60 - (dist(n.z, n.x, n.y) < 40 ? 200 : 0), run: () => this.loadNode(n), tx: n.x >> n.z - (n.z >= 14 ? 14 : n.z >= 12 ? 11 : 9), ty: n.y >> n.z - (n.z >= 14 ? 14 : n.z >= 12 ? 11 : 9) }); };
    const visit = (z, x, y) => { const n = node(z, x, y), d = dist(z, x, y); if (split(z, d)) { const c = [0, 1, 2, 3].map(i => node(z + 1, x * 2 + (i & 1), y * 2 + (i >> 1))); if (c.every(m => m.mesh)) { c.forEach(m => visit(m.z, m.x, m.y)); return; } if (n.mesh || z < 12) c.forEach(ask); } if (n.mesh) show.add(n); else ask(n); };
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (dist(Z0, Math.floor(rx) + i, Math.floor(ry) + j) < 26000) visit(Z0, Math.floor(rx) + i, Math.floor(ry) + j);
    for (const [k, n] of this.nodes) { if (n.mesh) n.mesh.visible = show.has(n); if (n.t < this.stamp - 12 && !n.pend) { this.freeNode(n); this.nodes.delete(k); } }
    this.link(); this.detail(px, pz);
    // réseau routier pour la carte et la circulation
    const [nx, ny] = this.f.tileAt(14, px, pz); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const x = Math.floor(nx + i * .35), y = Math.floor(ny + j * .35), k = x + '/' + y; if (!this.navs.has(k)) { this.navs.set(k, null); this.call('nav', { x, y }, x, y).then(r => { this.navs.set(k, r); this.cc ||= r.cc; this.onNav?.(r, k); }, e => { this.navs.delete(k); this.errors.push(e); }); } }
    for (const [k, r] of this.navs) if (r) { const [x0, z0, S] = r.box; if (Math.max(x0 - px, px - x0 - S, z0 - pz, pz - z0 - S) > S * 1.1) { this.navs.delete(k); this.onLost?.(r); } } // routes laissées loin derrière
    want.sort((a, b) => a.p - b.p); this.pending = want.length;
    for (const w of want) { const k = Math.abs(w.tx * 7 + w.ty * 3) % this.workers.length; if (this.workers[k].load < 2) w.run(); }
  }
  loadNode(n) {
    n.pend = true; const res = n.z >= 15 ? this.q.map : this.q.map >> 1;
    this.call('terrain', { z: n.z, x: n.x, y: n.y, res }, n.z >= 14 ? n.x >> (n.z - 14) : n.x, n.z >= 14 ? n.y >> (n.z - 14) : n.y).then(r => { n.pend = false; this.buildNode(n, r); }, e => { n.pend = false; this.errors.push(e); });
  }
  buildNode(n, r) {
    const N = 32, K = N + 1, g = new THREE.BufferGeometry(), sk = Math.max(4, r.s * .03), P = [], NR = [], UV = [], I = [];
    for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) { const k = j * K + i; P.push(r.s * i / N, r.h[k] - .09, r.s * j / N); NR.push(r.nr[k * 4] / 127, r.nr[k * 4 + 1] / 127, r.nr[k * 4 + 2] / 127); UV.push(i / N, 1 - j / N); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * K + i; I.push(a, a + K, a + 1, a + 1, a + K, a + K + 1); }
    const rim = []; for (let i = 0; i < N; i++) rim.push(i); for (let j = 0; j < N; j++) rim.push(j * K + N); for (let i = N; i > 0; i--) rim.push(N * K + i); for (let j = N; j > 0; j--) rim.push(j * K); const b0 = K * K; rim.forEach(k => { P.push(P[k * 3], P[k * 3 + 1] - sk, P[k * 3 + 2]); NR.push(NR[k * 3], NR[k * 3 + 1], NR[k * 3 + 2]); UV.push(UV[k * 2], UV[k * 2 + 1]); }); rim.forEach((k, i) => { const m = (i + 1) % rim.length; I.push(k, rim[m], b0 + m, k, b0 + m, b0 + i); });
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(NR, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I);
    const tex = (b, srgb) => { const t = new THREE.CanvasTexture(b); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return rend(t); };
    const m = this.M.terrain(), u = m.userData.u = {}; n.tex = [tex(r.color, true), tex(r.mask, false)]; const old = m.onBeforeCompile; m.onBeforeCompile = (sh, rr) => { old(sh, rr); sh.uniforms.uCol.value = n.tex[0]; sh.uniforms.uWat.value = n.tex[1]; sh.uniforms.uOrtho.value = r.ortho ? 1 : 0; sh.uniforms.uVert.value = this.vert ??= this.f.lat > 42.5 && this.f.lat < 60 && this.f.lon > -11 && this.f.lon < 25 ? 1 : 0; sh.uniforms.uFin.value = u.fin || 0; if (u.mask) { sh.uniforms.uCity.value = 1; sh.uniforms.uMask.value = u.mask; sh.uniforms.uBox.value.copy(u.box); } u.sh = sh; };
    // l'image a son origine en haut : v=0 en haut
    for (let i = 0; i < UV.length / 2; i++) g.attributes.uv.setY(i, 1 - g.attributes.uv.getY(i));
    n.mesh = new THREE.Mesh(g, m); n.mesh.position.set(r.ox, 0, r.oz); n.mesh.receiveShadow = true; n.mesh.visible = false; n.ortho = r.ortho; n.w = r.s; this.root.add(n.mesh); n.mesh.updateMatrixWorld(); n.mesh.matrixAutoUpdate = false; this.ortho ||= r.ortho;
  }
  link() { // relie le terrain fin et la ville détaillée posée dessus
    for (const c of this.cells.values()) {
      const n = this.nodes.get('16/' + c.x + '/' + c.y), vis = !!n?.mesh?.visible, full = c.lod === 0 && vis; let trou = !vis; for (let z = 15; z > 9 && trou; z--) if (this.nodes.get(z + '/' + (c.x >> (16 - z)) + '/' + (c.y >> (16 - z)))?.mesh?.visible) trou = false; c.ok = full; if (c.ground) c.ground.visible = vis || trou; // sans relief chargé dessous, le sol des rues s'affiche seul
      c.photo = null; for (let z = 16; z > 12 && !c.photo; z--) { const m = this.nodes.get(z + '/' + (c.x >> (16 - z)) + '/' + (c.y >> (16 - z))); if (m?.mesh && m.ortho) c.photo = m; } // vraie couleur des toits
      if (c.roofU) { const n = c.photo; c.roofU.uCol.value = n ? n.tex[0] : null; n ? c.roofU.uBoxO.value.set(n.mesh.position.x, n.mesh.position.z, 1 / n.w, 1) : c.roofU.uBoxO.value.set(0, 0, 0, 0); }
      if (n?.mesh) { n.fond ??= n.mesh.geometry; const g = full && c.land || n.fond; if (n.mesh.geometry !== g) n.mesh.geometry = g; } // de près, le sol cousu aux routes remplace la grille
      if (n?.mesh) { const u = n.mesh.material.userData.u, on = full ? c.maskTex : null; if (u.mask !== on) { u.mask = on; u.box = on ? new THREE.Vector4(c.ox, c.oz, 1 / c.s, 0) : null; u.fin = on && c.land ? 1 : 0; if (u.sh) { u.sh.uniforms.uFin.value = u.fin; u.sh.uniforms.uCity.value = on ? 1 : 0; u.sh.uniforms.uMask.value = on; if (on) u.sh.uniforms.uBox.value.copy(u.box); } } }
    }
  }
  freeNode(n) { if (n.mesh) { this.root.remove(n.mesh); (n.fond || n.mesh.geometry).dispose(); n.fond = null; n.mesh.material.dispose(); n.tex.forEach(t => { t.image?.close?.(); t.dispose(); }); n.mesh = null; } }
  loadCell(c, lod) { c.pend = lod; this.call('city', { x: c.x, y: c.y, lod }, c.x >> 2, c.y >> 2).then(r => { if (c.pend === lod) c.pend = undefined; if (c.dead || c.want !== lod && c.lod !== undefined) return; this.buildCell(c, r, lod); }, e => { c.pend = undefined; c.fail = (c.fail || 0) + 1; if (c.fail > 2) c.lod = lod; this.errors.push(e); }); }

  geo(d, attrs, garde = '') { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nr, 4, true)); for (const [n, k, s, nm] of attrs) g.setAttribute(n, new THREE.BufferAttribute(d[k], s, nm)); g.setIndex(new THREE.BufferAttribute(d.i, 1)); g.computeBoundingSphere(); for (const k in g.attributes) if (!garde.includes(k)) livre(g.attributes[k]); livre(g.index); return g; }
  buildCell(c, d, lod) {
    if (this.spot && d.cars?.length) { const o = []; for (let i = 0; i < d.cars.length; i += 5) if (Math.hypot(d.cars[i] - this.spot[0], d.cars[i + 2] - this.spot[1]) > this.spot[2]) o.push(...d.cars.slice(i, i + 5)); d.cars = o; }
    const old = c.group, G = new THREE.Group(), M = this.M; G.position.set(d.ox, 0, d.oz); c.ox = d.ox; c.oz = d.oz; c.s = d.s; this.cc = d.cc || this.cc;
    let mask = null; if (d.mask) { mask = new THREE.DataTexture(new Uint8Array(d.mask.buffer), 512, 512, THREE.RGBAFormat); mask.magFilter = THREE.LinearFilter; mask.minFilter = THREE.LinearMipmapLinearFilter; mask.generateMipmaps = true; mask.needsUpdate = true; rend(mask); }
    const none = this.noMask ??= (() => { const t = new THREE.DataTexture(new Uint8Array([0, 60, 0, 255]), 1, 1); t.needsUpdate = true; return t; })();
    const add = (g, m, o = {}) => { const h = new THREE.Mesh(g, m); h.castShadow = !!o.cast; h.receiveShadow = o.recv !== false; if (o.chunk) { h.material = chunkMat(m, o.chunk); h.userData.ownMat = true; } (o.to || G).add(h); return h; };
    const CU = { uMask: { value: mask || none }, uBox: { value: new THREE.Vector4(d.ox, d.oz, 1 / d.s, 0) } }, PH = c.roofU = { uCol: { value: null }, uBoxO: { value: new THREE.Vector4() } };
    const BA = [['uv', 'uv', 2], ['aW', 'w', 4], ['aC', 'c', 4, true]];
    const wm = d.wall.n ? add(this.geo(d.wall, BA, lod ? '' : 'position aC'), M.wall, { cast: !lod, chunk: CU }) : null; if (d.roof.n) add(this.geo(d.roof, BA), M.roof, { cast: !lod, chunk: PH }); const rm = d.rail ? add(this.geo(d.rail, BA, lod ? '' : 'position'), M.rail) : null; let sm = null;
    if (lod === 0) {
      const gr = new THREE.Group(); G.add(gr); c.nextGround = gr;
      if (d.land) { const l = new THREE.BufferGeometry(), uv = new Float32Array(d.land.n * 2); for (let i = 0; i < d.land.n; i++) { uv[i * 2] = d.land.pos[i * 3] / d.s; uv[i * 2 + 1] = d.land.pos[i * 3 + 2] / d.s; } l.setAttribute('position', new THREE.BufferAttribute(d.land.pos, 3)); l.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); l.setIndex(new THREE.BufferAttribute(d.land.i, 1)); l.computeBoundingSphere(); livre(l.attributes.position); livre(l.attributes.uv); livre(l.index); c.nextLand = l; }
      if (d.ground.n) add(this.geo(d.ground, [['aK', 'k', 1]]), M.ground, { chunk: CU, to: gr }); if (d.marks) add(this.geo(d.marks, [['aK', 'k', 1]]), M.marks, { chunk: CU, to: gr }).renderOrder = 1;
      if (d.water) { const w = add(this.geo(d.water, []), M.water, { to: gr }); w.castShadow = false; }
      this.props(G, d, add); if (d.signs.length) sm = signAtlas(G, d, this.q.map < 1024 ? .6 : 1);
      const cg = new EdgeGrid(16); for (let i = 0; i < d.edges.length; i += 4) cg.add(d.edges[i], d.edges[i + 1], d.edges[i + 2], d.edges[i + 3], 0);
      for (let i = 0; i < d.trees.length; i += 7) if (d.trees[i + 4] % 4 < 3) { const x = d.trees[i], z = d.trees[i + 2], r = .22; cg.add(x - r, z - r, x + r, z - r, 1); cg.add(x + r, z - r, x + r, z + r, 1); cg.add(x + r, z + r, x - r, z + r, 1); cg.add(x - r, z + r, x - r, z - r, 1); }
      for (let i = 0; i < d.cars.length; i += 5) { const x = d.cars[i], z = d.cars[i + 2], a = d.cars[i + 3], cx = Math.cos(a), cz = -Math.sin(a), P = [[-2.1, -.85], [2.1, -.85], [2.1, .85], [-2.1, .85]].map(([u, v]) => [x + cx * u - cz * v, z + cz * u + cx * v]); for (let k = 0; k < 4; k++) cg.add(P[k][0], P[k][1], P[(k + 1) % 4][0], P[(k + 1) % 4][1], 2); }
      const pg = d.para?.length ? new EdgeGrid(16) : null; if (pg) for (let i = 0; i < d.para.length; i += 5) pg.add(d.para[i], d.para[i + 1], d.para[i + 2], d.para[i + 3], d.para[i + 4]);
      c.next = { niv: d.niv, par: pg, col: cg, surf: d.surf, decks: d.decks, lamps: d.lamps, walks: d.walks, sits: d.sits, wk: null, fac: wm && d.fac, blds: d.blds, bcol: null, wallMesh: wm, railMesh: rm, signMesh: sm };
    } else c.next = { niv: d.niv, par: null, col: null, surf: null, decks: null, fac: null, walks: null, sits: null, wk: null, blds: null, bcol: null, wallMesh: null, railMesh: null, signMesh: null, fst: null };
    this.plant(G, d, lod);
    if (old) { this.root.remove(old); this.freeGroup(old); } c.maskTex?.dispose(); c.group = G; c.lod = lod; c.maskTex = mask; c.ground = c.nextGround; c.nextGround = null; const vieux = c.land; c.land = c.nextLand || null; c.nextLand = null; Object.assign(c, c.next); if (lod) c.lamps = null;
    G.traverse(o => { o.updateMatrix(); o.matrixAutoUpdate = false; }); G.updateMatrixWorld(true); this.root.add(G); this.link(); vieux?.dispose();
  }
  plant(G, d, lod) {
    const by = Array.from({ length: 8 }, () => []), m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3(); for (let i = 0; i < d.trees.length; i += 7) by[d.trees[i + 4]].push(i);
    by.forEach((l, t8) => { const t = t8 & 3, bas = lod || t8 > 3; if (!l.length || lod && t === 3) return; const src = this.trees[(bas ? 1 : 0) + (U.uSeason.value > .75 ? 2 : 0)][t], g = new THREE.BufferGeometry(); for (const k in src.attributes) g.setAttribute(k, src.attributes[k]); const sd = new Float32Array(l.length), h = new THREE.InstancedMesh(g, this.M.leaves, l.length);
      l.forEach((i, n) => { const k = d.trees[i + 3], e = d.trees[i + 5]; sd[n] = (e * 7.3) % 1; q.setFromAxisAngle(Y, e * 40); v.set(d.trees[i] - d.ox, d.trees[i + 1], d.trees[i + 2] - d.oz); const w = d.trees[i + 6]; s.set(w * (.92 + e % .16), k * (.95 + (e * 3) % .12), w * (.92 + e % .16)); h.setMatrixAt(n, m.compose(v, q, s)); }); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 1)); h.castShadow = !lod; h.receiveShadow = !lod; h.customDepthMaterial = this.leafDepth; G.add(h); });
  }
  inst(G, g, mat, a, st, d, cast, tint) { const n = a.length / st, h = new THREE.InstancedMesh(g, mat, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color(); for (let i = 0; i < n; i++) { q.setFromAxisAngle(Y, a[i * st + 3]); h.setMatrixAt(i, m.compose(v.set(a[i * st] - d.ox, a[i * st + 1], a[i * st + 2] - d.oz), q, s)); if (tint) h.setColorAt(i, c.set(tint(a[i * st + 4]))); } h.castShadow = cast; h.receiveShadow = true; G.add(h); return h; }
  props(G, d) {
    this.pg ??= propGeos(d.cc); G.userData.petit = {}; for (const k in d.props) if (this.pg[k]) { if (PETIT.test(k)) { G.userData.petit[k] = d.props[k]; continue; } this.inst(G, this.pg[k], this.propMat, d.props[k], 4, d, true); if (k === 'lamp') this.inst(G, this.pg.lampHead, this.headMat, d.props[k], 4, d, false); }
    const P = []; for (let i = 0; i < d.cars.length; i += 5) { const h = d.cars[i + 4], k = h < .5 ? 0 : h < .74 ? 1 : h < .93 ? 2 : 3, a = d.cars[i + 3], c = Math.cos(a), s = Math.sin(a), [x, y, z] = [d.cars[i], d.cars[i + 1], d.cars[i + 2]]; P.push({ x, z, k, m: [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1], c: new THREE.Color(k === 3 ? '#ecebe6' : CARCOL[Math.floor((h * 97) % 1 * CARCOL.length)]) }); } G.userData.park = P; this.carsDirty = true;
  }
  // Dégage les voitures garées autour d'un point (départ, remise sur la route), même dans les morceaux de ville déjà construits
  clear(x, z, r = 11) {
    this.spot = [x, z, r]; for (const c of this.cells.values()) {
      const u = c.group?.userData; if (!u?.park) continue; const n = u.park.length; u.park = u.park.filter(p => Math.hypot(p.x - x, p.z - z) > r); if (u.park.length === n) continue; this.carsDirty = true;
      if (c.col) for (const [k, l] of c.col.m) c.col.m.set(k, l.filter(e => e[4] !== 2 || Math.hypot((e[0] + e[2]) / 2 - x, (e[1] + e[3]) / 2 - z) > r + 2.3));
    }
  }
  // voitures garées : trois niveaux de détail selon la distance, regroupées par modèle
  detail(px, pz) {
    const MAX = [[10, 6, 6, 4], [110, 60, 50, 30], [1100, 560, 460, 200]];
    if (!this.pool) this.pool = this.carGeo.map((L, l) => L.map((g, k) => { const h = new THREE.InstancedMesh(g, this.carMat, MAX[l][k]); h.setColorAt(0, new THREE.Color()); h.count = 0; h.castShadow = l < 2; h.receiveShadow = l < 2; h.frustumCulled = false; this.root.add(h); return h; }));
    if (!this.carsDirty && this.dp && Math.hypot(px - this.dp[0], pz - this.dp[1]) < 5) return; this.carsDirty = false; this.dp = [px, pz];
    const far = Math.min(620, this.q.near + 160), L = []; for (const c of this.cells.values()) if (c.group && c.lod === 0) for (const p of c.group.userData.park || []) { const d = Math.hypot(p.x - px, p.z - pz); if (d < far) L.push([d, p]); } L.sort((a, b) => a[0] - b[0]);
    const n = MAX.map(() => [0, 0, 0, 0]); for (const [d, p] of L) { let l = d < 40 ? 0 : d < 105 ? 1 : 2; while (l < 3 && n[l][p.k] >= MAX[l][p.k]) l++; if (l > 2) continue; const h = this.pool[l][p.k], i = n[l][p.k]++; h.instanceMatrix.array.set(p.m, i * 16); h.instanceColor.array.set([p.c.r, p.c.g, p.c.b], i * 3); }
    this.petits(px, pz); this.pool.forEach((L, l) => L.forEach((h, k) => { h.count = n[l][k]; for (const a of [h.instanceMatrix, h.instanceColor]) { a.clearUpdateRanges(); a.addUpdateRange(0, h.count * a.itemSize); a.needsUpdate = true; } }));
  }
  // petit mobilier (tables, bancs, poubelles…) : dessiné seulement autour de la voiture
  petits(px, pz) {
    const o = {}; for (const c of this.cells.values()) if (c.group && c.lod === 0) { const P = c.group.userData.petit; for (const k in P) { const a = P[k], R = /parasol|shelter/.test(k) ? 230 : 135, l = o[k] ??= []; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - px) < R && Math.abs(a[i + 2] - pz) < R && l.length < 2400) l.push(a[i], a[i + 1], a[i + 2], a[i + 3]); } }
    this.pp ??= {}; for (const k of new Set([...Object.keys(this.pp), ...Object.keys(o)])) {
      const l = o[k] || [], n = l.length / 4; let h = this.pp[k]; if (n && (!h || h.instanceMatrix.count < n)) { if (h) { this.root.remove(h); h.dispose(); } h = this.pp[k] = new THREE.InstancedMesh(this.pg[k], this.propMat, Math.max(16, Math.ceil(n * 1.4))); h.frustumCulled = false; h.castShadow = h.receiveShadow = true; this.root.add(h); }
      if (!h) continue; const M = h.instanceMatrix.array; for (let i = 0; i < n; i++) { const c = Math.cos(l[i * 4 + 3]), s = Math.sin(l[i * 4 + 3]); M.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, l[i * 4], l[i * 4 + 1], l[i * 4 + 2], 1], i * 16); } h.count = n; h.visible = n > 0; h.instanceMatrix.needsUpdate = true;
    }
  }
  freeGroup(g) { g.traverse(o => { if (o.isMesh) { if (o.userData.ownMat) o.material.dispose(); if (o.isInstancedMesh) o.dispose(); if (!Object.values(this.pg || {}).includes(o.geometry)) { const g = o.geometry; if (!o.isInstancedMesh) g.dispose(); else if (g.attributes.aSeed) { for (const k of Object.keys(g.attributes)) if (k !== 'aSeed') g.deleteAttribute(k); g.dispose(); } } if (o.userData.own) { o.material.map?.dispose(); o.material.dispose(); } } }); }
  free(c) { c.dead = true; this.carsDirty = true; if (c.group) { this.root.remove(c.group); this.freeGroup(c.group); c.group = null; } c.maskTex?.dispose(); if (c.land) { const n = this.nodes.get('16/' + c.x + '/' + c.y); if (n?.mesh && n.fond) n.mesh.geometry = n.fond; c.land.dispose(); c.land = null; }
    c.group = c.niv = c.maskTex = c.ground = c.roofU = c.photo = c.col = c.par = c.surf = c.decks = c.lamps = c.walks = c.sits = c.wk = c.fac = c.fst = c.blds = c.bcol = c.wallMesh = c.railMesh = c.signMesh = c.next = null; }

  cellAt(x, z) { const [a, b] = this.f.tileAt(16, x, z); return this.cells.get(Math.floor(a) + '/' + Math.floor(b)); }
  // Hauteur et nature du sol sous un point ; y sert à choisir entre le pont et ce qui passe dessous
  ground(x, z, y = 1e9) {
    let h = this.dem.h(x, z), k = 3; const c = this.cellAt(x, z);
    if (c?.surf) { const i = clamp((x - c.ox) / c.s * 512 | 0, 0, 511), j = clamp((z - c.oz) / c.s * 512 | 0, 0, 511); k = c.surf[j * 512 + i]; if (k === 2) h += .13; else if (k === 4) h = Math.min(this.dem.water(x, z), h) - .5; }
    const D = c?.decks; if (D) for (const d of D) { const P = d.p; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz; if (Math.abs(x - a[0]) > 20 || Math.abs(z - a[1]) > 20) continue; const t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; if (t < -.05 || t > 1.05) { const v = t < 0 ? a : b; if (i === (t < 0 ? 1 : P.length - 1) || Math.hypot(x - v[0], z - v[1]) > Math.min(v[3], v[4])) continue; } /* l'extérieur d'un virage fait partie du tablier */ else { const o = ((z - a[1]) * dx - (x - a[0]) * dz) / Math.sqrt(l2); if (Math.abs(o) > 45) continue; const u = clamp(t, 0, 1); if (o < -(a[3] + (b[3] - a[3]) * u) || o > a[4] + (b[4] - a[4]) * u) continue; } const g = a[2] + (b[2] - a[2]) * clamp(t, 0, 1) + .02; if (g < y + 1.2 && (g > h || k === 4)) { h = g; k = 3; } } }
    return [h, k];
  }
  // y donné (la voiture) : sur un tablier, on ignore ce qui est dessous et on bute contre les garde-corps à sa hauteur
  collide(x, z, r, fn, y) { const haut = y !== undefined && y - this.dem.h(x, z) > 2.6; this.monu?.near(x, z, r, fn); const s = new Set(); for (const i of [0, -90, 90]) for (const j of [0, -90, 90]) { const c = this.cellAt(x + i, z + j); /* un bâtiment à cheval est rangé dans une seule case */ if (c?.col && !s.has(c)) { s.add(c); if (!haut) c.col.near(x, z, r, fn); if (y !== undefined) c.par?.near(x, z, r, e => { if (Math.abs(e[4] - y) < 2.2) fn(e); }); } } }
}
