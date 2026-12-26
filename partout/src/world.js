// Gestion du monde : demande les morceaux aux workers selon la distance, les affiche, les libère.
import * as THREE from '../vendor/three.js';
import { Dem } from './dem.js';
import { hash, clamp } from './geo.js';
import { perChunk, plain, patch, U } from './materials.js';
import { treeGeo, propGeos, simpleCar } from './models.js';
import { EdgeGrid } from './buildings.js';
import { signAtlas } from './signs.js';

const CARCOL = ['#c9cbcc', '#8b8f93', '#1d1f22', '#f1f1ee', '#3b4650', '#7a1f1f', '#27446b', '#5b5f58', '#b7a88c', '#e7e7e3', '#2a2c2f', '#596b78'];
const KINDS = ['hatch', 'suv', 'sedan', 'hatch', 'van'];

export class World {
  constructor(frame, scene, M, q, release, imagery) {
    this.f = frame; this.scene = scene; this.M = M; this.q = q; this.dem = new Dem(frame, 13); this.cells = new Map(); this.nodes = new Map(); this.navs = new Map(); this.cc = ''; this.onNav = null; this.errors = [];
    this.root = new THREE.Group(); scene.add(this.root); this.seq = 0; this.wait = new Map(); this.busy = []; this.queue = []; this.bm = { drop: 0 };
    this.workers = Array.from({ length: q.workers }, () => { const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.load = 0; w.onmessage = e => { const { id, r, err } = e.data, p = this.wait.get(id); if (!p) return; this.wait.delete(id); w.load--; err ? p.no(err) : p.ok(r); }; w.onerror = e => this.errors.push('worker ' + e.message); w.postMessage({ id: 0, type: 'init', lat: frame.lat, lon: frame.lon, release, imagery }); return w; });
    this.trees = [0, 1].map(l => [0, 1, 2, 3].map(t => treeGeo(t, l))); this.cars = KINDS.slice(0, 3).concat('van').map(k => simpleCar(k)); this.fine = this.cars.map((_, k) => simpleCar(['hatch', 'suv', 'sedan', 'van'][k], true)); this.pool = null; this.clear = null; this.carMat = plain({ vertexColors: true, roughness: .32, metalness: .25 }, 'car'); this.propMat = plain({ vertexColors: true, roughness: .7, metalness: .1 }, 'prop'); this.headMat = plain({ color: 0xfff2dc, roughness: .4 }, 'lampHead');
    const L = M.leaves; this.leafDepth = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: .4, side: THREE.DoubleSide }), { key: 'leafDepth' });
    this.leafDepth.onBeforeCompile = sh => { Object.assign(sh.uniforms, { uL: { value: M.textures.fol }, uSeason: U.uSeason }); sh.vertexShader = 'attribute vec4 aL;varying vec3 vQ;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ=vec3(uv,aL.x);').replace('#include <uv_vertex>', '#include <uv_vertex>'); sh.fragmentShader = 'precision highp sampler2DArray;uniform sampler2DArray uL;uniform float uSeason;varying vec3 vQ;\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', 'float ly=vQ.z;if(ly>-.5){if(ly<.5&&uSeason>.75)ly=1.;if(texture(uL,vec3(vQ.xy,ly)).a<.4)discard;}'); };
    this.leafDepth.customProgramCacheKey = () => 'leafDepth';
  }
  dispose() { this.workers.forEach(w => w.terminate()); this.scene.remove(this.root); for (const c of this.cells.values()) this.free(c); for (const n of this.nodes.values()) this.freeNode(n); }
  call(type, args, tx, ty) { const w = this.workers[Math.abs(tx * 7 + ty * 3) % this.workers.length], id = ++this.seq; w.load++; return new Promise((ok, no) => { this.wait.set(id, { ok, no }); w.postMessage({ id, type, ...args }); }); }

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
    const split = (z, d) => z < 16 && d < (z === 15 ? q.near + 130 : this.f.tileSize(z) * .62), ask = n => { if (!n.mesh && !n.pend) want.push({ p: dist(n.z, n.x, n.y) * .6 - (16 - n.z) * 60, run: () => this.loadNode(n), tx: n.z >= 14 ? n.x >> (n.z - 14) : n.x, ty: n.z >= 14 ? n.y >> (n.z - 14) : n.y }); };
    const visit = (z, x, y) => { const n = node(z, x, y), d = dist(z, x, y); if (split(z, d)) { const c = [0, 1, 2, 3].map(i => node(z + 1, x * 2 + (i & 1), y * 2 + (i >> 1))); if (c.every(m => m.mesh)) { c.forEach(m => visit(m.z, m.x, m.y)); return; } if (n.mesh || z < 12) c.forEach(ask); } if (n.mesh) show.add(n); else ask(n); };
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (dist(Z0, Math.floor(rx) + i, Math.floor(ry) + j) < 26000) visit(Z0, Math.floor(rx) + i, Math.floor(ry) + j);
    for (const [k, n] of this.nodes) { if (n.mesh) n.mesh.visible = show.has(n); if (n.t < this.stamp - 12 && !n.pend) { this.freeNode(n); this.nodes.delete(k); } }
    this.link(); this.detail(px, pz);
    // réseau routier pour la carte et la circulation
    const [nx, ny] = this.f.tileAt(14, px, pz); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const x = Math.floor(nx + i * .35), y = Math.floor(ny + j * .35), k = x + '/' + y; if (!this.navs.has(k)) { this.navs.set(k, null); this.call('nav', { x, y }, x, y).then(r => { this.navs.set(k, r); this.cc ||= r.cc; this.onNav?.(r, k); }, e => { this.navs.delete(k); this.errors.push(e); }); } }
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
    const tex = (b, srgb) => { const t = new THREE.CanvasTexture(b); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t; };
    const m = this.M.terrain(), u = m.userData.u = {}; n.tex = [tex(r.color, true), tex(r.mask, false)]; const old = m.onBeforeCompile; m.onBeforeCompile = (sh, rr) => { old(sh, rr); sh.uniforms.uCol.value = n.tex[0]; sh.uniforms.uWat.value = n.tex[1]; sh.uniforms.uOrtho.value = r.ortho ? 1 : 0; if (u.mask) { sh.uniforms.uCity.value = 1; sh.uniforms.uMask.value = u.mask; sh.uniforms.uBox.value.copy(u.box); } u.sh = sh; };
    // l'image a son origine en haut : v=0 en haut
    for (let i = 0; i < UV.length / 2; i++) g.attributes.uv.setY(i, 1 - g.attributes.uv.getY(i));
    n.mesh = new THREE.Mesh(g, m); n.mesh.position.set(r.ox, 0, r.oz); n.mesh.receiveShadow = true; n.mesh.visible = false; n.ortho = r.ortho; this.root.add(n.mesh); n.mesh.updateMatrixWorld(); n.mesh.matrixAutoUpdate = false; this.ortho ||= r.ortho;
  }
  link() { // relie le terrain fin et la ville détaillée posée dessus
    for (const c of this.cells.values()) {
      const n = this.nodes.get('16/' + c.x + '/' + c.y), vis = !!n?.mesh?.visible, full = c.lod === 0 && vis; if (c.ground) c.ground.visible = vis;
      if (n?.mesh) { const u = n.mesh.material.userData.u, on = full ? c.maskTex : null; if (u.mask !== on) { u.mask = on; u.box = on ? new THREE.Vector4(c.ox, c.oz, 1 / c.s, 0) : null; if (u.sh) { u.sh.uniforms.uCity.value = on ? 1 : 0; u.sh.uniforms.uMask.value = on; if (on) u.sh.uniforms.uBox.value.copy(u.box); } } }
    }
  }
  freeNode(n) { if (n.mesh) { this.root.remove(n.mesh); n.mesh.geometry.dispose(); n.mesh.material.dispose(); n.tex.forEach(t => { t.image?.close?.(); t.dispose(); }); n.mesh = null; } }
  loadCell(c, lod) { c.pend = lod; this.call('city', { x: c.x, y: c.y, lod }, c.x >> 2, c.y >> 2).then(r => { if (c.pend === lod) c.pend = undefined; if (c.dead || c.want !== lod && c.lod !== undefined) return; this.buildCell(c, r, lod); }, e => { c.pend = undefined; c.fail = (c.fail || 0) + 1; if (c.fail > 2) c.lod = lod; this.errors.push(e); }); }

  geo(d, attrs) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nr, 4, true)); for (const [n, k, s, nm] of attrs) g.setAttribute(n, new THREE.BufferAttribute(d[k], s, nm)); g.setIndex(new THREE.BufferAttribute(d.i, 1)); return g; }
  buildCell(c, d, lod) {
    if (this.clear && d.cars?.length) { const o = []; for (let i = 0; i < d.cars.length; i += 5) if (Math.hypot(d.cars[i] - this.clear[0], d.cars[i + 2] - this.clear[1]) > 6.5) o.push(...d.cars.slice(i, i + 5)); d.cars = o; }
    const old = c.group, G = new THREE.Group(), M = this.M; G.position.set(d.ox, 0, d.oz); c.ox = d.ox; c.oz = d.oz; c.s = d.s; this.cc = d.cc || this.cc;
    let mask = null; if (d.mask) { mask = new THREE.DataTexture(new Uint8Array(d.mask.buffer), 512, 512, THREE.RGBAFormat); mask.magFilter = THREE.LinearFilter; mask.minFilter = THREE.LinearMipmapLinearFilter; mask.generateMipmaps = true; mask.needsUpdate = true; }
    const none = this.noMask ??= (() => { const t = new THREE.DataTexture(new Uint8Array([0, 60, 0, 255]), 1, 1); t.needsUpdate = true; return t; })();
    const add = (g, m, o = {}) => { const h = new THREE.Mesh(g, m); h.castShadow = !!o.cast; h.receiveShadow = o.recv !== false; if (o.chunk) perChunk(h, mask || none, d.ox, d.oz, d.s); (o.to || G).add(h); return h; };
    const BA = [['uv', 'uv', 2], ['aW', 'w', 4], ['aC', 'c', 4, true]];
    if (d.wall.n) add(this.geo(d.wall, BA), M.wall, { cast: !lod, chunk: 1 }); if (d.roof.n) add(this.geo(d.roof, BA), M.roof, { cast: !lod }); if (d.rail) add(this.geo(d.rail, BA), M.rail);
    if (lod === 0) {
      const gr = new THREE.Group(); G.add(gr); c.nextGround = gr;
      if (d.ground.n) add(this.geo(d.ground, [['aK', 'k', 1]]), M.ground, { chunk: 1, to: gr }); if (d.marks) add(this.geo(d.marks, [['aK', 'k', 1]]), M.marks, { chunk: 1, to: gr }).renderOrder = 1;
      if (d.water) { const w = add(this.geo(d.water, []), M.water, { to: gr }); w.castShadow = false; }
      this.props(G, d, add); if (d.signs.length) signAtlas(G, d, U);
      const cg = new EdgeGrid(16); for (let i = 0; i < d.edges.length; i += 4) cg.add(d.edges[i], d.edges[i + 1], d.edges[i + 2], d.edges[i + 3], 0);
      for (let i = 0; i < d.trees.length; i += 6) if (d.trees[i + 4] < 3) { const x = d.trees[i], z = d.trees[i + 2], r = .22; cg.add(x - r, z - r, x + r, z - r, 1); cg.add(x + r, z - r, x + r, z + r, 1); cg.add(x + r, z + r, x - r, z + r, 1); cg.add(x - r, z + r, x - r, z - r, 1); }
      for (let i = 0; i < d.cars.length; i += 5) { const x = d.cars[i], z = d.cars[i + 2], a = d.cars[i + 3], cx = Math.cos(a), cz = -Math.sin(a), P = [[-2.1, -.85], [2.1, -.85], [2.1, .85], [-2.1, .85]].map(([u, v]) => [x + cx * u - cz * v, z + cz * u + cx * v]); for (let k = 0; k < 4; k++) cg.add(P[k][0], P[k][1], P[(k + 1) % 4][0], P[(k + 1) % 4][1], 1); }
      c.next = { col: cg, surf: d.surf, decks: d.decks, lamps: d.lamps };
    } else c.next = { col: null, surf: null, decks: null };
    this.plant(G, d, lod);
    if (old) { this.root.remove(old); this.freeGroup(old); } c.maskTex?.dispose(); c.group = G; c.lod = lod; c.maskTex = mask; c.ground = c.nextGround; c.nextGround = null; Object.assign(c, c.next); if (lod) c.lamps = null;
    G.traverse(o => { o.updateMatrix(); o.matrixAutoUpdate = false; }); G.updateMatrixWorld(true); this.root.add(G); this.link();
  }
  plant(G, d, lod) {
    const by = [[], [], [], []], m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3(); for (let i = 0; i < d.trees.length; i += 6) by[d.trees[i + 4]].push(i);
    by.forEach((l, t) => { if (!l.length || lod && t === 3) return; const src = this.trees[lod ? 1 : 0][t], g = new THREE.BufferGeometry(); for (const k in src.attributes) g.setAttribute(k, src.attributes[k]); g.setIndex(src.index); const sd = new Float32Array(l.length), h = new THREE.InstancedMesh(g, this.M.leaves, l.length);
      l.forEach((i, n) => { const k = d.trees[i + 3], e = d.trees[i + 5]; sd[n] = (e * 7.3) % 1; q.setFromAxisAngle(Y, e * 40); v.set(d.trees[i] - d.ox, d.trees[i + 1], d.trees[i + 2] - d.oz); s.set(k * (.9 + e % .2), k * (.92 + (e * 3) % .25), k * (.9 + e % .2)); h.setMatrixAt(n, m.compose(v, q, s)); }); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 1)); h.castShadow = !lod; h.receiveShadow = !lod; h.customDepthMaterial = this.leafDepth; G.add(h); });
  }
  inst(G, g, mat, a, st, d, cast, tint) { const n = a.length / st, h = new THREE.InstancedMesh(g, mat, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color(); for (let i = 0; i < n; i++) { q.setFromAxisAngle(Y, a[i * st + 3]); h.setMatrixAt(i, m.compose(v.set(a[i * st] - d.ox, a[i * st + 1], a[i * st + 2] - d.oz), q, s)); if (tint) h.setColorAt(i, c.set(tint(a[i * st + 4]))); } h.castShadow = cast; h.receiveShadow = true; G.add(h); return h; }
  props(G, d) {
    this.pg ??= propGeos(d.cc); for (const k in d.props) if (this.pg[k]) { this.inst(G, this.pg[k], this.propMat, d.props[k], 4, d, true); if (k === 'lamp') this.inst(G, this.pg.lampHead, this.headMat, d.props[k], 4, d, false); }
    const by = [[], [], [], []]; for (let i = 0; i < d.cars.length; i += 5) { const h = d.cars[i + 4], k = h < .5 ? 0 : h < .74 ? 1 : h < .93 ? 2 : 3; by[k].push(...d.cars.slice(i, i + 5)); } G.userData.park = []; by.forEach((a, k) => { if (!a.length) return; const tint = h => k === 3 ? '#ecebe6' : CARCOL[Math.floor((h * 97) % 1 * CARCOL.length)], m = this.inst(G, this.cars[k], this.carMat, a, 5, d, true, tint); for (let i = 0; i < a.length; i += 5) G.userData.park.push({ x: a[i], y: a[i + 1], z: a[i + 2], a: a[i + 3], k, m, i: i / 5, c: tint(a[i + 4]) }); });
  }
  // voitures garées proches : remplacées par le modèle détaillé
  detail(px, pz) {
    const N = 14, m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), nil = new THREE.Matrix4().makeScale(0, 0, 0), C = new THREE.Color();
    if (!this.pool) { this.pool = this.fine.map(g => { const h = new THREE.InstancedMesh(g, this.carMat, N); h.setColorAt(0, C); h.count = 0; h.castShadow = h.receiveShadow = true; h.frustumCulled = false; this.root.add(h); return h; }); this.shown = new Set(); }
    const L = []; for (const c of this.cells.values()) if (c.group && c.lod === 0 && c.d < 60) for (const p of c.group.userData.park || []) { const d = Math.hypot(p.x - px, p.z - pz); if (d < 48) L.push([d, p]); } L.sort((a, b) => a[0] - b[0]);
    const now = new Set(), n = [0, 0, 0, 0]; for (const [, p] of L) if (n[p.k] < N) { n[p.k]++; now.add(p); }
    const put = (p, on) => { p.m.setMatrixAt(p.i, on ? m.compose(v.set(p.x - p.m.parent.position.x, p.y, p.z - p.m.parent.position.z), q.setFromAxisAngle(Y, p.a), one) : nil); p.m.instanceMatrix.needsUpdate = true; };
    let ch = now.size !== this.shown.size; for (const p of this.shown) if (!now.has(p)) { ch = true; if (p.m.parent) put(p, true); } for (const p of now) if (!this.shown.has(p)) { ch = true; put(p, false); } if (!ch) return; this.shown = now; const i = [0, 0, 0, 0];
    for (const p of now) { const h = this.pool[p.k]; h.setMatrixAt(i[p.k], m.compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(Y, p.a), one)); h.setColorAt(i[p.k]++, C.set(p.c)); } this.pool.forEach((h, k) => { h.count = i[k]; h.instanceMatrix.needsUpdate = true; h.instanceColor.needsUpdate = true; });
  }
  freeGroup(g) { g.traverse(o => { if (o.isMesh) { if (o.isInstancedMesh) o.dispose(); if (!Object.values(this.pg || {}).includes(o.geometry) && !this.cars.includes(o.geometry) && !this.fine.includes(o.geometry)) { if (!o.isInstancedMesh) o.geometry.dispose(); else o.geometry.deleteAttribute?.('aSeed'); } if (o.userData.own) { o.material.map?.dispose(); o.material.dispose(); } } }); }
  free(c) { c.dead = true; if (c.group) { this.root.remove(c.group); this.freeGroup(c.group); c.group = null; } c.maskTex?.dispose(); }

  cellAt(x, z) { const [a, b] = this.f.tileAt(16, x, z); return this.cells.get(Math.floor(a) + '/' + Math.floor(b)); }
  // Hauteur et nature du sol sous un point ; y sert à choisir entre le pont et ce qui passe dessous
  ground(x, z, y = 1e9) {
    let h = this.dem.h(x, z), k = 3; const c = this.cellAt(x, z);
    if (c?.surf) { const i = clamp((x - c.ox) / c.s * 512 | 0, 0, 511), j = clamp((z - c.oz) / c.s * 512 | 0, 0, 511); k = c.surf[j * 512 + i]; if (k === 2) h += .13; else if (k === 4) h = Math.min(this.dem.water(x, z), h) - .5; }
    const D = c?.decks; if (D) for (const d of D) { const P = d.p; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz; if (Math.abs(x - a[0]) > 20 || Math.abs(z - a[1]) > 20) continue; const t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; if (t < -.05 || t > 1.05) continue; const o = Math.abs((x - a[0]) * dz - (z - a[1]) * dx) / Math.sqrt(l2); if (o > d.hw) continue; const g = a[2] + (b[2] - a[2]) * clamp(t, 0, 1) + .02; if (g < y + 1.2 && (g > h || k === 4)) { h = g; k = 3; } } }
    return [h, k];
  }
  collide(x, z, r, fn) { const s = new Set(); for (const [a, b] of [[x - r, z - r], [x + r, z - r], [x - r, z + r], [x + r, z + r]]) { const c = this.cellAt(a, b); if (c?.col && !s.has(c)) { s.add(c); c.col.near(x, z, r, fn); } } }
}
