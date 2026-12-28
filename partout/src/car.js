// Voiture du joueur : modèle, conduite (jeu d'arcade : précise en ville, dérive au frein à main), son.
import * as THREE from '../vendor/three.js';
import { carParts, wheel } from './models.js';
import { plain, patch, U } from './materials.js';
import { clamp, lerp, smooth } from './geo.js';
import { segDist } from './buildings.js';

export const CARS = {
  // P/m : reprise ; adh : accélération latérale tenue en virage (m/s²) ; ray : rayon de braquage (m) ; vif : promptitude du volant
  hatch: { name: 'Citadine', kind: 'hatch', P: 105e3, m: 1150, mu: 1.1, top: 185, adh: 17, ray: 4.6, vif: 10 }, sedan: { name: 'Berline', kind: 'sedan', P: 190e3, m: 1550, mu: 1.2, top: 250, adh: 19, ray: 5, vif: 9.5 },
  suv: { name: 'SUV', kind: 'suv', P: 145e3, m: 1700, mu: 1.05, top: 200, adh: 15.5, ray: 5, vif: 8.5 }, van: { name: 'Fourgon', kind: 'van', P: 120e3, m: 1900, mu: .95, top: 160, adh: 13.5, ray: 5.6, vif: 7.5 },
};
export class Car {
  constructor(scene, world, type = 'hatch', color = '#c8102e') {
    this.w = world; this.scene = scene; this.g = new THREE.Group(); this.body = new THREE.Group(); this.g.add(this.body); scene.add(this.g); this.x = this.z = this.y = 0; this.yaw = 0; this.vx = this.vy = this.r = 0; this.vyY = 0; this.steer = this.sx = 0; this.thr = this.brk = 0; this.pitch = this.roll = 0; this.ax = 0; this.ay = 0; this.slip = 0; this.air = false; this.spin = 0; this.hit = 0; this.n = new THREE.Vector3(0, 1, 0); this.gear = 1; this.rpm = 900; this.k = 3; this.build(type, color);
    this.lamp = new THREE.SpotLight(0xfff0d8, 0, 75, .52, .75, 1.3); this.lamp.position.set(1.6, .72, 0); this.lamp.target.position.set(16, -1.4, 0); this.body.add(this.lamp, this.lamp.target);
  }
  build(type, color) {
    this.type = type; this.spec = CARS[type]; const { parts, B } = carParts(this.spec.kind, true); this.B = B; if (this.vis) { this.body.remove(this.vis); this.wheels.forEach(w => this.g.remove(w)); } const V = this.vis = new THREE.Group();
    const mt = this.mt = { paint: patch(new THREE.MeshStandardMaterial({ color, roughness: .42, metalness: .12, flatShading: true }), { key: 'paint' }), glass: patch(new THREE.MeshStandardMaterial({ color: 0x1f2d38, roughness: .72, metalness: 0, flatShading: true }), { key: 'cglass' }), black: plain({ color: 0x1c1e21, roughness: .8, flatShading: true }, 'cblack'), chrome: plain({ color: 0xc8cbce, roughness: .18, metalness: .95 }, 'cchrome'), light: plain({ color: 0xe9edf0, roughness: .12, metalness: .3, emissive: 0xfff3df, emissiveIntensity: 0 }, 'clight'), tail: plain({ color: 0x7c0d0d, roughness: .2, emissive: 0xff1a10, emissiveIntensity: 0 }, 'ctail') };
    for (const k in parts) { const g = THREE.mergeGeometries(parts[k].map(p => { for (const a of Object.keys(p.attributes)) if (a !== 'position' && a !== 'normal') p.deleteAttribute(a); return p; })), m = new THREE.Mesh(g, mt[k]); m.castShadow = k === 'paint' || k === 'glass' || k === 'black'; m.receiveShadow = k !== 'glass'; V.add(m); }
    // ombre de contact : assoit la voiture sur la route, même sans soleil
    this.blob?.removeFromParent(); this.blob = new THREE.Mesh(new THREE.PlaneGeometry(B.L + 1, B.W + 1).rotateX(-Math.PI / 2).translate(0, .07, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8, uniforms: { h: { value: new THREE.Vector2(B.L / 2 + .5, B.W / 2 + .5) } }, vertexShader: 'varying vec2 v;uniform vec2 h;void main(){v=(uv*2.-1.)*h;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 v;uniform vec2 h;void main(){vec2 d=1.-smoothstep(h-vec2(.8),h,abs(v));gl_FragColor=vec4(0.,0.,0.,d.x*d.y*.62);}' })); this.blob.renderOrder = 1; this.g.add(this.blob);
    this.body.add(V); const wg = wheel(B.r), wm = plain({ vertexColors: true, roughness: .7, metalness: .1, flatShading: true }, 'cwheel'); this.wheels = []; for (const [i, a] of B.ax.entries()) for (const s of [-1, 1]) { const p = new THREE.Group(), m = new THREE.Mesh(wg, wm); m.castShadow = true; p.add(m); p.position.set(a, B.r, s * (B.W / 2 - .115)); p.userData = { a, s, f: i === 0, m }; this.wheels.push(p); this.g.add(p); }
  }
  color(c) { this.mt.paint.color.set(c); }
  pose() { this.posee = this.w.cellAt(this.x, this.z)?.lod === 0; this.y = this.w.ground(this.x, this.z, this.pont === false ? this.w.dem.h(this.x, this.z) : 1e9)[0]; } // sur le tablier d'un pont, ou dessous si la rue passe dessous
  place(x, z, yaw, pont = this.pont) { this.pont = pont; this.x = x; this.z = z; this.yaw = yaw; this.vx = this.vy = this.r = this.vyY = this.sx = 0; this.pose(); this.g.position.set(x, this.y, z); }
  get speed() { return this.vx * 3.6; }
  step(dt, inp) {
    const S = this.spec, B = this.B, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), fx = cy, fz = -sy, rx = sy, rz = cy, v = Math.abs(this.vx), Lf = B.ax[0], Lr = -B.ax[1], Lw = Lf + Lr;
    // sol sous les quatre roues
    let hs = [], kk = 0; for (const [a, s] of [[Lf, -1], [Lf, 1], [-Lr, -1], [-Lr, 1]]) { const o = s * B.W * .43, [h, k] = this.w.ground(this.x + fx * a + rx * o, this.z + fz * a + rz * o, this.y); hs.push(h); if (k === 4) kk = 4; else if ((k === 0 || k === 1 || k === 5) && kk !== 4) kk = 1; } this.k = kk || 3; this.hs = hs;
    const gy = (hs[0] + hs[1] + hs[2] + hs[3]) / 4, off = this.k === 1, water = this.k === 4, mu = S.mu * (off ? .62 : 1) * lerp(1, .72, U.uWet.value) * lerp(1, .5, U.uSnow.value) * (water ? .4 : 1), g = 9.81;
    this.air = this.y > gy + .12; const slope = this.air ? 0 : ((hs[0] + hs[1]) - (hs[2] + hs[3])) / 2 / Lw, bank = this.air ? 0 : ((hs[1] + hs[3]) - (hs[0] + hs[2])) / 2 / (B.W * .86);
    // Conduite de jeu : le volant commande directement la vitesse de rotation. À basse vitesse c'est le rayon de braquage qui compte,
    // au-delà l'adhérence ; braquer à fond coupe une partie des gaz, ce qui fait passer un angle de rue sans avoir à freiner.
    const sec = (off ? .72 : 1) * lerp(1, .86, U.uWet.value) * lerp(1, .68, U.uSnow.value) * (water ? .5 : 1), hb = this.hb = inp.hand && v > 3;
    this.sx = this.sx || 0; { const t = inp.steer, back = Math.abs(t) < Math.abs(this.sx) || t * this.sx < 0; this.sx += clamp(t - this.sx, -dt * (back ? 11 : 7.5), dt * (back ? 11 : 7.5)); }
    const sx = this.sx, tourne = Math.abs(sx) * smooth(8, 15, v);
    let thr = inp.thr, brk = inp.brk; if (inp.brk > 0 && this.vx < .6) { thr = -inp.brk * .7; brk = 0; } if (inp.thr > 0 && this.vx < -.6) { brk = inp.thr; thr = 0; } this.thr = lerp(this.thr, thr, 1 - Math.exp(-dt * 12)); this.brk = brk;
    let ax = 0, ay = 0;
    if (!this.air) {
      const F = Math.min(mu * g * .66, S.P / S.m / Math.max(3, v)), lim = smooth(S.top / 3.6, S.top / 3.6 * .92, v), gaz = 1 - tourne * .8;
      ax += this.thr > 0 ? this.thr * F * lim * gaz : this.thr * Math.min(4.2, F) * smooth(11, 8, v);
      ax -= Math.sign(this.vx) * Math.min(v / dt, brk * mu * g * 1.15 + (hb ? 4.5 : 0) + tourne * 4.2 + .12 + v * v * .00042 + (Math.abs(this.thr) < .02 ? 1.1 : 0) + (off ? .3 + v * .035 : 0) + (water ? v * .8 : 0)); ax -= g * slope / Math.hypot(1, slope) * .8;
      if (Math.abs(this.vx) < .3 && !this.thr && Math.abs(slope) < .3) { this.vx *= .8; ax = 0; }
      const aL = S.adh * sec, rv = Math.min(v / S.ray, aL / Math.max(1, v)) / (1 + (v / 52) ** 2), cible = (sx * rv * (hb ? 1.55 : 1) + clamp(inp.aide || 0, -.5, .5) * smooth(3, 8, v)) * (this.vx < 0 ? -1 : 1);
      this.r += (cible - this.r) * (1 - Math.exp(-dt * S.vif * (hb ? .7 : 1)));
      // l'arrière suit : à l'allure d'une manœuvre il ne glisse pas, plus vite la caisse prend un léger angle, au frein à main elle dérive
      const Lat = Lr * this.r * smooth(12, 4, v), tenue = aL * (hb ? .5 : 1.35); ay = clamp((Lat - this.vy) * (hb ? 4 : 11), -tenue, tenue);
      this.vx += (ax + this.vy * this.r * .5) * dt; this.vy += (ay - this.vx * this.r) * dt;
      const der = Math.abs(Math.atan2(this.vy - Lat, Math.max(3, v))); this.slip = Math.max(der > .09 ? der * 1.6 : der, hb && v > 5 ? .26 : 0, brk > .9 && v > 9 ? .17 : 0);
    } else { this.slip = 0; this.r *= Math.exp(-dt * .6); }
    this.steer = sx * .52 / (1 + v / 34);
    this.ax = lerp(this.ax, ax, 1 - Math.exp(-dt * 7)); this.ay = lerp(this.ay, ay, 1 - Math.exp(-dt * 7));
    this.x += (fx * this.vx + rx * this.vy) * dt; this.z += (fz * this.vx + rz * this.vy) * dt; this.yaw -= this.r * dt;
    if (this.y > gy + .02) { this.vyY -= g * dt; this.y += this.vyY * dt; if (this.y < gy) { if (this.vyY < -3) this.hit = Math.max(this.hit, -this.vyY * .1); this.y = gy; this.vyY = 0; } } else { const up = (gy - this.y) / dt; this.vyY = clamp(up, -2, 9); this.y = lerp(this.y, gy, 1 - Math.exp(-dt * 40)); if (up < 1) this.vyY = Math.max(0, this.vx * slope * .9); }
    this.bump(dt); this.spin += this.vx * dt / B.r;
    const gs = [0, 9, 17, 27, 38, 52, 80]; while (this.gear < 6 && v > gs[this.gear] * (.72 + .28 * Math.max(0, this.thr)) * S.top / 200) this.gear++; while (this.gear > 1 && v < gs[this.gear - 1] * .62 * S.top / 200) this.gear--; const lo = this.gear === 1 ? 0 : gs[this.gear - 1] * .45; this.rpm = lerp(this.rpm, 900 + 5200 * clamp((v - lo * .3) / (gs[this.gear] * S.top / 200), 0, 1) + this.thr * 300, 1 - Math.exp(-dt * 10));
  }
  bump(dt) { // chocs : trois cercles le long de la caisse contre les façades, arbres et voitures garées
    const R = this.B.W * .47, l = this.B.L / 2 - R; for (const o of [l, 0, -l]) {
      const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw); let X = this.x + fx * o, Z = this.z + fz * o, bd = R, bn = null; this.w.collide(X, Z, R, e => { const [d, t] = segDist(X, Z, e[0], e[1], e[2], e[3]); if (d < bd && d > 1e-4) { bd = d; bn = [(X - e[0] - (e[2] - e[0]) * t) / d, (Z - e[1] - (e[3] - e[1]) * t) / d]; } }, this.y); if (!bn) continue; this.push(bn[0], bn[1], R - bd, o);
    }
  }
  push(nx, nz, pen, o) { const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw); this.x += nx * pen; this.z += nz * pen; const wx = cy * this.vx + sy * this.vy, wz = -sy * this.vx + cy * this.vy, vn = wx * nx + wz * nz; if (vn >= 0) return; const tx = -nz, tz = nx, vt = (wx * tx + wz * tz) * .965, nn = -vn * .18, ux = nx * nn + tx * vt, uz = nz * nn + tz * vt; this.vx = ux * cy - uz * sy; this.vy = ux * sy + uz * cy; const lat = nx * sy + nz * cy; { const lon = nx * cy - nz * sy; if (this.vx > 0 && lon < 0 && o >= 0) this.yaw -= lat * Math.min(.06, -lon * .12); } this.hit = Math.max(this.hit, -vn); }
  view(dt, t) {
    const B = this.B, hs = this.hs || [0, 0, 0, 0], pt = this.air ? this.pt || 0 : Math.atan2((hs[0] + hs[1] - hs[2] - hs[3]) / 2, B.ax[0] - B.ax[1]), rl = this.air ? this.rl || 0 : Math.atan2((hs[1] + hs[3] - hs[0] - hs[2]) / 2, B.W * .86), k = 1 - Math.exp(-dt * 12); this.pt = lerp(this.pt || 0, pt, k); this.rl = lerp(this.rl || 0, rl, k);
    this.g.position.set(this.x, this.y, this.z); this.g.rotation.set(0, 0, 0); this.g.rotation.order = 'YZX'; this.g.rotation.y = this.yaw; this.g.rotation.z = this.pt; this.g.rotation.x = -this.rl;
    this.pitch = lerp(this.pitch, clamp(this.ax * .0065, -.055, .045), k); this.roll = lerp(this.roll, clamp(this.ay * .0062, -.085, .085), k); const v = Math.abs(this.vx), rough = this.k === 1 ? .012 : .0022; this.body.rotation.set(this.roll * -1, 0, this.pitch); this.body.position.y = Math.sin(t * 31) * rough * Math.min(1, v / 10) + Math.sin(t * 47) * rough * .6 * Math.min(1, v / 14);
    for (const w of this.wheels) { w.rotation.y = w.userData.f ? -this.steer : 0; w.userData.m.rotation.z = -this.spin; }
    const n = U.uNight.value, on = n > .25 || U.uWet.value > .5; this.lamp.intensity = on ? 900 * Math.max(.12, n) : 0; this.mt.light.emissiveIntensity = on ? 3.2 : .15; this.mt.tail.emissiveIntensity = (this.brk > .05 ? 3.4 : 0) + (on ? .8 : 0);
  }
}

