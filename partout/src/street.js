// Vraies façades : les photos de rue à 360° de Panoramax (libres) sont redressées puis plaquées sur les murs.
// Pour chaque mur proche on choisit les panoramas pris le plus en face, sans obstacle ; la carte graphique les projette dans un atlas.
import * as THREE from '../vendor/three.js';
import { VectorTile, PbfReader } from '../vendor/data.js';
import { segDist } from './buildings.js';
import { clamp } from './geo.js';

const API = 'https://api.panoramax.xyz/api', SZ = 2048, D = Math.PI / 180, CELL = 12;
const CAMH = m => /imajbox|ladybug/i.test(m) ? 2.35 : /max|insta|qoocam|theta|r105/i.test(m) ? 2.3 : 2.1;

export class Street {
  constructor(renderer, M, q) {
    this.r = renderer; this.q = q; this.M = M; this.on = q.photo > 0; this.reset(null); if (!this.on) return;
    const rt = this.rt = new THREE.WebGLArrayRenderTarget(SZ, SZ, q.photo, { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, colorSpace: THREE.SRGBColorSpace, anisotropy: 8 }); M.photo.value = rt.texture;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.scene = new THREE.Scene();
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: { t: { value: null }, sky: { value: null }, p: { value: new THREE.Vector3() }, az: { value: 0 }, flat_: { value: 0 }, asp: { value: 1 } },
      vertexShader: 'precision highp float;in vec2 c;in vec3 w;in vec3 e;out vec3 W;out vec3 E;void main(){W=w;E=e;gl_Position=vec4(c,0.,1.);}',
      fragmentShader: `precision highp float;in vec3 W;in vec3 E;out vec4 o;uniform sampler2D t,sky;uniform vec3 p;uniform float az,flat_,asp;
        void main(){vec3 d=W-p;float h=atan(d.x,-d.z)-az,el=atan(d.y,length(d.xz));h=atan(sin(h),cos(h));float a=clamp(E.x/.35,0.,1.)*clamp(E.y/.35,0.,1.);vec2 u;float col=.5+h/6.2831853;
        if(flat_>0.){float L=length(d.xz),f=cos(h);if(f<.25)discard;u=vec2(.5+tan(h)/(2.*flat_),.5-tan(el)/f/(2.*flat_)*asp);vec2 b=min(u,1.-u);a*=smoothstep(.0,.03,min(b.x,b.y));}else u=vec2(col,.5-el/3.14159265);
        float s=texture(sky,vec2(flat_>0.?u.x:col,.5)).r;a*=smoothstep(s+.006,s-.012,el);if(a<.004)discard;vec3 q=textureLod(t,u,0.).rgb;a*=1.-smoothstep(.0,.05,el)*smoothstep(.10,.22,q.b-q.r)*smoothstep(.30,.42,q.b)*smoothstep(-.02,.04,q.b-q.g);if(a<.004)discard;vec3 c=q*E.z;c=c/(1.+max(0.,max(c.r,max(c.g,c.b))-.62)*.55);o=vec4(c,a);}`,
    });
    this.quad = new THREE.Mesh(new THREE.BufferGeometry(), this.mat); this.quad.frustumCulled = false; this.scene.add(this.quad);
  }
  reset(w) { this.w = w; this.tiles = new Map(); this.grid = new Map(); this.todo = new Map(); this.busy = 0; this.used = new Set(); this.layer = 0; this.lay = Array.from({ length: this.q.photo || 0 }, () => ({ walls: [], x: 0, y: 0, h: 0, fresh: true })); this.n = 0; this.seen = 0; this.gen = (this.gen || 0) + 1; this.shots = 0; this.fails = 0; for (const j of this.jobs || []) j[2].close(); this.jobs = []; this.tick = 0; }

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
      for (const p of best.values()) { const k2 = Math.floor(p.x / CELL) * 65536 + Math.floor(p.z / CELL); let l = this.grid.get(k2); if (!l) this.grid.set(k2, l = []); l.push(p); this.n++; } this.stamp = (this.stamp || 0) + 1;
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
      const s = L * (k + .5) / n, X = ax + tx * s, Z = az + tz * s, vis = new Map(), see = q => { let v = vis.get(q); if (v === undefined) vis.set(q, v = this.clear(q.p, X + nx * .05, Z + nz * .05)); return v; }, cost = q => { const a = Math.abs(q.s - s) / q.d, up = H / q.d; return a * 1.1 + Math.max(0, up - 1.6) * .5 + q.d / 26 + Math.max(0, 5 - q.d) * .35 + q.p.bad + (a > 1.7 ? 5 : a > 1.1 && q.p.bad > .33 ? 1.2 : 0); };
      const R = C.map(q => [cost(q), q]).filter(r => r[0] < 4.5).sort((a, b) => a[0] - b[0]); let pick = null; for (const [v, q] of R.slice(0, 6)) if (see(q)) { pick = [v, q]; break; }
      if (cur && pick && pick[1] !== cur && cost(cur) < pick[0] + .55 && see(cur)) pick = [0, cur]; cur = pick ? pick[1] : null; st.push(cur); if (cur) ok++;
    }
    if (ok < n * .55) return null; const seg = []; for (let k = 0; k < n; k++) { let q = st[k]; for (let j = 1; !q; j++) q = st[k - j] || st[k + j]; const l = seg[seg.length - 1]; if (l && l.q === q) l.b = L * (k + 1) / n; else seg.push({ q, a: L * k / n, b: L * (k + 1) / n }); }
    return { c, i, L, H, y0, ax, az, tx, tz, nx, nz, seg, d: Math.min(...seg.map(g => g.q.d)), x: (ax + bx) / 2, z: (az + bz) / 2 };
  }
  update(px, pz) {
    if (!this.on || !this.w) return; const w = this.w, R = this.q.photoR, [tx, ty] = w.f.tileAt(15, px, pz); for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) { const x = Math.floor(tx + i * .22), y = Math.floor(ty + j * .22); this.tile(x, y); }
    const J = this.jobs.shift(); if (J) { const [p, T, im] = J; this.bake(p, T.filter(([W]) => !W.c.dead && W.c.fst?.g === W.c.fac), im); im.close(); this.shots++; return; }
    if (!this.n || this.tick++ % 8) return; let bud = 26;
    for (const c of w.cells.values()) { // murs à préparer, du plus proche au plus loin
      if (c.lod !== 0 || !c.fac || c.dead || c.d > R) continue; const n = c.fac.length / 12; if (!c.fst || c.fst.g !== c.fac) c.fst = { g: c.fac, s: new Uint8Array(n) };
      const L = []; for (let k = 0; k < n; k++) if (!c.fst.s[k]) { const i = k * 12, d = Math.hypot((c.fac[i] + c.fac[i + 2]) / 2 - px, (c.fac[i + 1] + c.fac[i + 3]) / 2 - pz); if (d < R) L.push([d, k]); } L.sort((a, b) => a[0] - b[0]);
      for (const [, k] of L) { if (bud-- <= 0) break; const W = this.plan(c, k * 12); c.fst.s[k] = 1; if (!W) { (c.fst.miss ??= []).push(k); continue; } W.k = k; for (const g of W.seg) { let t = this.todo.get(g.q.p); if (!t) this.todo.set(g.q.p, t = []); t.push([W, g]); } }
      if (c.fst.miss?.length && c.fst.m !== this.stamp) { c.fst.m = this.stamp; for (const k of c.fst.miss) c.fst.s[k] = 0; c.fst.miss = []; }
    }
    for (let u = 0; u < 3 && this.busy + this.jobs.length < 6 && this.todo.size; u++) { let b = null, bd = 1e9; for (const [p, T] of this.todo) { let d = Math.hypot(p.x - px, p.z - pz); if (d > R * 1.6) { this.todo.delete(p); for (const [W] of T) if (!W.slot) W.c.fst.s[W.k] = 0; continue; } d -= T.length; if (d < bd) { bd = d; b = p; } } if (b) { const T = this.todo.get(b); this.todo.delete(b); this.shoot(b, T); } }
  }
  async shoot(p, T) { // télécharge un panorama puis le projette
    this.busy++; const g = this.gen;
    try {
      const r = await fetch(`${API}/pictures/${p.id}/sd.jpg`); if (!r.ok) throw 0; const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }); if (g !== this.gen) { im.close(); return; }
      this.jobs.push([p, T, im]);
    } catch { for (const [W] of T) W.lost = true; } finally { if (g === this.gen) this.busy--; }
  }
  analyse(im, p) { // ligne de ciel et exposition, sur une copie réduite
    const w = 512, h = p.pano ? 256 : 384, cv = this.cv ??= document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(im, 0, 0, w, h); const d = c.getImageData(0, 0, w, h).data, sky = new Float32Array(w), f = p.fov ? Math.tan(p.fov / 2 * D) : 0, asp = im.width / im.height;
    const el = (x, y) => { if (!f) return (.5 - (y + .5) / h) * Math.PI; const tx = ((x + .5) / w - .5) * 2 * f, ty = (.5 - (y + .5) / h) * 2 * f / asp; return Math.atan2(ty, Math.hypot(1, tx)); }, hz = f ? h * .52 | 0 : h * .5 | 0; let s = 0, n = 0;
    for (let x = 0; x < w; x++) { let y = f ? 1 : h * .03 | 0, i = (y * w + x) * 4, R = d[i], G = d[i + 1], B = d[i + 2]; const lum = () => R * .3 + G * .5 + B * .2; let top = y; if (lum() > 95 && B > R - 22) for (; y < hz; y++) { i = (y * w + x) * 4; const e = Math.max(Math.abs(d[i] - R), Math.abs(d[i + 1] - G), Math.abs(d[i + 2] - B)); if (e > 24) { let j = 0; for (let k = 2; k < h * .045 && !j; k++) { const q = ((y + k) * w + x) * 4; if (y + k < hz && Math.max(Math.abs(d[q] - R), Math.abs(d[q + 1] - G), Math.abs(d[q + 2] - B)) < 20) j = k; } if (!j) break; y += j - 1; continue; } R += (d[i] - R) * .3; G += (d[i + 1] - G) * .3; B += (d[i + 2] - B) * .3; top = y + 1; } sky[x] = top; }
    const m = new Float32Array(w); for (let x = 0; x < w; x++) { const a = [-3, -2, -1, 0, 1, 2, 3].map(k => sky[(x + k + w) % w]).sort((a, b) => a - b); m[x] = a[3]; }
    for (let x = 0; x < w; x += 2) for (let y = Math.ceil(m[x]) + 1; y < hz * 1.08; y += 2) { const i = (y * w + x) * 4, l = ((d[i] / 255) ** 2.2 * .3 + (d[i + 1] / 255) ** 2.2 * .59 + (d[i + 2] / 255) ** 2.2 * .11); s += l; n++; }
    const o = new Float32Array(w); for (let x = 0; x < w; x++) o[x] = m[x] <= (f ? 1 : h * .03 + 1) ? 2 : el(x, m[x]); const tx = new THREE.DataTexture(o, w, 1, THREE.RedFormat, THREE.FloatType); tx.magFilter = tx.minFilter = THREE.NearestFilter; tx.wrapS = THREE.RepeatWrapping; tx.needsUpdate = true;
    return { tx, o, mean: n ? s / n : .3, d, w, h, f, asp };
  }
  gain(A, W, g, p, py) { // exposition propre à chaque mur : les façades à l'ombre sur la photo sont éclaircies, le jeu remet son propre soleil
    let s = 0, n = 0, no = 0; for (let i = 0; i < 9; i++) for (let j = 1; j < 9; j++) {
      const q = g.a + (g.b - g.a) * (i + .5) / 9, dx = W.ax + W.tx * q - p.x, dz = W.az + W.tz * q - p.z, dy = W.y0 + W.H * W.kH * j / 9 - py, L = Math.hypot(dx, dz), el = Math.atan2(dy, L); let h = Math.atan2(dx, -dz) - p.az; h = Math.atan2(Math.sin(h), Math.cos(h)); let u = .5 + h / 6.2831853, v = .5 - el / Math.PI;
      if (A.f) { const c = Math.cos(h); if (c < .25) continue; u = .5 + Math.tan(h) / (2 * A.f); v = .5 - dy / L / c / (2 * A.f) * A.asp; } if (u < 0 || u >= 1 || v < 0 || v >= 1) continue; const x = u * A.w | 0; if (el > A.o[x] - .01) { no++; continue; }
      const k = ((v * A.h | 0) * A.w + x) * 4, D = A.d; s += (D[k] / 255) ** 2.2 * .3 + (D[k + 1] / 255) ** 2.2 * .59 + (D[k + 2] / 255) ** 2.2 * .11; n++;
    }
    if (no > (n + no) * .42 || n + no < 52) return 0; // la photo montre surtout du ciel ici : elle ne correspond pas à ce mur
    const m = Math.max(.012, n > 6 ? s / n : A.mean); return clamp((.36 / m) ** .72, .55, 3.4);
  }
  align(A, p) { // recale la photo (position GPS, cap) : sa ligne de toits doit coïncider avec celle des bâtiments autour
    if (A.f || p.fit || p.pro) return; // les relevés professionnels sont déjà justes à mieux que notre recalage
    p.fit = 1; const N = 512, K = Math.PI * 2 / N, V = []; for (const c of this.w.cells.values()) if (c.lod === 0 && c.fac) for (let i = 0, F = c.fac; i < F.length; i += 12) if (Math.hypot((F[i] + F[i + 2]) / 2 - p.x, (F[i + 1] + F[i + 3]) / 2 - p.z) < 70) V.push(i, F);
    if (V.length < 16) return; const y = this.w.ground(p.x, p.z)[0] + p.h, pred = new Float32Array(N), st = 1.5, r = 3, kk = 20; let known = 0; for (let x = 0; x < N; x += 2) if (A.o[x] < 1.4) known++; if (known < N * .2) return;
    const err = (ox, oz) => { pred.fill(.03); const X = p.x + ox, Z = p.z + oz;
      for (let v = 0; v < V.length; v += 2) { const i = V[v], F = V[v + 1], ax = F[i] - X, az = F[i + 1] - Z, bx = F[i + 2] - X, bz = F[i + 3] - Z, L = Math.hypot(bx - ax, bz - az), nx = (bz - az) / L, nz = -(bx - ax) / L, D = ax * nx + az * nz, h = F[i + 4] + F[i + 5] - y; if (Math.abs(D) < .3) continue;
        let a = Math.atan2(ax, -az), b = Math.atan2(bx, -bz), d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); if (d < 0) { a += d; d = -d; } for (let q = Math.ceil(a / K), e = Math.floor((a + d) / K); q <= e; q++) { const t = D / (Math.sin(q * K) * nx - Math.cos(q * K) * nz); if (t > 0) { const l = h / Math.hypot(h, t), j = q & 511; if (l > pred[j]) pred[j] = l; } } }
      let B = [9, 0]; const z0 = Math.round((p.az - Math.PI) / K); for (let k = -kk; k <= kk; k++) { let e = 0; for (let x = 0; x < N; x += 2) { if (A.o[x] < 1.4) e += Math.min(.3, Math.abs(m[x] - pred[(x + z0 + k + 2048) & 511])); } e = e / known + Math.abs(k) * .0007; if (e < B[0]) B = [e, k]; } return B; };
    const m = A.o.map(v => Math.sin(Math.min(v, 1.4))), e0 = err(0, 0); let b = [e0[0], e0[1], 0, 0]; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { if (!i && !j) continue; const e = err(i * st, j * st), c = e[0] + Math.hypot(i, j) * .0022; if (c < b[0]) b = [c, e[1], i * st, j * st]; }
    p.err = b[0]; p.az += b[1] * K; p.x += b[2]; p.z += b[3]; p.mv = b.slice(1); p.e0 = e0[0];
  }
  room(w, h, px, pz) { // place dans l'atlas ; libère la couche dont tous les murs sont loin
    for (let k = 0; k <= this.lay.length; k++) { const l = this.lay[this.layer]; if (l.x + w > SZ) { l.y += l.h; l.x = 0; l.h = 0; } if (l.y + h <= SZ) { const o = [this.layer, l.x, l.y]; l.x += w; l.h = Math.max(l.h, h); return o; }
      const nx = (this.layer + 1) % this.lay.length, m = this.lay[nx]; if (m.walls.some(W => !W.c.dead && W.c.fst?.g === W.c.fac && Math.hypot(W.x - px, W.z - pz) < this.q.photoR * 1.25)) return null; for (const W of m.walls) this.drop(W); this.lay[nx] = { walls: [], x: 0, y: 0, h: 0, fresh: true }; this.layer = nx; }
    return null;
  }
  drop(W) { if (W.c.dead || W.c.fst?.g !== W.c.fac) return; W.c.fst.s[W.k] = 0; for (const [a, o, s] of W.saved || []) { a.array.set(s, o); a.addUpdateRange(o, s.length); a.needsUpdate = true; } W.slot = null; }
  bake(p, T, im) {
    const A = this.analyse(im, p); this.align(A, p); const py = this.w.ground(p.x, p.z)[0] + p.h, U = this.mat.uniforms, by = new Map(), G = 3;
    for (const [W, g] of T) {
      if (W.kH === undefined) { // la vraie hauteur se lit sur la ligne de ciel : on ajuste la photo à notre mur
        const v = []; if (W.H < 30) for (let k = 1; k < 8; k++) { const s = g.a + (g.b - g.a) * k / 8, dx = W.ax + W.tx * s - p.x, dz = W.az + W.tz * s - p.z, h = Math.atan2(dx, -dz) - p.az; let col = .5 + Math.atan2(Math.sin(h), Math.cos(h)) / 6.2831853; if (A.f) { const c = Math.cos(h); if (c < .25) continue; col = .5 + Math.tan(h) / (2 * A.f); if (col < 0 || col > 1) continue; } const e = A.o[Math.floor(col * 512) & 511]; if (e < 1.4) v.push((py + Math.hypot(dx, dz) * Math.tan(e) - W.y0) / W.H); } v.sort((a, b) => a - b); const k = v.length > 2 ? v[v.length >> 1] : 1; W.kH = k > .55 && k < 1 ? k : 1;
      }
      if (!(g.gn = this.gain(A, W, g, p, py))) continue;
      if (!W.slot) { const m = clamp(300 / W.d, 9, this.q.photoPx), w = Math.min(1400, Math.ceil(W.L * m)), h = Math.min(1100, Math.ceil(W.H * m)), o = this.room(w + G * 2, h + G * 2, W.x, W.z); if (!o) { W.c.fst.s[W.k] = 2; continue; } W.slot = { l: o[0], x: o[1] + G, y: o[2] + G, w, h }; this.lay[o[0]].walls.push(W); this.attach(W); }
      let l = by.get(W.slot.l); if (!l) by.set(W.slot.l, l = []); l.push([W, g]);
    }
    if (!by.size) { A.tx.dispose(); return; }
    const t = new THREE.Texture(im); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.flipY = false; t.needsUpdate = true; U.t.value = t; U.sky.value = A.tx; U.p.value.set(p.x, py, p.z); U.az.value = p.az; U.flat_.value = A.f; U.asp.value = A.asp;
    const r = this.r, ac = r.autoClear, old = r.getRenderTarget(), info = r.info.autoReset; r.autoClear = false; let left = by.size;
    for (const [l, Q] of by) {
      const c = [], w = [], e = [], ix = []; for (const [W, g] of Q) { const S = W.slot, a = Math.max(-G / S.w * W.L, g.a - .35), b = Math.min(W.L * (1 + G / S.w), g.b + .35), ea = g.a <= 0 ? 9 : 0, eb = g.b >= W.L - .01 ? 9 : 0, gn = g.gn; const v = c.length / 2, y0 = -G / S.h, y1 = 1 + G / S.h;
        for (const [s, y] of [[a, y0], [b, y0], [b, y1], [a, y1]]) { c.push((S.x + (1 - s / W.L) * S.w) / SZ * 2 - 1, (S.y + y * S.h) / SZ * 2 - 1); w.push(W.ax + W.tx * s, W.y0 + y * W.H * W.kH, W.az + W.tz * s); e.push(s - a + ea, b - s + eb, gn); } ix.push(v, v + 1, v + 2, v, v + 2, v + 3); }
      if (!ix.length) { left--; continue; } const ge = this.quad.geometry; ge.dispose(); const B = this.quad.geometry = new THREE.BufferGeometry(); B.setAttribute('c', new THREE.Float32BufferAttribute(c, 2)); B.setAttribute('w', new THREE.Float32BufferAttribute(w, 3)); B.setAttribute('e', new THREE.Float32BufferAttribute(e, 3)); B.setIndex(ix);
      r.setRenderTarget(this.rt, l); if (this.lay[l].fresh) { this.lay[l].fresh = false; const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(cc, ca); } this.rt.texture.generateMipmaps = --left === 0; r.render(this.scene, this.cam);
    }
    this.rt.texture.generateMipmaps = true; r.setRenderTarget(old); r.autoClear = ac; t.dispose(); A.tx.dispose();
  }
  attach(W) { // branche le mur sur l'atlas et retire les ornements devinés, que la photo remplace
    const c = W.c, F = c.fac, i = W.i, g = c.wallMesh.geometry, S = W.slot; let a = g.attributes.aP; if (!a) { a = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aP', a); }
    const v0 = F[i + 6], v1 = F[i + 7], v2 = F[i + 8]; for (let v = v0; v < v1; v++) { a.array[v * 4] = S.l + S.x / SZ; a.array[v * 4 + 1] = S.y / SZ; a.array[v * 4 + 2] = S.w / SZ / W.L; a.array[v * 4 + 3] = S.h / SZ / W.H; } a.addUpdateRange(v0 * 4, (v1 - v0) * 4); a.needsUpdate = true;
    W.saved = [[a, v0 * 4, new Float32Array((v1 - v0) * 4)]]; const hide = (at, s, n) => { if (n <= 0) return; W.saved.push([at, s * 3, at.array.slice(s * 3, (s + n) * 3)]); for (let k = 1; k < n; k++) at.array.copyWithin((s + k) * 3, s * 3, s * 3 + 3); at.addUpdateRange(s * 3, n * 3); at.needsUpdate = true; };
    hide(g.attributes.position, v1, v2 - v1); if (c.railMesh) hide(c.railMesh.geometry.attributes.position, F[i + 9], F[i + 10] - F[i + 9]);
    const sm = c.signMesh; if (sm) for (const s of sm.userData.items) if (!s.k && segDist(s.x, s.z, F[i], F[i + 1], F[i + 2], F[i + 3])[0] < .4) hide(sm.geometry.attributes.position, s.v, s.n);
  }
}
