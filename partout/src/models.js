// Modèles 3D construits en code : voitures, arbres, mobilier urbain. Avant = +x.
import * as THREE from '../vendor/three.js';
import { hash, clamp, lerp, smooth } from './geo.js';

const col = (g, c) => { const k = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
const fin = gs => { gs = gs.map(g => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; }); return THREE.mergeGeometries(gs); };
const box = (x, y, z, w, h, d, c, ry = 0) => col(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z), c);
const cyl = (x, y, z, r0, r1, h, c, n = 6) => col(new THREE.CylinderGeometry(r1, r0, h, r0 < .1 ? 4 : Math.min(n, 6), 1, r0 < .1).translate(x, y + h / 2, z), c); // peu de faces : style à facettes

/* ---------- voitures ---------- */
// Profils : L longueur, W largeur, H hauteur, capot, ligne de toit [x, y]…
export const BODY = {
  hatch: { L: 4.05, W: 1.76, H: 1.46, ax: [1.27, -1.3], r: .315, belt: .93, nose: .7, hood: .95, roof: [[-1.98, .95], [-1.86, 1.12], [-1.5, 1.4], [-.9, 1.455], [-.1, 1.46], [.35, 1.4], [1.12, .95]] },
  sedan: { L: 4.65, W: 1.82, H: 1.44, ax: [1.45, -1.38], r: .33, belt: .93, nose: .68, hood: .93, roof: [[-1.72, .98], [-1.05, 1.36], [-.6, 1.43], [-.05, 1.44], [.4, 1.38], [1.18, .94]] },
  suv: { L: 4.45, W: 1.86, H: 1.66, ax: [1.38, -1.32], r: .36, belt: 1.04, nose: .84, hood: 1.06, roof: [[-2.16, 1.06], [-2.02, 1.3], [-1.75, 1.6], [-.9, 1.66], [0, 1.65], [.45, 1.56], [1.15, 1.07]] },
  van: { L: 5.0, W: 1.96, H: 1.98, ax: [1.62, -1.5], r: .34, belt: 1.12, nose: .86, hood: 1.1, roof: [[-2.46, 1.12], [-2.44, 1.7], [-2.3, 1.95], [-1, 1.98], [.55, 1.95], [.95, 1.75], [1.65, 1.12]] },
};
const curve = pts => x => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const a = pts[Math.max(0, i - 2)], b = pts[i - 1], c = pts[i], d = pts[Math.min(pts.length - 1, i + 1)], t = (x - b[0]) / (c[0] - b[0]), h = c[0] - b[0]; const m0 = (c[1] - a[1]) / (c[0] - a[0] || 1) * h, m1 = (d[1] - b[1]) / (d[0] - b[0] || 1) * h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * b[1] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * c[1] + (t3 - t2) * m1; } return pts[pts.length - 1][1]; };

