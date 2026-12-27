// Passants : un seul modèle à facettes, animé dans le shader. Ils suivent les trottoirs, s'assoient aux terrasses et s'écartent de la voiture.
import * as THREE from '../vendor/three.js';
import { patch, U } from './materials.js';
import { clamp, lerp } from './geo.js';

const RGB = a => a.map(c => { const k = new THREE.Color(c); return `vec3(${k.r.toFixed(3)},${k.g.toFixed(3)},${k.b.toFixed(3)})`; }).join(',');
const HAUT = ['#d8483a', '#f0ead8', '#2f5d8a', '#e8b23c', '#4c7a53', '#2b2f38', '#c77b9b', '#8fb4c9', '#7d4a34', '#e07b3f', '#5d5f86', '#b9c4b0'], BAS = ['#2c3a55', '#23262c', '#6b6152', '#8d8f93', '#3d4a3e', '#b8a27e'], PEAU = ['#f0c6a4', '#e0a87e', '#b97c52', '#8a5636', '#5d3a26'], CHEV = ['#2a1d16', '#4b3120', '#8a5a2e', '#c99b52', '#9b9a97', '#7a2f1c'], HIVER = ['#2b2f38', '#4a4038', '#5a2f2c', '#2f4256', '#6d6250', '#3d4a3e'];

// parties : 0 corps, 1/2 cuisse et tibia gauches, 3/4 droits, 5/6 bras, 7 tête, 8 parapluie, 9 sac, 10 cheveux longs, 11 jupe ou manteau, 12 chapeau
// couleurs : 0 haut, 1 bas, 2 peau, 3 cheveux, 4 chaussures, 5 parapluie, 6 sac
function geo() {
  const L = [], add = (g, part, c) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); const n = g.attributes.position.count, a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[i * 2] = part; a[i * 2 + 1] = c; } g.setAttribute('aP', new THREE.BufferAttribute(a, 2)); L.push(g); };
  const box = (x, y, z, w, h, d) => new THREE.BoxGeometry(w, h, d).translate(x, y, z), cyl = (x, y, z, r0, r1, h, n, sx = 1) => new THREE.CylinderGeometry(r1, r0, h, n, 1).scale(sx, 1, 1).translate(x, y + h / 2, z);
  add(cyl(0, .86, 0, .16, .215, .56, 6, .72), 0, 0); add(cyl(0, 1.42, 0, .215, .07, .07, 6, .72), 0, 0); add(cyl(0, 1.44, 0, .055, .055, .1, 5), 0, 2);
  for (const s of [0, 1]) { const z = s ? .095 : -.095; add(box(0, .69, z, .15, .46, .145), 1 + s * 2, 1); add(box(0, .28, z, .125, .42, .12), 2 + s * 2, 1); add(box(.04, .045, z, .25, .09, .11), 2 + s * 2, 4); add(box(0, 1.2, s ? .255 : -.255, .1, .5, .095), 5 + s, 0); add(box(0, .915, s ? .255 : -.255, .085, .09, .08), 5 + s, 2); }
  add(new THREE.IcosahedronGeometry(.145, 1).scale(.95, 1.12, .88).translate(.01, 1.65, 0), 7, 2); add(new THREE.IcosahedronGeometry(.16, 1).scale(1, .92, .95).translate(-.035, 1.705, 0), 7, 3); add(box(.15, 1.64, 0, .04, .045, .035), 7, 2);
  add(box(-.1, 1.5, 0, .09, .34, .24), 10, 3); add(cyl(0, .5, 0, .27, .17, .46, 6, .8), 11, 1); add(box(-.21, 1.18, 0, .15, .38, .28), 9, 6); add(cyl(0, 1.76, 0, .22, .22, .025, 7), 12, 6); add(cyl(0, 1.78, 0, .13, .11, .1, 6), 12, 6);
  add(new THREE.CylinderGeometry(.012, .012, 1, 4).translate(.22, 1.65, .1), 8, 4); add(new THREE.ConeGeometry(.62, .24, 7, 1, true).translate(.16, 2.13, .06), 8, 5);
  return THREE.mergeGeometries(L);
}
// aI : graine, phase du pas, ampleur du pas, pose (0 debout, 1 assis, 2 bras en l'air)
const VH = `attribute vec2 aP;attribute vec4 aI;uniform float uWet;\nmat2 R2(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}\nfloat hh(float a){return fract(sin(a*91.7+aI.x*437.3)*4375.5);}\n`;
const VB = `{float p=aP.x,s=sin(aI.y),am=aI.z,as=aI.w>.5&&aI.w<1.5?1.:0.,peur=aI.w>1.5?1.:0.,g=p<2.5?1.:-1.;vec3 q=transformed;
  float on=1.;if(p>7.5&&p<8.5)on=step(.35,uWet)*step(hh(3.),.72)*(1.-as);else if(p>8.5&&p<9.5)on=step(hh(4.),.3)*(1.-as);else if(p>9.5&&p<10.5)on=step(hh(5.),.45);else if(p>10.5&&p<11.5)on=step(hh(6.),.34)*(1.-as);else if(p>11.5)on=step(hh(7.),.12);
  if(p>.5&&p<4.5){float ha=as>.5?1.5:g*s*am*.62,kn=as>.5?-1.5:-max(0.,-cos(aI.y)*g)*am*.95;if(p>1.5&&p<2.5||p>3.5){q.xy-=vec2(0.,.48);q.xy=R2(kn)*q.xy;q.xy+=vec2(0.,.48);}q.xy-=vec2(0.,.9);q.xy=R2(ha)*q.xy;q.xy+=vec2(0.,.9);}
  if(p>4.5&&p<6.5){float b=p<5.5?1.:-1.;q.xy-=vec2(0.,1.42);float a=-b*s*am*.55;if(as>.5)a=.75+b*.2*sin(uTime*.7+aI.x*40.);if(peur>.5)a=2.7+sin(uTime*18.+b)*.25;else if(p<5.5&&uWet>.35&&hh(3.)<.72&&as<.5)a=1.2;q.xy=R2(a)*q.xy;q.xy+=vec2(0.,1.42);}
  if(p>10.5&&p<11.5)q.x*=1.+am*.35*abs(s);
  float tour=(p>6.5&&p<7.5||p>9.5&&p<10.5||p>11.5?sin(uTime*.45+aI.x*60.)*(1.-am)*.6:0.);q.xz=R2(tour)*q.xz;
  q.y+=am*.028*abs(cos(aI.y))+(1.-am)*(1.-as)*.004*sin(uTime*1.7+aI.x*30.);if(as>.5)q.y-=.44;
  transformed=mix(vec3(0.,1.,0.),q,on);
  transformed*=.9+.16*hh(1.);transformed.xz*=.92+.22*hh(2.);}`;