export class Sound {
  start() {
    if (this.c) { this.c.resume(); return; } try { const c = this.c = new (window.AudioContext || window.webkitAudioContext)(), m = this.m = c.createGain(); m.gain.value = .5; m.connect(c.destination); const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const noise = (type, f, Q) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = nb; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = Q; g.gain.value = 0; s.connect(b).connect(g).connect(m); s.start(); return { b, g }; };
      this.o = [['sawtooth', 1, .32], ['square', .5, .2], ['sawtooth', 1.5, .1]].map(([t, k, a]) => { const o = c.createOscillator(), g = c.createGain(); o.type = t; g.gain.value = a; o.connect(g); o.start(); return { o, g, k }; }); this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 1.2; this.eg = c.createGain(); this.eg.gain.value = 0; this.o.forEach(o => o.g.connect(this.lp)); this.lp.connect(this.eg).connect(m); this.road = noise('lowpass', 420, .5); this.wind = noise('bandpass', 700, .4); this.sk = noise('bandpass', 1150, 5); this.rn = noise('highpass', 2400, .3); this.th = noise('lowpass', 170, 1);
    } catch { this.c = null; }
  }
  set(car, wx, mute) { if (!this.c) return; const t = this.c.currentTime, v = Math.abs(car.vx), f = car.rpm / 60 * 2, S = (p, x, k = .05) => p.setTargetAtTime(x, t, k); this.o.forEach(o => S(o.o.frequency, f * o.k, .03)); S(this.lp.frequency, 260 + car.rpm * .22 + Math.max(0, car.thr) * 900); S(this.eg.gain, .05 + .09 * Math.max(0, Math.abs(car.thr)) + .03 * car.rpm / 6000); S(this.road.g.gain, Math.min(.34, v * .008) * (car.k === 1 ? 1.7 : 1)); S(this.road.b.frequency, car.k === 1 ? 240 : 380 + v * 9); S(this.wind.g.gain, Math.min(.2, v * v * .00011)); S(this.sk.g.gain, clamp((car.slip - .13) * 1.4, 0, .22) * Math.min(1, v / 8) * (car.k === 1 ? .2 : 1), .04); S(this.rn.g.gain, wx.rain * .07); if (car.hit > 1) { this.th.g.gain.cancelScheduledValues(t); this.th.g.gain.setValueAtTime(Math.min(1.4, car.hit * .16), t); this.th.g.gain.exponentialRampToValueAtTime(.001, t + .28); } car.hit = 0; S(this.m.gain, mute ? 0 : .5); }
}
