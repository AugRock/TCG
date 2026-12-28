// Circulation : des voitures suivent le vrai réseau, dans le bon sens, et ralentissent derrière les autres.
import * as THREE from '../vendor/three.js';
import { simpleCar } from './models.js';
import { carMaterial, U } from './materials.js';
import { hash, clamp, lerp } from './geo.js';
import { leftHand } from './roads.js';

const COL = ['#c9cbcc', '#8b8f93', '#1d1f22', '#f1f1ee', '#3b4650', '#7a1f1f', '#27446b', '#e7e7e3', '#596b78', '#a33a2a'], KIND = ['hatch', 'suv', 'sedan', 'van'], LEN = [4.05, 4.45, 4.65, 5];
// Écart au milieu de la rue pour rouler dans sa file, sans toucher les voitures garées. d : sens de marche, lane : file sur une voie à sens unique
export function voie(r, d, lane, lh) { const g = r.pk?.[0] || 0, b = r.pk?.[1] || 0, m = (g - b) / 2 * d, f = r.w - g - b; return r.oneway ? m + (f > 6.4 ? f / 4 * lane : 0) : m + Math.max(f / 4, 1.05) * (lh ? -1 : 1); }
export class Traffic {
  constructor(scene, world, max) {
    this.w = world; this.max = max; this.roads = []; this.ends = new Map(); this.cars = []; const mat = carMaterial();
    this.im = KIND.map(k => { const m = new THREE.InstancedMesh(simpleCar(k, true), mat, Math.max(1, max)); m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.setColorAt(0, new THREE.Color()); scene.add(m); return m; });
    const lg = new THREE.PlaneGeometry(.34, .16).rotateY(Math.PI / 2); this.li = [['#fff1d6', 1, .7], ['#ff2414', -1, .9]].map(([c, s, y]) => { const m = new THREE.InstancedMesh(lg.clone().rotateY(s > 0 ? 0 : Math.PI), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(s > 0 ? 5 : 3), fog: false }), Math.max(1, max * 2)); m.count = 0; m.frustumCulled = false; scene.add(m); return { m, s, y }; });
  }
  add(nav) { for (const r of nav.roads) if (r.drive && !r.tun && r.rank >= 3 && r.sub !== 'driveway' && r.sub !== 'parking_aisle' && r.p.length >= 4) { const id = this.roads.length, n = r.p.length / 2, L = [0]; for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(r.p[i * 2] - r.p[i * 2 - 2], r.p[i * 2 + 1] - r.p[i * 2 - 1])); r.L = L; r.len = L[n - 1]; r.lh = leftHand(nav.cc); if (r.len < 4) continue; this.roads.push(r); for (const e of [0, 1]) { const k = this.key(r, e); (this.ends.get(k) || this.ends.set(k, []).get(k)).push([id, e]); } } }
  // routes d'une tuile laissée loin derrière : on les oublie, les voitures restantes gardent la leur
  retire(nav) {
    const s = new Set(nav.roads), m = new Map(), R = []; this.roads.forEach((r, i) => { if (!s.has(r)) { m.set(i, R.length); R.push(r); } }); if (R.length === this.roads.length) return; this.roads = R;
    this.cars = this.cars.filter(c => m.has(c.r)); for (const c of this.cars) c.r = m.get(c.r); for (const [k, l] of this.ends) { const n = l.filter(e => m.has(e[0])).map(e => [m.get(e[0]), e[1]]); n.length ? this.ends.set(k, n) : this.ends.delete(k); }
  }
  key(r, e) { const i = e ? r.p.length - 2 : 0; return Math.round(r.p[i] / 1.2) * 1048576 + Math.round(r.p[i + 1] / 1.2); }
  at(r, s) { const L = r.L; let i = 1; while (i < L.length - 1 && L[i] < s) i++; const t = clamp((s - L[i - 1]) / Math.max(.01, L[i] - L[i - 1]), 0, 1), a = i * 2 - 2; return [r.p[a] + (r.p[a + 2] - r.p[a]) * t, r.p[a + 1] + (r.p[a + 3] - r.p[a + 1]) * t, r.p[a + 2] - r.p[a], r.p[a + 3] - r.p[a + 1]]; }
  pose(c, s = c.s) { const r = this.roads[c.r], q = this.at(r, c.d > 0 ? s : r.len - s), l = Math.hypot(q[2], q[3]) || 1, tx = q[2] / l * c.d, tz = q[3] / l * c.d, o = voie(r, c.d, c.lane, r.lh); return [q[0] - tz * o, q[1] + tx * o, tx, tz]; }
  spawn(px, pz, near) { for (let k = 0; k < 24; k++) { const i = Math.floor(Math.random() * this.roads.length), r = this.roads[i]; if (!r || Math.random() > r.rank / 8) continue; const d = r.oneway || (Math.random() < .5 ? 1 : -1), c = { r: i, d, s: Math.random() * r.len, v: 6, lane: Math.random() < .5 ? 1 : -1, k: Math.floor(Math.random() ** 1.6 * 4), c: Math.floor(Math.random() * COL.length), id: Math.random() }, p = this.pose(c), D = Math.hypot(p[0] - px, p[1] - pz); if (D > 330 || D < (near ? 28 : 150) || this.cars.some(o => Math.hypot(o.x - p[0], o.z - p[1]) < 14)) continue; c.x = p[0]; c.z = p[1]; c.a = Math.atan2(-p[3], p[2]); c.y = this.w.ground(c.x, c.z)[0]; this.cars.push(c); return; } }
  update(dt, car, cam) { // cam : une voiture qui passerait dans la caméra n'est pas dessinée
    const px = car.x, pz = car.z; if (this.roads.length && this.cars.length < this.max) { this.spawn(px, pz, !this.init); if (this.cars.length > this.max * .7) this.init = true; }
    this.cars = this.cars.filter(c => Math.hypot(c.x - px, c.z - pz) < 420); const cnt = [0, 0, 0, 0], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YZX'), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color(); let nl = 0; const lit = U.uNight.value > .25 || U.uWet.value > .5;
    for (const c of this.cars) {
      const r = this.roads[c.r]; let tgt = (r.limit ? Math.min(r.limit, 110) : r.rank >= 8 ? 80 : r.urban > .3 ? 38 : 65) / 3.6 * (.86 + c.id * .2); const ahead = this.pose(c, Math.min(r.len, c.s + 9)), turn = Math.abs(Math.sin(Math.atan2(-ahead[3], ahead[2]) - c.a)); tgt *= 1 - clamp(turn * 1.1, 0, .72); if (r.len - c.s < 14 && r.rank < 8) tgt = Math.min(tgt, 6.5);
      const fx = Math.cos(c.a), fz = -Math.sin(c.a), see = (x, z, L, sp, cone = 0) => { const dx = x - c.x, dz = z - c.z, f = dx * fx + dz * fz, s = Math.abs(-dx * fz + dz * fx); if (f > 0 && f < 9 + L / 2 + c.v * 1.7 && s < 1.9 + cone * f) tgt = Math.min(tgt, Math.max(0, (f - L / 2 - 4.2) * .9) + Math.max(0, sp) * .6); }; for (const o of this.cars) if (o !== c && Math.abs(o.x - c.x) < 40 && Math.abs(o.z - c.z) < 40) { if (Math.cos(o.a - c.a) > -.3) see(o.x, o.z, 4.4, o.v * Math.cos(o.a - c.a)); } const same = Math.cos(car.yaw - c.a); see(car.x, car.z, same > .2 ? 19 : 4.2, car.vx * same, same > .2 ? .45 : 0);
      c.v += clamp(tgt - c.v, -7 * dt, 2.1 * dt); if (c.stun > 0) { c.stun -= dt; c.v = 0; } c.s += c.v * dt;
      if (c.s > r.len) { const over = c.s - r.len, l = (this.ends.get(this.key(r, c.d > 0 ? 1 : 0)) || []).filter(([i, en]) => { const n = this.roads[i]; return i !== c.r && (!n.oneway || (n.oneway > 0 ? en === 0 : en === 1)); }); if (!l.length) { if (r.oneway) { c.dead = true; continue; } c.d *= -1; c.s = 0; } else { let w = l.map(([i, en]) => { const n = this.roads[i], p = this.at(n, en ? n.len : 0), sg = en ? -1 : 1, h = Math.hypot(p[2], p[3]) || 1, dot = (p[2] * fx + p[3] * fz) / h * sg; return dot < -.6 ? .01 : n.rank * (1.4 + dot) + (n.name && n.name === r.name ? 5 : 0); }), t = Math.random() * w.reduce((a, b) => a + b, 0), j = 0; while (j < w.length - 1 && (t -= w[j]) > 0) j++; c.r = l[j][0]; c.d = l[j][1] ? -1 : 1; c.s = over; } }
      const p = this.pose(c), k = 1 - Math.exp(-dt * 7); if (!c.push) { c.x = lerp(c.x, p[0], Math.min(1, k * 2.4)); c.z = lerp(c.z, p[1], Math.min(1, k * 2.4)); } let da = Math.atan2(-p[3], p[2]) - c.a; da = Math.atan2(Math.sin(da), Math.cos(da)); c.a += da * k; const D = Math.hypot(c.x - px, c.z - pz), h = this.w.ground(c.x, c.z, c.y)[0], h2 = D < 120 ? this.w.ground(c.x + fx * 2, c.z + fz * 2, c.y)[0] : h; c.y = lerp(c.y, h, 1 - Math.exp(-dt * 14)); if (Math.abs(c.y - h) > 5) c.y = h;
      if (D < 5.2) { for (const u of [-1.3, 0, 1.3]) for (const w of [-1.3, 0, 1.3]) { const ax = c.x + fx * u, az = c.z + fz * u, cx = Math.cos(car.yaw), cz = -Math.sin(car.yaw), dx = car.x + cx * w - ax, dz = car.z + cz * w - az, d = Math.hypot(dx, dz); if (d < 1.72 && d > .01) { car.push(dx / d, dz / d, 1.72 - d, w); if (car.hit > 2) c.stun = 3; } } }
      if (cam && Math.hypot(c.x - cam.x, c.z - cam.z) < 3.4 && Math.abs(cam.y - c.y) < 2.8) continue; const i = cnt[c.k]++, M = this.im[c.k]; e.set(0, c.a, Math.atan2(h2 - h, 2)); m.compose(v.set(c.x, c.y, c.z), q.setFromEuler(e), one); M.setMatrixAt(i, m); M.setColorAt(i, col.set(COL[c.c]));
      if (lit) for (const s of [-1, 1]) { for (const L of this.li) { v.set(L.s * (LEN[c.k] / 2 + .06), L.y + (c.k ? .1 : 0), s * .62).applyMatrix4(m); L.m.setMatrixAt(nl, new THREE.Matrix4().compose(v, q, one)); } nl++; }
    }
    this.cars = this.cars.filter(c => !c.dead); this.im.forEach((M, k) => { M.count = cnt[k]; M.instanceMatrix.needsUpdate = true; if (M.instanceColor) M.instanceColor.needsUpdate = true; }); for (const L of this.li) { L.m.count = lit ? nl : 0; L.m.instanceMatrix.needsUpdate = true; }
  }
  away(x, z, r = 26) { this.cars = this.cars.filter(c => Math.hypot(c.x - x, c.z - z) > r); }
  clear() { this.cars = []; this.roads = []; this.ends.clear(); this.init = false; this.im.forEach(m => m.count = 0); }
}