export class People {
  constructor(scene, world, max) {
    this.w = world; this.max = max; this.l = []; this.im = null; if (!max) return;
    const g = geo(), a = this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aI', a);
    const col = `{float k=aP.y;vec3 H[12]=vec3[12](${RGB(HAUT)});vec3 B[6]=vec3[6](${RGB(BAS)});vec3 P[5]=vec3[5](${RGB(PEAU)});vec3 C[6]=vec3[6](${RGB(CHEV)});vec3 W[6]=vec3[6](${RGB(HIVER)});
      vec3 h=uSeason>.75&&hh(8.)<.75?W[int(hh(9.)*5.99)]:H[int(hh(9.)*11.99)];vT=k<.5?h:k<1.5?B[int(hh(10.)*5.99)]:k<2.5?P[int(hh(11.)*4.99)]:k<3.5?C[int(hh(12.)*5.99)]:k<4.5?vec3(.05):k<5.5?H[int(hh(13.)*11.99)]:H[int(hh(14.)*11.99)]*.7;}`;
    const m = patch(new THREE.MeshStandardMaterial({ flatShading: true, roughness: .85 }), { key: 'gens', vhead: VH + 'flat varying vec3 vT;', v: { begin_vertex: VB + col }, fhead: 'flat varying vec3 vT;', f: { map_fragment: 'diffuseColor.rgb=vT;' } });
    const h = this.im = new THREE.InstancedMesh(g, m, max); h.count = 0; h.frustumCulled = false; h.castShadow = h.receiveShadow = true; scene.add(h);
    const d = h.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); d.onBeforeCompile = sh => { sh.uniforms.uTime = U.uTime; sh.uniforms.uWet = U.uWet; sh.vertexShader = 'uniform float uTime;\n' + VH + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VB); }; d.customProgramCacheKey = () => 'gensDepth';
  }
  clear() { this.l = []; if (this.im) this.im.count = 0; }
  // trottoirs et places assises des morceaux de ville proches
  lire(px, pz) {
    const C = [], S = []; for (const c of this.w.cells?.values() || []) if (c.group && c.lod === 0 && c.walks && px > c.ox - 110 && pz > c.oz - 110 && px < c.ox + c.s + 110 && pz < c.oz + c.s + 110) {
      if (!c.wk) { c.wk = []; const a = c.walks; for (let i = 0; i < a.length;) { const w = a[i], n = a[i + 1]; let L = 0; const p = a.subarray(i + 2, i + 2 + n * 3); for (let k = 3; k < n * 3; k += 3) L += Math.hypot(p[k] - p[k - 3], p[k + 2] - p[k - 1]); c.wk.push({ w, n, L, p }); i += 2 + n * 3; } }
      C.push(...c.wk); if (c.sits) for (let i = 0; i < c.sits.length; i += 5) S.push([Math.hypot(c.sits[i] - px, c.sits[i + 2] - pz), c.sits, i, c]);
    }
    this.C = C.filter(k => { for (let i = 0; i < k.n; i++) if (Math.hypot(k.p[i * 3] - px, k.p[i * 3 + 2] - pz) < 100) return true; }); this.S = S.filter(s => s[0] < 95).sort((a, b) => a[0] - b[0]);
    this.dens = this.C.reduce((s, k) => s + k.L * k.w, 0) / 15;
  }
  naitre(px, pz, tot) {
    let t = Math.random() * tot, k = null; for (k of this.C) if ((t -= k.L * k.w) < 0) break; if (!k) return; const i = Math.floor(Math.random() * (k.n - 1)), u = Math.random(), a = i * 3, p = k.p, x = lerp(p[a], p[a + 3], u), z = lerp(p[a + 2], p[a + 5], u), D = Math.hypot(x - px, z - pz); if (D > 92 || D < (this.plein ? 45 : 7) || (x - px) * this.cx + (z - pz) * this.cz < -12 && Math.random() < .75) return; // surtout devant la voiture
    const o = { k, d: Math.random() < .5 ? 1 : -1, i: 0, x, z, y: lerp(p[a + 1], p[a + 4], u), a: 0, v: 1.05 + Math.random() * .55, am: 1, ph: Math.random() * 6, id: Math.random(), o: (Math.random() - .5) * 1.1, n: 0 }; o.i = o.d > 0 ? i + 1 : i; o.a = Math.atan2(-(p[o.i * 3 + 2] - z), p[o.i * 3] - x); this.l.push(o);
  }
  suite(o) { // point suivant ; au bout du trottoir, on traverse vers un autre s'il est tout près, sinon demi-tour
    o.i += o.d; if (o.i >= 0 && o.i < o.k.n) return; let b = null, bs = 1e9; for (const k of this.C) if (k !== o.k) for (const e of [0, 1]) { const j = e ? (k.n - 1) * 3 : 0, D = Math.hypot(k.p[j] - o.x, k.p[j + 2] - o.z), s = D + Math.random() * 9; if (D < 13 && s < bs) { bs = s; b = [k, e]; } }
    if (b) { o.k = b[0]; o.d = b[1] ? -1 : 1; o.i = b[1] ? o.k.n - 1 : 0; } else { o.d *= -1; o.i = clamp(o.i + o.d, 0, o.k.n - 1); }
  }
  update(dt, car) {
    if (!this.im) return; const px = car.x, pz = car.z; if (!this.lu || performance.now() - this.lu > 1500) { this.lu = performance.now(); this.lire(px, pz); }
    const cx = this.cx = Math.cos(car.yaw), cz = this.cz = -Math.sin(car.yaw), nuit = 1 - U.uNight.value * .65, but = Math.min(this.max * .72 | 0, this.dens * nuit * (U.uWet.value > .4 ? .6 : 1)); if (this.C?.length) { const tot = this.C.reduce((s, k) => s + k.L * k.w, 0); for (let i = 0; i < 6 && this.l.length < but; i++) this.naitre(px, pz, tot); if (this.l.length > but * .8) this.plein = true; }
    this.l = this.l.filter(o => Math.hypot(o.x - px, o.z - pz) < ((o.x - px) * cx + (o.z - pz) * cz < 0 ? 58 : 108) && !(this.l.length > but * 1.4 && Math.random() < .01));
    const v = car.vx, H = this.im, A = this.a.array, M = H.instanceMatrix.array; let n = 0; this.t = (this.t || 0) + 1;
    const gene = (x, z) => { const dx = x - px, dz = z - pz, f = (dx * cx + dz * cz) * (v < -.3 ? -1 : 1), s = -dx * cz + dz * cx; return f > -2.6 && f < 3.4 + Math.abs(v) * .95 && Math.abs(s) < 1.75 && (Math.abs(v) > .8 || Math.abs(f) < 2.6) ? [f, s] : null; };
    const pose = (x, y, z, a, id, ph, am, ps) => { if (n >= this.max) return; const c = Math.cos(a), s = Math.sin(a); M.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1], n * 16); A.set([id, ph, am, ps], n * 4); n++; };
    for (const o of this.l) {
      const g = gene(o.x, o.z); if (g && Math.abs(px - o.x) < 30 && Math.abs(o.y - car.y) < 2.5) { o.peur = .7; const sd = g[1] >= 0 ? 1 : -1; o.fx = -cz * sd; o.fz = cx * sd; }
      if (o.peur > 0) { // un pas de côté, vite
        o.peur -= dt; const V = 4.2 * dt, X = o.x + o.fx * V, Z = o.z + o.fz * V; if (this.sol(X, Z) !== 5) { o.x = X; o.z = Z; } else { const m = v < 0 ? -1 : 1, X2 = o.x + cx * V * m, Z2 = o.z + cz * V * m; if (this.sol(X2, Z2) !== 5) { o.x = X2; o.z = Z2; } } o.a = Math.atan2(-o.fz, o.fx); o.ph += dt * 15; o.am = 1.25; o.y = lerp(o.y, this.w.ground(o.x, o.z, o.y)[0], Math.min(1, dt * 12));
      } else {
        const p = o.k.p, j = o.i * 3, q = clamp(o.i + (o.d > 0 ? -1 : 1), 0, o.k.n - 1) * 3; let ux = p[j] - p[q], uz = p[j + 2] - p[q + 2]; const l = Math.hypot(ux, uz) || 1; const tx = p[j] - uz / l * o.o * o.d, tz = p[j + 2] + ux / l * o.o * o.d, dx = tx - o.x, dz = tz - o.z, D = Math.hypot(dx, dz);
        if (o.arret > 0) { o.arret -= dt; o.am = Math.max(0, o.am - dt * 4); } else { let vit = o.v; const fa = this.sol(o.x + dx / D * 1.2, o.z + dz / D * 1.2) === 3 && Math.hypot(px - o.x, pz - o.z) < 9 + Math.abs(v) * 1.6 && this.sol(o.x, o.z) !== 3 && Math.abs(v) > 1.5; if (fa) vit = 0; /* laisse passer la voiture */ const V = Math.min(D, vit * dt); if (D > .01) { o.x += dx / D * V; o.z += dz / D * V; o.y += (p[j + 1] - o.y) * Math.min(1, V / D); } o.am = lerp(o.am, vit ? 1 : 0, Math.min(1, dt * 5)); o.ph += V * 4.1; let da = Math.atan2(-dz, dx) - o.a; da = Math.atan2(Math.sin(da), Math.cos(da)); o.a += da * Math.min(1, dt * 6); if (D < .25) { this.suite(o); if (Math.random() < .035) o.arret = 2 + Math.random() * 6; } }
        if ((this.t + (o.id * 97 | 0)) % 9 === 0) o.gy = this.w.ground(o.x, o.z, o.y + .5)[0]; if (o.gy !== undefined) o.y = lerp(o.y, o.gy, Math.min(1, dt * 6));
      }
      { const dx = o.x - px, dz = o.z - pz, f = dx * cx + dz * cz, s = -dx * cz + dz * cx; if (Math.abs(f) < 2.5 && Math.abs(s) < 1.2 && Math.abs(o.y - car.y) < 2) { const e = (1.2 - Math.abs(s)) * (s < 0 ? -1 : 1); o.x -= cz * e; o.z += cx * e; o.peur = Math.max(o.peur || 0, .3); o.fx ??= -cz * Math.sign(e); o.fz ??= cx * Math.sign(e); } } // jamais sous la voiture
      pose(o.x, o.y + (o.peur > 0 ? .12 * Math.abs(Math.sin(o.ph * .5)) : 0), o.z, o.a, o.id, o.ph, o.am, o.peur > 0 ? 2 : 0);
    }
    // clients assis ; ils se lèvent et s'écartent si la voiture monte sur la terrasse
    if (this.S && U.uNight.value < .95 && U.uWet.value < .5) for (const [, a, i] of this.S) { if (n >= this.max) break; const x = a[i], z = a[i + 2]; if (a[i + 4] < 0) continue; if (gene(x, z)) { a[i + 4] = -1; if (this.C.length) { let b = null, bd = 1e9; for (const k of this.C) for (let j = 0; j < k.n; j++) { const D = Math.hypot(k.p[j * 3] - x, k.p[j * 3 + 2] - z); if (D < bd) { bd = D; b = [k, j]; } } if (b) this.l.push({ k: b[0], d: 1, i: b[1], x, z, y: a[i + 1], a: a[i + 3], v: 1.5, am: 1, ph: 0, id: Math.random(), o: 0 }); } continue; } pose(x, a[i + 1], z, a[i + 3], a[i + 4], 0, 0, a[i + 4] > .93 ? 0 : 1); }
    H.count = n; for (const b of [H.instanceMatrix, this.a]) { b.clearUpdateRanges(); b.addUpdateRange(0, n * b.itemSize); b.needsUpdate = true; }
  }
  sol(x, z) { const c = this.w.cellAt(x, z); if (!c?.surf) return 0; const i = clamp((x - c.ox) / c.s * 512 | 0, 0, 511), j = clamp((z - c.oz) / c.s * 512 | 0, 0, 511); return c.surf[j * 512 + i]; }
}