const LOWI = [0, 2, 4, 6, 8];
export function carParts(kind = 'hatch', hi = true) {
  const B = BODY[kind], hl = B.L / 2, lv = +hi, NS = [7, 12][lv], ra = B.r + .055, parts = { paint: [], glass: [], black: [], light: [], tail: [], chrome: [] };
  const xs = new Set(); for (let i = 0; i <= NS; i++) xs.add(+(-hl + B.L * i / NS).toFixed(4));
  for (const [x] of B.roof) xs.add(+x.toFixed(4)); const na = [3, 6][lv]; for (const a of B.ax) for (let i = 0; i <= na; i++) { const t = Math.PI * i / na; xs.add(+clamp(a + Math.cos(t) * ra, -hl, hl).toFixed(4)); }
  const X = [...xs].sort((a, b) => a - b), end = x => { const d = hl - Math.abs(x); return d; };
  const wid = x => { const d = end(x), f = x > 0 ? .62 : .42; return (B.W / 2) * (1 - .3 * Math.pow(clamp(1 - d / f, 0, 1), 2.6) - (x > 0 ? .02 : 0)); };
  const roof = curve(B.roof), r0 = B.roof[0][0], r1 = B.roof[B.roof.length - 1][0];
  const top = x => x > r1 ? lerp(B.hood, B.nose + .06, Math.pow((x - r1) / (hl - r1), 1.7)) : x < r0 ? lerp(B.belt + .05, B.belt - .02, (r0 - x) / Math.max(.05, hl + r0)) : B.belt + .02;
  const bot = x => { let y = .2 + .12 * Math.pow(clamp(1 - end(x) / .5, 0, 1), 2); for (const a of B.ax) { const d = Math.abs(x - a); if (d < ra) y = Math.max(y, B.r + Math.sqrt(Math.max(0, ra * ra - d * d)) * 1.0); } return y; };
  const mesh = (rows, pick) => { // rangées de points → maillage lissé, réparti par matière
    const P = [], n = rows[0].length; rows.forEach(r => r.forEach(p => P.push(...p))); const idx = {}, all = [];
    for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < n; j++) { const a = i * n + j, b = a + n, k = pick(i, j); if (!k) continue; const t = [a, b + 1, b, a, a + 1, b + 1]; (idx[k] ??= []).push(...t); all.push(...t); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(all); g.computeVertexNormals();
    for (const k in idx) { const q = g.clone(); q.setIndex(idx[k]); parts[k].push(q.toNonIndexed()); }
  };
  // caisse : du bas de caisse gauche au bas de caisse droit
  const half = x => { const w = wid(x), yb = bot(x), t = top(x), sh = Math.max(t - .1, yb + .02), mid = clamp(.56, yb + .01, sh); return [[yb, w * .955], [lerp(yb, mid, .4), w * .985], [mid, w], [lerp(mid, sh, .55), w * .992], [sh, w * .968], [t - .025, w * .915], [t + .008, w * .8], [t + .02, w * .4], [t + .024, 0]].filter((_, i) => hi || LOWI.includes(i)); };
  const rows = X.map(x => { const h = half(x), k = clamp(1 - end(x) / .16, 0, 1), xb = x - Math.sign(x) * 0; return [...h.map(([y, z]) => [xb - Math.sign(x) * k * .06 * (y > .8 ? 1 : 0), y, -z]), ...h.slice(0, -1).reverse().map(([y, z]) => [xb - Math.sign(x) * k * .06 * (y > .8 ? 1 : 0), y, z])]; });
  const tall = kind === 'van' || kind === 'suv', nh = half(0).length, isT = j => { const q = j < nh - 1 ? j : 2 * (nh - 1) - 1 - j; return hi ? q === 3 || tall && q === 2 : q === 1; };
  mesh(rows, (i, j) => X[i] < -hl + (hi ? .22 : .1) && isT(j) ? 'tail' : (j === 0 || j === rows[0].length - 2) && Math.min(...B.ax.map(a => Math.abs(X[i] - a))) > ra ? 'black' : 'paint');
  for (const s of [-1, 1]) {                    // faces avant et arrière, légèrement bombées
    const h = half(s * hl), nz = [4, 5][lv], R = [];
    for (let k = 0; k <= nz; k++) { const u = -1 + 2 * k / nz; R.push(h.slice(0, -1).map(([y, z]) => [s * (hl + (.045 + (y < .52 ? .035 : 0)) * (1 - u ** 4)) - s * clamp(1 - 0, 0, 1) * .06 * (y > .8 ? 1 : 0), y, u * z])); }
    mesh(s > 0 ? R : R.reverse(), (i, j) => s < 0 && (i < 1 || i >= nz - 1) && isT(j) ? 'tail' : s > 0 && Math.abs(-1 + 2 * (i + .5) / nz) < .62 && (hi ? j === 2 || j === 3 : j === 1) ? 'black' : h[j + 1][0] < .5 ? 'black' : 'paint');
  }
  // habitacle
  const gx = X.filter(x => x >= r0 && x <= r1); if (gx[0] > r0) gx.unshift(r0); if (gx[gx.length - 1] < r1) gx.push(r1);
  const winR = kind === 'van' ? -.2 : r0 + (kind === 'sedan' ? .52 : .34), bP = [B.ax[1] + .52, .02], front = B.roof[B.roof.length - 2][0], back = B.roof[2][0];
  const gh = gx.map(x => { const w = wid(x), y = Math.max(roof(x), top(x)), t = clamp((y - B.belt) / (B.H - B.belt), 0, 1), wr = w * lerp(.9, .72, t), yb = top(x) - .02; return [[yb, w * .9], [lerp(yb, y, .08), w * lerp(.9, .72, .1 * t)], [lerp(yb, y, .86), wr * 1.012], [y - .012 * t, wr * .93], [y + .012 * t, wr * .5], [y + .02 * t, 0]].filter((_, i) => hi || i !== 4); });
  const grow = gh.map((h, i) => [...h.map(([y, z]) => [gx[i], y, -z]), ...h.slice(0, -1).reverse().map(([y, z]) => [gx[i], y, z])]);
  const nG = grow[0].length; mesh(grow, (i, j) => { const x = (gx[i] + gx[i + 1]) / 2, side = j === 1 || j === nG - 3; if (side) return x > winR && x < r1 - .12 && !bP.some(b => Math.abs(x - b) < .045) ? 'glass' : 'paint'; if (j === 0 || j === nG - 2) return 'paint'; const mid2 = j >= 3 && j <= nG - 5; return mid2 && (x > front + .02 || x < (kind === 'van' ? -9 : back - .02)) ? 'glass' : 'paint'; });
  const push = (k, g) => parts[k].push(g.index ? g.toNonIndexed() : g), bx = (w, h, d, x, y, z, ry = 0, rz = 0) => new THREE.BoxGeometry(w, h, d).rotateZ(rz).rotateY(ry).translate(x, y, z), W = B.W / 2;
  // passages de roue et dessous
  push('black', bx(B.L * .93, .16, B.W * .84, 0, .3, 0)); for (const a of B.ax) push('black', bx(ra * 1.9, .5, B.W * .8, a, .42, 0));
  // optiques, calandre, plaques, rétroviseurs
  for (const s of [-1, 1]) {
    const yh = B.nose - .03, wf = wid(hl - .1); push('light', new THREE.SphereGeometry(1, [6, 8][lv], [3, 4][lv]).scale(.13, .062, .17).rotateY(-s * .5).translate(hl - .135, yh, s * (wf - .06))); push('black', new THREE.SphereGeometry(1, [6, 8][lv], [3, 4][lv]).scale(.128, .082, .205).rotateY(-s * .5).translate(hl - .14, yh - .004, s * (wf - .06)));
    
    push('paint', new THREE.SphereGeometry(1, [5, 6][lv], [3, 4][lv]).scale(.075, .07, .11).translate(r1 - .28, B.belt + .09, s * (W + .08))); push('black', bx(.04, .03, .12, r1 - .26, B.belt + .05, s * (W - .01)));
    if (hi) { for (const d of [B.ax[1] + .56, .04, r1 - .2]) push('black', bx(.008, B.belt - .38, .012, d, (B.belt + .3) / 2, s * wid(d) * .995)); for (const d of [-.62, .42]) push('chrome', bx(.16, .022, .03, d - .1, B.belt - .13, s * (wid(d) * .985))); }
  }
  push('chrome', bx(.02, .045, .16, hl + .05, B.nose - .035, 0));
  push('light', bx(.012, .11, .5, hl + .088, .46, 0)); push('chrome', bx(.012, .11, .5, -hl - .05, B.belt - .28, 0));
  return { parts, B };
}
export function wheel(r, hi = true) {
  const n = hi ? 14 : 10, t = new THREE.LatheGeometry([[r * .62, -.1], [r * .9, -.105], [r * .985, -.08], [r, -.03], [r, .03], [r * .985, .08], [r * .9, .105], [r * .62, .1]].map(p => new THREE.Vector2(...p)), n).rotateX(Math.PI / 2), G = [col(t, '#17181a')];
  G.push(col(new THREE.CylinderGeometry(r * .64, r * .64, .14, n).rotateX(Math.PI / 2), '#25272a')); for (let i = 0; i < 5; i++) for (const s of [-1, 1]) G.push(col(new THREE.BoxGeometry(r * .13, r * .56, .03).translate(0, r * .33, s * .085).rotateZ(i / 5 * 6.2832), '#b9bdc2'));
  for (const s of [-1, 1]) G.push(col(new THREE.CylinderGeometry(r * .13, r * .13, .03, 6).rotateX(Math.PI / 2).translate(0, 0, s * .095), '#d0d3d6'), col(new THREE.TorusGeometry(r * .62, r * .035, 3, n).translate(0, 0, s * .09), '#c2c6ca'));
  return fin(G);
}
export function simpleCar(kind, near = false) { // voiture garée ou en circulation : un seul maillage teinté par instance
  const { parts, B } = carParts(kind, near ? 1 : 0), C = { paint: '#f2f2f2', glass: '#24333f', black: '#1c1e21', light: '#e8e8e2', tail: '#8e1212', chrome: '#9a9d9f' }, G = [];
  for (const k in parts) for (const g of parts[k]) G.push(col(g, C[k])); if (near) { const w = wheel(B.r, false); for (const a of B.ax) for (const s of [-1, 1]) G.push(w.clone().translate(a, B.r, s * (B.W / 2 - .115))); return fin(G); } for (const a of B.ax) for (const s of [-1, 1]) { const w = new THREE.CylinderGeometry(B.r, B.r, .2, 8).rotateX(Math.PI / 2).translate(a, B.r, s * (B.W / 2 - .12)); G.push(col(w, '#131416')); G.push(col(new THREE.CylinderGeometry(B.r * .6, B.r * .6, .21, 6).rotateX(Math.PI / 2).translate(a, B.r, s * (B.W / 2 - .12)), '#8b8f93')); }
  return fin(G);
}

export function tinyCar(kind) { // voiture lointaine : silhouette extrudée, une centaine de triangles
  const B = BODY[kind], hl = B.L / 2, W = B.W / 2, V = [], C = [], tri = (a, b, c, k) => { V.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) C.push(k.r, k.g, k.b); }, K = c => new THREE.Color(c), pt = K('#f2f2f2'), gl = K('#24333f'), bk = K('#1c1e21');
  const ex = (P, w, side, rim) => { for (const s of [-1, 1]) for (let i = 1; i + 1 < P.length; i++) { const t = [P[0], P[i], P[i + 1]].map(([x, y]) => [x, y, s * w(y)]); tri(...(s > 0 ? t : t.reverse()), side); } P.forEach((a, i) => { const b = P[(i + 1) % P.length], q = (p, s) => [p[0], p[1], s * w(p[1])], k = rim(i); tri(q(b, -1), q(b, 1), q(a, 1), k); tri(q(b, -1), q(a, 1), q(a, -1), k); }); };
  ex([[-hl, .3], [hl, .3], [hl, B.nose], [B.roof[B.roof.length - 1][0], B.hood], [-hl, B.belt + .03]], () => W * .96, pt, () => pt);
  const R = B.roof, f = R[R.length - 1][0], r = R[0][0], top = [R[2][0], R[R.length - 2][0]]; ex([[r, B.belt], [f, B.belt], [top[1], B.H - .06], [top[0], B.H - .04]], y => W * (y > B.belt + .1 ? .7 : .9), gl, i => i === 2 ? pt : gl);
  for (const a of B.ax) for (const s of [-1, 1]) { const n = 6, z = s * W * .98, p = i => [a + Math.cos(i / n * 6.2832) * B.r, B.r + Math.sin(i / n * 6.2832) * B.r, z]; for (let i = 1; i + 1 < n; i++) { const t = [p(0), p(i), p(i + 1)]; tri(...(s > 0 ? t : t.reverse()), bk); } }
  for (const s of [-1, 1]) for (const [x, c] of [[hl + .02, '#e8e8e2'], [-hl - .02, '#8e1212']]) { const y = B.nose - .08, z = s * W * .7, q = [[x, y, z - .16], [x, y, z + .16], [x, y + .13, z + .16], [x, y + .13, z - .16]]; const o = x > 0 ? [0, 3, 2, 1] : [0, 1, 2, 3]; tri(q[o[0]], q[o[1]], q[o[2]], K(c)); tri(q[o[0]], q[o[2]], q[o[3]], K(c)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals(); return g;
}

/* ---------- arbres ---------- */
// Silhouettes à facettes. aL : x = 0 feuillage, 1 bois, 2 conifère, 3 persistant clair ; y = 1 : branche visible seulement l'hiver ; z = lumière ; w = hasard par face
export function treeGeo(type, lod, bare = false) {
  const P = [], L = [], R = (a, b = 0) => hash(a, b, type * 7 + 3); let f = 0;
  const tri = (a, b, c, k, z, y = 0) => { const w = R(f++, 5); for (const p of [a, b, c]) { P.push(...p); L.push(k, y, typeof z === 'function' ? z(p) : z, w); } };
  const tube = (a, b, r0, r1, n, y = 0, k = 1) => { const d = b.map((v, i) => v - a[i]), l = Math.hypot(...d) || 1, u = d.map(v => v / l), e = Math.abs(u[1]) < .9 ? [0, 1, 0] : [1, 0, 0], s = [u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]], m = Math.hypot(...s), S = s.map(v => v / m), T = [u[1] * S[2] - u[2] * S[1], u[2] * S[0] - u[0] * S[2], u[0] * S[1] - u[1] * S[0]], at = (c, r, i) => { const q = i / n * 6.2832, x = Math.cos(q) * r, z = Math.sin(q) * r; return c.map((v, j) => v + S[j] * x + T[j] * z); }; for (let i = 0; i < n; i++) { const A = at(a, r0, i), B = at(a, r0, i + 1), C = at(b, r1, i + 1), D = at(b, r1, i); tri(A, B, C, k, .6, y); if (r1 > .01) tri(A, C, D, k, .6, y); } };
  const blob = (c, r, det, k, sq = .92, y0 = 3, y1 = 9) => { const g = new THREE.IcosahedronGeometry(1, det), p = g.attributes.position, key = v => Math.round(v * 97), q = i => { const v = [p.getX(i), p.getY(i), p.getZ(i)], h = .82 + .36 * hash(key(v[0]) + c[0] * 3, key(v[1]) + type, key(v[2])); return [c[0] + v[0] * r * h, c[1] + v[1] * r * h * sq, c[2] + v[2] * r * h]; }; for (let i = 0; i < p.count; i += 3) tri(q(i), q(i + 1), q(i + 2), k, v => clamp((v[1] - y0) / (y1 - y0), 0, 1)); };
  if (type === 0) {
    tube([0, -.3, 0], [.05, 4.2, 0], .24, .14, lod ? 3 : 6); if (bare) { /* que du bois */ } else if (lod) blob([0, 5.9, 0], 2.85, 0, 0, 1); else { blob([0, 6.1, 0], 2.45, 1, 0, 1.02); for (let i = 0; i < 3; i++) { const a = i * 2.1 + .4; blob([Math.cos(a) * 1.55, 4.9 + (i % 2) * .7, Math.sin(a) * 1.55], 1.45 + R(i) * .3, 0, 0); } }
    const nb = !bare ? 0 : lod ? 6 : 9; for (let i = 0; i < nb; i++) { const a = i * 2.4, up = .5 + R(i, 1) * .5, l = 2.3 + R(i, 2) * 1.3, h0 = 2.6 + 1.6 * i / nb, b = [Math.cos(a) * l * (1.15 - up * .6), h0 + l * up * 1.1, Math.sin(a) * l * (1.15 - up * .6)]; tube([.04, h0, 0], b, .1, .035, 3); if (!lod) for (let j = 0; j < 3; j++) { const t = .45 + j * .25, m = [b[0] * t, h0 + (b[1] - h0) * t, b[2] * t], a2 = a + (j - 1) * .9, l2 = 1.2 + R(i, j + 4) * .7; tube(m, [m[0] + Math.cos(a2) * l2 * .7, m[1] + l2 * .8, m[2] + Math.sin(a2) * l2 * .7], .045, .006, 3); } } if (bare) tube([.05, 4.1, 0], [.2, 7.6, .1], .13, .01, 4);
  } else if (type === 1) {
    tube([0, -.3, 0], [0, 2, 0], .2, .15, lod ? 3 : 5); const n = lod ? 2 : 4, m = lod ? 5 : 8; for (let k = 0; k < n; k++) { const t = k / n, y = 1.3 + t * 6.6, h = lod ? 5 : 3.3 - t * .9, r = lod ? 2.4 - t * 1.6 : 2.45 - t * 1.75, ph = k * .5, V = i => { const a = i / m * 6.2832 + ph, e = r * (.9 + .2 * hash(i % m, k, 9)); return [Math.cos(a) * e, y - .25 * hash(i % m, k), Math.sin(a) * e]; }; for (let i = 0; i < m; i++) { tri(V(i + 1), V(i), [0, y + h, 0], 2, q => q[1] > y + 1 ? .95 : .3 + t * .4); tri(V(i), V(i + 1), [0, y + .35, 0], 2, .12); } }
  } else if (type === 2) {
    const n = lod ? 2 : 4, C = t => [Math.sin(t * 1.1) * .7, t * 7, 0]; for (let k = 0; k < n; k++) tube(C(k / n), C((k + 1) / n), .2 - .07 * k / n, .2 - .07 * (k + 1) / n, lod ? 3 : 5); const c = C(1), m = lod ? 6 : 10; for (let i = 0; i < m; i++) { const a = i / m * 6.2832 + .3, e = .55 - R(i) * .5, d = [Math.cos(a), Math.sin(a)], s = [-d[1], d[0]], pt = (u, w, dy = 0) => [c[0] + d[0] * u + s[0] * w, c[1] + e * u - .2 * u * u + dy, c[2] + d[1] * u + s[1] * w]; for (const [u0, u1, w0, w1] of [[0, 1.3, .06, .42], [1.3, 2.9, .42, .02]]) for (const sg of [-1, 1]) { const A = pt(u0, 0, .05), B = pt(u1, 0, .05), Q = pt(u1, w1 * sg, -.16), S = pt(u0, w0 * sg, -.16); const l = .5 + .3 * (sg > 0); for (const T of sg > 0 ? [[A, S, Q], [A, Q, B]] : [[A, Q, S], [A, B, Q]]) { tri(...T, 3, l); tri(T[0], T[2], T[1], 3, l - .25); } } }
  } else { blob([0, .62, 0], .82, lod ? 0 : 1, 3, .8, 0, 1.4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aL', new THREE.Float32BufferAttribute(L, 4)); g.computeVertexNormals(); return g;
}

/* ---------- mobilier ---------- */
export function propGeos(cc) {
  const G = '#3c4348', D = '#23272a', g = {}, us = cc === 'US' || cc === 'CA';
  g.lamp = fin([cyl(0, 0, 0, .09, .055, 7.2, G, 8), col(new THREE.CylinderGeometry(.035, .045, 1.5, 6).rotateZ(Math.PI / 2 - .12).translate(.7, 7.22, 0), G), box(1.55, 7.3, 0, .62, .09, .24, D)]);
  g.lampHead = fin([box(1.55, 7.245, 0, .5, .03, .18, '#ffffff')]);
  const head = (x, y, z) => [box(x, y, z, .2, .86, .28, D), ...['#c92a1c', '#e09a1a', '#1fa34a'].map((c, i) => col(new THREE.CylinderGeometry(.09, .09, .03, 8).rotateZ(Math.PI / 2).translate(x + .115, y + .27 - i * .27, z), i === 2 ? c : '#3a1c14'))];
  g.signal = fin([cyl(0, 0, 0, .07, .06, 3.3, us ? '#6b6f70' : G, 8), ...head(.12, 2.75, 0), ...(us ? [col(new THREE.CylinderGeometry(.05, .07, 6, 6).rotateX(Math.PI / 2).translate(0, 5.6, 3), '#6b6f70'), cyl(0, 3.2, 0, .06, .06, 2.4, '#6b6f70', 8), ...head(.12, 5.4, 5.4)] : [box(.1, 1.45, 0, .12, .34, .13, D)])]);
  const oct = new THREE.CylinderGeometry(.38, .38, .02, 8).rotateY(Math.PI / 8).rotateZ(Math.PI / 2), ring = new THREE.CylinderGeometry(.42, .42, .015, 8).rotateY(Math.PI / 8).rotateZ(Math.PI / 2);
  g.stop = fin([cyl(0, 0, 0, .035, .035, 2.6, '#9a9d9e', 6), col(ring.translate(.04, 2.45, 0), '#f2f2f0'), col(oct.translate(.052, 2.45, 0), '#b0161a'), box(.07, 2.45, 0, .01, .14, .5, '#f2f2f0')]);
  g.yield = fin([cyl(0, 0, 0, .035, .035, 2.6, '#9a9d9e', 6), col(new THREE.CylinderGeometry(.5, .5, .02, 3).rotateY(-Math.PI / 2 * 0).rotateZ(Math.PI / 2).rotateX(Math.PI).translate(.045, 2.4, 0), '#c0191d'), col(new THREE.CylinderGeometry(.33, .33, .02, 3).rotateZ(Math.PI / 2).rotateX(Math.PI).translate(.056, 2.4, 0), '#f4f4f2')]);
  g.bench = fin([0, 1, 2].map(i => box(-.16 + i * .16, .45, 0, .13, .035, 1.7, '#7a5636')).concat([0, 1].map(i => box(-.27 - i * .03, .62 + i * .17, 0, .03, .12, 1.7, '#7a5636')), [-.65, .65].flatMap(z => [box(.12, .22, z, .05, .44, .05, D), box(-.24, .42, z, .05, .84, .05, D)])));
  g.bin = fin([cyl(0, 0, 0, .2, .23, .85, '#2f4a3c', 10), cyl(0, .85, 0, .25, .22, .07, D, 10)]); g.bollard = fin([cyl(0, 0, 0, .06, .055, .92, D, 8), cyl(0, .92, 0, .065, .03, .07, '#c9c9c4', 8)]);
  g.hydrant = us ? fin([cyl(0, 0, 0, .13, .12, .6, '#b8211c', 10), cyl(0, .6, 0, .14, .04, .14, '#b8211c', 10), box(0, .42, 0, .12, .12, .42, '#8e1815')]) : fin([box(0, .5, 0, .22, 1, .3, '#b8211c')]);
  g.busstop = fin([cyl(0, 0, 0, .04, .04, 2.8, D, 6), box(0, 2.45, .24, .04, .62, .46, '#1c5fa8'), box(0, 1.4, .2, .03, .6, .36, '#e8e8e4')]);
  g.shelter = fin([box(-.7, 2.45, 0, 1.5, .08, 3.9, D), ...[-1.85, 1.85].map(z => box(-1.35, 1.2, z, .07, 2.4, .07, D)), ...[-1.85, 1.85].map(z => box(-.1, 1.2, z, .07, 2.4, .07, D)), box(-1.38, 1.35, 0, .02, 1.9, 3.7, '#5f7378'), box(-1.05, .48, 0, .32, .05, 2.4, '#8c8f90'), box(-.7, 1.3, 1.86, 1.1, 1.8, .1, '#d8dcdc')]);
  g.mast = fin([cyl(0, 0, 0, .13, .1, 7.6, '#5b6468', 8), col(new THREE.CylinderGeometry(.035, .035, 3, 5).rotateZ(Math.PI / 2).translate(1.5, 6.4, 0), '#5b6468')]); g.recycling = fin([box(0, .75, 0, 1.2, 1.5, 1.3, '#3d6a55'), box(0, 1.53, 0, 1.24, .08, 1.34, '#e0b93a')]);
  g.postbox = cc === 'FR' ? fin([box(0, .8, 0, .34, 1.15, .42, '#f2c617')]) : fin([cyl(0, 0, 0, .22, .22, 1.3, us ? '#1f3f7a' : '#b31b1b', 12), cyl(0, 1.3, 0, .25, .1, .14, us ? '#1f3f7a' : '#b31b1b', 12)]);
  g.pole = fin([cyl(0, 0, 0, .15, .11, 9, '#6b5a48', 7), box(0, 8.3, 0, .1, .1, 1.9, '#6b5a48')]); g.bikes = fin([-.7, 0, .7].flatMap(z => [col(new THREE.TorusGeometry(.38, .028, 3, 6, Math.PI).rotateY(0).translate(0, .42, z), '#8c9093'), box(-.38, .21, z, .05, .42, .05, '#8c9093'), box(.38, .21, z, .05, .42, .05, '#8c9093')]));
  g.cabinet = fin([box(0, .6, 0, .4, 1.2, .9, '#a9aca4')]); const leg = []; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) leg.push(col(new THREE.CylinderGeometry(.08, .12, 30.2, 4).rotateX(b * .1).rotateZ(-a * .1).translate(a * 1.5, 15, b * 1.5), '#8d9396')); g.pylon = fin([...leg, box(0, 24, 0, .3, .3, 13, '#8d9396'), box(0, 28, 0, .3, .3, 9, '#8d9396')]);
  // terrasses : table et deux chaises, parasols, bacs à plantes
  ['#b8322a', '#3f6b52', '#c9a36a'].forEach((c, i) => { g['table' + i] = fin([cyl(0, .7, 0, .34, .34, .035, i === 2 ? '#7a5636' : '#e9e6dc', 6), cyl(0, 0, 0, .05, .035, .7, D, 4), cyl(0, 0, 0, .2, .05, .04, D, 5), ...[-1, 1].flatMap(s => [box(s * .62, .44, 0, .4, .04, .4, c), box(s * .82, .72, 0, .04, .42, .4, c), box(s * .47, .21, 0, .03, .42, .34, D), box(s * .79, .21, 0, .03, .42, .34, D)])]); });
  ['#f1ead8', '#c4362c', '#2f6b57', '#27496d', '#e3a02f'].forEach((c, i) => { const k = new THREE.Color(c).multiplyScalar(.8).getStyle(); g['parasol' + i] = fin([cyl(0, 0, 0, .04, .035, 2.5, '#d9d4c6', 4), col(new THREE.ConeGeometry(1.38, .5, 8).translate(0, 2.55, 0), c), col(new THREE.CylinderGeometry(1.38, 1.36, .14, 8, 1, true).translate(0, 2.24, 0), k), cyl(0, 0, 0, .24, .2, .08, D, 6)]); });
  const feu = (x, y, z, r, c) => col(new THREE.IcosahedronGeometry(r, 0).rotateY(x * 7).translate(x, y, z), c);
  g.bac = fin([box(0, .22, 0, .8, .44, .36, '#8a5a3a'), feu(-.2, .58, 0, .24, '#4d7a35'), feu(.12, .62, .03, .27, '#5c8a3b'), feu(.3, .52, -.03, .19, '#456f33'), feu(-.05, .82, .05, .08, '#e25a6b'), feu(.24, .8, .08, .07, '#f2c84b'), feu(-.3, .74, .08, .07, '#e25a6b')]);
  return g;
}
