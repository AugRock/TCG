// Lit une façade photographiée et en tire une fiche : couleur, étages, colonnes de fenêtres, volets, balcons, vitrines…
// Aucune image n'est gardée : le jeu redessine ensuite la façade avec ses propres formes et ses propres couleurs.
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, med = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export const dist = (a, b) => Math.hypot((a[0] - b[0]) * .75, (a[1] - b[1]) * 1.7, (a[2] - b[2]) * 1.25);
// L = luminance, A = r−v, B = (r+v)/2−b
export const toRGB = ([L, A, B]) => { const s = L + A * .145 + B * .11, r = s + A / 2, g = s - A / 2; return [r, g, (r + g) / 2 - B].map(v => Math.round(clamp(v, 0, 255))); };

class Sum { // sommes cumulées : moyenne instantanée d'un rectangle
  constructor(p, w, h) { this.w = w; this.h = h; const s = this.s = new Float64Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += p[y * w + x]; s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + r; } } }
  m(x0, y0, x1, y1) { const W = this.w + 1; if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > this.w) x1 = this.w; if (y1 > this.h) y1 = this.h; if (x1 <= x0 || y1 <= y0) return 0; return (this.s[y1 * W + x1] - this.s[y0 * W + x1] - this.s[y1 * W + x0] + this.s[y0 * W + x0]) / ((x1 - x0) * (y1 - y0)); }
}
// couleur la plus répandue d'une zone (moyenne autour du pic d'un histogramme lissé)
function mode(P, w, x0, x1, y0, y1) {
  const H = new Map(), k = (a, b, c) => ((a + 64) << 16) | ((b + 64) << 8) | (c + 64), st = (x1 - x0) * (y1 - y0) > 30000 ? 2 : 1; let n = 0;
  for (let y = y0; y < y1; y += st) for (let x = x0; x < x1; x += st) { const i = y * w + x; if (!P.V[i]) continue; n++; const q = k(Math.round(P.L[i] / 14), Math.round(P.A[i] / 7), Math.round(P.B[i] / 9)); H.set(q, (H.get(q) || 0) + 1); }
  if (n < 20) return null; let best = 0, c = null; for (const q of H.keys()) { let s = 0; const a = (q >> 16) - 64, b = ((q >> 8) & 255) - 64, e = (q & 255) - 64; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let l = -1; l < 2; l++) s += (H.get(k(a + i, b + j, e + l)) || 0) * (i || j || l ? .5 : 1); if (s > best) { best = s; c = [a * 14, b * 7, e * 9]; } }
  let m = 0; for (let it = 0; it < 2; it++) { let a = 0, b = 0, e = 0; m = 0; for (let y = y0; y < y1; y += st) for (let x = x0; x < x1; x += st) { const i = y * w + x; if (P.V[i] && dist([P.L[i], P.A[i], P.B[i]], c) < 24) { a += P.L[i]; b += P.A[i]; e += P.B[i]; m++; } } if (!m) break; c = [a / m, b / m, e / m]; }
  return { c, f: m / n, n };
}
// Redresse une prise de vue penchée : pente des lignes horizontales puis des verticales
function level(px, w, h, x0, x1, ppm) {
  const y0 = Math.min(Math.round(2.5 * ppm), h >> 2), W = x1 - x0, lum = (x, y) => { const i = (y * w + x) * 4; return px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11; }; if (W < 4 * ppm || h - y0 < 4 * ppm) return 0;
  const gx = [], gy = []; for (let y = y0 + 1; y < h - 1; y += 2) for (let x = x0 + 1; x < x1 - 1; x += 2) { if (!px[(y * w + x) * 4 + 3]) continue; const a = Math.abs(lum(x + 1, y) - lum(x - 1, y)), b = Math.abs(lum(x, y + 1) - lum(x, y - 1)); if (b > 22 && b > a * 1.5) gy.push([x - x0, y, Math.min(b, 90)]); if (a > 22 && a > b * 1.5) gx.push([y - y0, x - x0, Math.min(a, 90)]); }
  const fit = (g, n, mid) => { if (g.length < 60) return 0; let best = 0, bs = 0, base = 0; const H = new Float32Array(n * 2); for (let s = -18; s <= 18; s++) { const k = s * .022; H.fill(0); for (const [u, v, e] of g) { const q = v - k * (u - mid) + n / 2; if (q >= 0 && q < n * 2 - 1) { const j = q | 0, f = q - j; H[j] += e * (1 - f); H[j + 1] += e * f; } } let t = 0; for (let i = 1; i < H.length; i++) t += (H[i] - H[i - 1]) ** 2; if (!s) base = t; if (t > best) { best = t; bs = k; } } return best > base * 1.25 ? bs : 0; };
  const a = fit(gy, h, W / 2), b = fit(gx, W, (h - y0) / 2); if (!a && !b) return 0; const src = px.slice();
  for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) { const X = Math.round(x + b * (y - y0 - (h - y0) / 2)), Y = Math.round(y + a * (x - x0 - W / 2)), o = (y * w + x) * 4; if (X < x0 || X >= x1 || Y < 0 || Y >= h) { px[o + 3] = 0; continue; } const s = (Y * w + X) * 4; px[o] = src[s]; px[o + 1] = src[s + 1]; px[o + 2] = src[s + 2]; px[o + 3] = src[s + 3]; }
  return Math.abs(a) + Math.abs(b);
}

// px : RVBA (alpha 0 = ciel ou hors photo), première ligne = pied du mur. o.seg : limites des prises de vue en mètres. o.fh : hauteur d'étage attendue.
export function measure(px, w, h, ppm, o = {}) {
  const N = w * h, m = v => Math.round(v * ppm), Lm = w / ppm, Hm = h / ppm; let tilt = 0; for (const [a, b] of o.seg || [[0, Lm]]) tilt = Math.max(tilt, level(px, w, h, clamp(m(a), 0, w), clamp(m(b), 0, w), ppm));
  const P = { L: new Float32Array(N), A: new Float32Array(N), B: new Float32Array(N), V: new Uint8Array(N) }; let ok = 0, veg = 0;
  for (let i = 0; i < N; i++) { const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2]; P.L[i] = .3 * r + .59 * g + .11 * b; P.A[i] = r - g; P.B[i] = (r + g) / 2 - b; const gr = g > r + 5 && g > b + 16; if (gr) veg++; if (px[i * 4 + 3] > 127 && !gr) { P.V[i] = 1; ok++; } }
  if (ok < N * .35) return null;
  const yl = Math.min(m(3.9), Math.round(h * .45)), yh = Math.max(yl + 4, h - m(.6)), W0 = mode(P, w, 0, w, yl, yh); if (!W0) return null;
  // plusieurs façades différentes derrière un même mur ?
  const nt = Math.max(1, Math.round(Lm / 2)), T = []; for (let k = 0; k < nt; k++) { const q = mode(P, w, Math.floor(w * k / nt), Math.floor(w * (k + 1) / nt), yl, yh); T.push(q && q.f > .3 ? q.c : null); }
  const D1 = (a, b) => Math.hypot((a[0] - b[0]) * .5, (a[1] - b[1]) * 2, (a[2] - b[2]) * 1.4), cuts = [0]; let ref = T.find(Boolean) || W0.c, cnt = 1;
  for (let k = 1; k < nt; k++) { const a = T[k], b = T[k + 1], x = Lm * k / nt; if (!a) continue; if (b && D1(a, ref) > 24 && D1(b, ref) > 24 && D1(a, b) < 20 && x - cuts[cuts.length - 1] > 3.6 && Lm - x > 3.6) { cuts.push(x); ref = a; cnt = 1; } else if (D1(a, ref) < 24) { cnt++; ref = ref.map((v, i) => v + (a[i] - v) / cnt); } }
  cuts.push(Lm);
  // ce qui n'est pas du mur : écart de couleur + densité de détails
  const G = new Float32Array(N), D = new Float32Array(N), Ex = new Float32Array(N), Ey = new Float32Array(N);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!P.V[i]) continue; Ex[i] = Math.min(1, Math.abs(P.L[i + 1] - P.L[i - 1]) / 60); Ey[i] = Math.min(1, Math.abs(P.L[i + w] - P.L[i - w]) / 60); G[i] = Math.max(Ex[i], Ey[i]); }
  const sG = new Sum(G, w, h), rb = Math.max(1, m(.14)), parts = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const x0 = m(cuts[k]), x1 = Math.min(w, m(cuts[k + 1])), q = mode(P, w, x0, x1, yl, yh) || W0, ds = [], es = []; for (let y = yl; y < yh; y += 3) for (let x = x0; x < x1; x += 3) { const i = y * w + x; if (!P.V[i]) continue; const d = dist([P.L[i], P.A[i], P.B[i]], q.c); if (d < 30) { ds.push(d); es.push(sG.m(x - rb, y - rb, x + rb + 1, y + rb + 1)); } }
    const t0 = clamp(med(ds) * 1.5 + 5, 11, 24), e0 = med(es) * 1.3 + .03; parts.push({ a: cuts[k], b: cuts[k + 1], c: q.c, f: q.f });
    // la lumière varie le long du mur : référence locale par bandes
    const nb = Math.max(1, Math.round((x1 - x0) / m(2.4))), nv = Math.max(1, Math.round((h - yl) / m(3.2))), R = []; for (let j = 0; j < nv; j++) for (let i = 0; i < nb; i++) { const l = mode(P, w, Math.floor(x0 + (x1 - x0) * i / nb), Math.floor(x0 + (x1 - x0) * (i + 1) / nb), Math.floor(yl + (h - yl) * j / nv), Math.floor(yl + (h - yl) * (j + 1) / nv)); R.push(l && l.f > .34 && dist(l.c, q.c) < 34 && l.c[0] > 60 ? l.c : q.c); }
    for (let y = 0; y < h; y++) { const v = clamp((y - yl) / (h - yl) * nv - .5, 0, nv - 1), j = v | 0, fv = v - j, j2 = Math.min(nv - 1, j + 1); for (let x = x0; x < x1; x++) { const i = y * w + x; if (!P.V[i]) { D[i] = 0; continue; } const u = clamp((x - x0) / (x1 - x0) * nb - .5, 0, nb - 1), a = u | 0, fu = u - a, a2 = Math.min(nb - 1, a + 1), mix = c => (R[j * nb + a][c] * (1 - fu) + R[j * nb + a2][c] * fu) * (1 - fv) + (R[j2 * nb + a][c] * (1 - fu) + R[j2 * nb + a2][c] * fu) * fv; D[i] = clamp((Math.hypot((P.L[i] - mix(0)) * .75, (P.A[i] - mix(1)) * 1.7, (P.B[i] - mix(2)) * 1.25) - t0) / 22, 0, 1) * .8 + clamp((sG.m(x - rb, y - rb, x + rb + 1, y + rb + 1) - e0) * 1.5, 0, .45); } }
  }
  const sD = new Sum(D, w, h), sX = new Sum(Ex, w, h), sV = new Sum(P.V, w, h), mg = Math.max(2, m(.26)), st = Math.max(1, Math.round(ppm / 6));
  const score = (x0, y0, x1, y1) => { const i = sD.m(x0, y0, x1, y1); return i < .2 ? i - .25 : i - (sD.m(x0 - mg, y0, x0, y1) + sD.m(x1, y0, x1 + mg, y1)) * .5 - sD.m(x0, y1, x1, y1 + mg) * .22 + Math.min(.25, (sX.m(x0 - 1, y0, x0 + 2, y1) + sX.m(x1 - 2, y0, x1 + 1, y1)) * .3); };
  const out = { L: Lm, H: Hm, tilt, ok: ok / N, veg: veg / N, parts: [] };
  for (const p of parts) out.parts.push(part(p));
  const ww = out.parts.map(p => (p.b - p.a)), sw = ww.reduce((a, b) => a + b, 0); out.q = out.parts.reduce((a, p, i) => a + p.q * ww[i], 0) / sw; return out;

  function part(p) {
    const X0 = m(p.a), X1 = Math.min(w, m(p.b)), HS = [1.1, 1.35, 1.6, 1.9, 2.2, 2.5, 2.9].map(m), r = { a: p.a, b: p.b, wall: toRGB(p.c), f: p.f, floors: [], cols: [], q: 0 }; ground(p, r);
    // étages : meilleure suite de rangées, espacées de 2,5 à 5 m
    const rows = []; for (let y = m(2.6); y < h - m(.9); y += st) for (const b of HS) { if (y + b > h - 1) continue; let best = 0; for (const a of [m(1), m(1.4), m(2)]) { let s = 0, n = 0; for (let x = X0; x + a <= X1; x += st) { const v = score(x, y, x + a, y + b); n++; if (v > .12) s += v; } best = Math.max(best, n ? s / n * (a > m(1.8) ? .85 : 1) : 0); } rows.push({ y0: y, y1: y + b, c: y + b / 2, v: best * Math.pow(b / ppm, .3) }); }
    const seq = (rows, prior) => { const top = Math.max(1e-6, ...rows.map(q => q.v)); let end = null; for (const q of rows) q.g = q.v / top - .3; rows.sort((a, b) => a.c - b.c); for (let i = 0; i < rows.length; i++) { const q = rows[i]; q.t = q.g; q.p = null; for (let j = i - 1; j >= 0; j--) { const e = rows[j], d = (q.c - e.c) / ppm; if (d > 5) break; if (d < 2.45 || q.y0 - e.y1 < m(.35)) continue; const t = e.t + q.g - .12 * Math.abs(d - prior) - .1 * Math.abs((q.y1 - q.y0) - (e.y1 - e.y0)) / ppm; if (t > q.t) { q.t = t; q.p = e; } } if (!end || q.t > end.t) end = q; } const o = []; while (end) { o.unshift(end); end = end.p; } return o; };
    let F = seq(rows, o.fh || 3.3); if (!F.length) return r;
    // colonnes : fenêtres superposées, sans chevauchement
    const pick = (bias) => { const it = []; for (let x = X0; x < X1; x += Math.max(1, st >> 1)) for (let a = m(.7); a <= m(2.5); a += Math.max(1, m(.16))) { if (x + a > X1) break; let s = 0, n = 0; for (const f of F) { const vis = sV.m(x, f.y0, x + a, f.y1); if (vis < .5) continue; s += clamp(score(x, f.y0, x + a, f.y1), -.2, .55); n++; } if (!n) continue; const W = a / ppm; let v = s / n * Math.pow(Math.min(W, 1.6), .5); if (bias) v *= Math.exp(-.5 * (Math.log(W / bias) / .3) ** 2); it.push({ a: x, b: x + a, v: v - .13 }); }
      it.sort((q, e) => q.b - e.b); const best = new Float64Array(X1 + 2).fill(0), from = new Array(X1 + 2).fill(null); let j = 0; for (let x = X0; x <= X1; x++) { if (x > X0) { best[x] = best[x - 1]; from[x] = from[x - 1]; } while (j < it.length && it[j].b <= x) { const q = it[j++], b = q.a - m(.4), t = (b > X0 ? best[b] : 0) + q.v; if (q.v > 0 && t > best[x]) { best[x] = t; from[x] = { q, p: b > X0 ? from[b] : null }; } } } const o = []; let e = from[X1]; while (e) { o.unshift(e.q); e = e.p; } return o; };
    let C = pick(0); if (!C.length) return r; const wm = () => med(C.flatMap(c => Array(1 + Math.round(c.v * 10)).fill((c.b - c.a) / ppm))); C = pick(clamp(wm(), .85, 2)); if (!C.length) return r;
    // étages affinés sur les colonnes trouvées
    const rows2 = []; for (let y = m(2.5); y < h - m(.9); y += Math.max(1, st >> 1)) for (const b of HS) { if (y + b > h) continue; let s = 0, n = 0; for (const c of C) { if (sV.m(c.a, y, c.b, y + b) < .5) continue; s += clamp(score(c.a, y, c.b, y + b), -.2, .55) - sD.m(c.a, y - mg, c.b, y) * .12; n++; } rows2.push({ y0: y, y1: y + b, c: y + b / 2, v: n ? Math.max(0, s / n) * Math.pow(b / ppm, .35) : 0 }); }
    F = seq(rows2, o.fh || 3.3); const C2 = pick(clamp(wm(), .85, 2)); if (C2.length) C = C2; if (!F.length) return r;
    // régularité : largeurs communes, colonnes manquantes derrière un arbre ou un camion
    const W = clamp(wm(), .8, 2.3); let K = C.map(c => ({ c: (c.a + c.b) / 2 / ppm, w: Math.abs((c.b - c.a) / ppm - W) < .35 ? W : (c.b - c.a) / ppm, s: c.v + .13 })); const gaps = K.slice(1).map((k, i) => k.c - K[i].c), g0 = med(gaps); if (K.length > 2) { const add = []; K.slice(1).forEach((k, i) => { const n = Math.round((k.c - K[i].c) / g0); if (n > 1 && n < 5 && Math.abs((k.c - K[i].c) / n - g0) < g0 * .22 && g0 > W + .4) for (let j = 1; j < n; j++) add.push({ c: K[i].c + (k.c - K[i].c) * j / n, w: W, s: 0, x: 1 }); }); for (let x = K[0].c - g0; x - W / 2 > p.a + .35; x -= g0) if (sV.m(m(x - W / 2), yl, m(x + W / 2), yh) < .55) add.push({ c: x, w: W, s: 0, x: 1 }); for (let x = K[K.length - 1].c + g0; x + W / 2 < p.b - .35; x += g0) if (sV.m(m(x - W / 2), yl, m(x + W / 2), yh) < .55) add.push({ c: x, w: W, s: 0, x: 1 }); K = K.concat(add).sort((a, b) => a.c - b.c); }
    const real = K.filter(k => !k.x); let tot = 0, cnt = 0;
    for (const f of F) {
      const q = { y0: f.y0 / ppm, y1: f.y1 / ppm, on: [], sh: 0, arch: 0, rail: 0, bal: 0 }; const S = [], sh = [], rl = [], ar = [], wd = [];
      for (const k of K) { const a = m(k.c - k.w / 2), b = m(k.c + k.w / 2), s = score(a, f.y0, b, f.y1); q.on.push(k.x || s > .06 || sD.m(a, f.y0, b, f.y1) > .3 ? 1 : 0); if (k.x) continue; S.push(clamp(s, 0, .5)); tot += clamp(s, 0, .5); cnt++;
        const z = m(.5), L0 = mode(P, w, clamp(a - z, 0, w), clamp(a - 1, 0, w), f.y0 + m(.3), f.y1 - 1), R0 = mode(P, w, clamp(b + 1, 0, w), clamp(b + z, 0, w), f.y0 + m(.3), f.y1 - 1); if (L0 && R0 && L0.f > .4 && R0.f > .4 && dist(L0.c, R0.c) < 26 && dist(L0.c, p.c) > 24 && dist(R0.c, p.c) > 24) sh.push(L0.c.map((v, i) => (v + R0.c[i]) / 2));
        const lo = sX.m(a, f.y0 - m(.15), b, f.y0 + m(.75)), hi = sX.m(a, f.y0 + m(1), b, f.y1); rl.push(lo > .2 && lo > hi * 1.12 ? 1 : 0); wd.push((sX.m(a - m(.6), f.y0 - m(.1), a - m(.12), f.y0 + m(.7)) + sX.m(b + m(.12), f.y0 - m(.1), b + m(.6), f.y0 + m(.7))) / 2 > lo * .7 ? 1 : 0);
        const e = m(.24), cw = b - a, cr = (sD.m(a, f.y1 - e, a + m(.18), f.y1) + sD.m(b - m(.18), f.y1 - e, b, f.y1)) / 2, md = sD.m(a + (cw * .35 | 0), f.y1 - e, b - (cw * .35 | 0), f.y1); ar.push(md - cr > .32 ? 1 : 0); }
      const n = Math.max(1, S.length), rate = l => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length); q.s = rate(S); q.sh = sh.length / n; q.shc = sh.length ? toRGB([0, 1, 2].map(i => med(sh.map(c => c[i])))) : null; q.rail = rate(rl); q.bal = rate(wd); q.arch = rate(ar); r.floors.push(q);
    }
    r.cols = K; const reg = gaps.length > 1 ? 1 - Math.min(1, med(gaps.map(g => Math.abs(g - g0))) / g0 * 2) : .5; r.q = cnt ? clamp(tot / cnt * 2.6, 0, 1) * (.6 + .4 * reg) * (real.length > 1 ? 1 : .8) : 0; return r;
  }

  // rez-de-chaussée : suite de devantures, couleur du bandeau et part de vitrage
  function ground(p, r) {
    const gy = Math.min(Hm, 4.1), n = Math.max(1, Math.round((p.b - p.a) / .8)), B = []; for (let i = 0; i < n; i++) { const x0 = m(p.a + (p.b - p.a) * i / n), x1 = Math.min(w, m(p.a + (p.b - p.a) * (i + 1) / n)), t = mode(P, w, x0, x1, m(2.35), m(Math.min(gy, 3.5))), l = mode(P, w, x0, x1, m(.9), m(2.3)); B.push({ t: t?.c, tf: t?.f || 0, l: l?.c, lf: l?.f || 0 }); }
    const S = []; let c = null; for (let i = 0; i < n; i++) { const q = B[i].t; if (!q) { if (c) c.i1 = i + 1; continue; } if (!c || dist(q, c.c) > 34 && !(B[i + 1]?.t && dist(B[i + 1].t, c.c) < 26)) S.push(c = { i0: i, i1: i + 1, c: q, k: 1 }); else { c.i1 = i + 1; c.k++; c.c = c.c.map((v, j) => v + (q[j] - v) / c.k); } }
    // les morceaux trop courts rejoignent le voisin le plus proche en couleur
    for (let i = 0; S.length > 1 && i < S.length;) { if ((S[i].i1 - S[i].i0) * (p.b - p.a) / n >= 2.3) { i++; continue; } const a = S[i - 1], b = S[i + 1], t = !b || a && dist(a.c, S[i].c) < dist(b.c, S[i].c) ? a : b; t.i0 = Math.min(t.i0, S[i].i0); t.i1 = Math.max(t.i1, S[i].i1); S.splice(i, 1); }
    if (S.length) { S[0].i0 = 0; S[S.length - 1].i1 = n; } for (let i = 1; i < S.length; i++) S[i].i0 = S[i - 1].i1;
    r.ground = S.map(s => { const a = p.a + (p.b - p.a) * s.i0 / n, b = p.a + (p.b - p.a) * s.i1 / n; let dk = 0, k = 0; for (let i = s.i0; i < s.i1; i++) if (B[i].l) { k++; if (dist(B[i].l, p.c) > 30) dk++; } return { a, b, c: toRGB(s.c), dw: dist(s.c, p.c), open: k ? dk / k : 0 }; });
  }
}

// Colonnade (théâtre, temple, bourse…) : fûts clairs et continus, régulièrement espacés, devant un fond sombre
export function columns(px, w, h, ppm) {
  if (w / ppm < 8 || h / ppm < 7) return null; const m = v => Math.round(v * ppm), y0 = m(3), y1 = Math.min(h - m(1), m(11)), ny = y1 - y0, L = new Float32Array(w * h).fill(-1); if (ny < m(3)) return null;
  for (let i = 0; i < w * h; i++) if (px[i * 4 + 3] > 127) L[i] = px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11;
  const S = []; for (let i = 0; i < w * h; i += 7) if (L[i] >= 0) S.push(L[i]); S.sort((a, b) => a - b); const gn = clamp(205 / Math.max(1, S[S.length * .92 | 0] || 1), .9, 2.4); for (let i = 0; i < w * h; i++) if (L[i] >= 0) L[i] *= gn; // photo sombre ou claire : même échelle
  const up = new Float32Array(w), dn = new Float32Array(w); for (let x = 2; x < w - 2; x++) { let a = 0, b = 0; for (let y = y0; y < y1; y++) { let e = 0, f = 0; for (let k = -1; k <= 1; k++) { const p = L[y * w + Math.min(w - 1, x + k + 1)], q = L[y * w + Math.max(0, x + k - 1)]; if (p < 0 || q < 0) continue; e = Math.max(e, p - q); f = Math.max(f, q - p); } if (e > 15) a++; if (f > 15) b++; } up[x] = a / ny; dn[x] = b / ny; }
  const pk = s => { const o = []; for (let x = 2; x < w - 2; x++) if (s[x] > .5 && s[x] >= s[x - 1] && s[x] > s[x + 1]) o.push(x); return o; }, U = pk(up), V = pk(dn), mean = (a, b, y) => { let s = 0, n = 0; for (let x = Math.max(0, a); x < Math.min(w, b); x++) { const v = L[y * w + x]; if (v >= 0) { s += v; n++; } } return n ? s / n : -1; }, C = [];
  for (const a of U) for (const b of V) { const l = (b - a) / ppm; if (l < .55 || l > 2) continue; let c = 0, d = 0, n = 0; for (let y = y0; y < y1; y += 2) { const i = mean(a + 1, b, y), p = mean(a - m(.7), a - 1, y), q = mean(b + 2, b + m(.7), y); if (i < 0 || p < 0 || q < 0) continue; c += i; d += (p + q) / 2; n++; } if (n < ny * .3) continue; c /= n; d /= n; if (c > 95 && d < c * .74) C.push({ a, b, c: (a + b) / 2, l, v: up[a] + dn[b] + 1 - d / c }); }
  C.sort((a, b) => b.v - a.v); const K = []; for (const c of C) if (!K.some(k => Math.abs(k.c - c.c) < m(1.5))) K.push(c); K.sort((a, b) => a.c - b.c); if (K.length < 4) return null;
  // pas à peu près régulier (les fûts sont en avant du mur : leur écart apparent change d'une photo à l'autre)
  const gaps = K.slice(1).map((k, i) => k.c - K[i].c), g = med(gaps), wd = med(K.map(k => k.l)); let run = [K[0]], best = run; for (let i = 1; i < K.length; i++) { const q = (K[i].c - run[run.length - 1].c) / g; if (q > .6 && q < 2.3 && K[i].l < wd * 1.9 && K[i].l > wd * .5) run.push(K[i]); else run = [K[i]]; if (run.length > best.length) best = run; }
  if (best.length < 4 || g < m(1.6) || g > m(6) || best[best.length - 1].c - best[0].c < w * .35) return null;
  let lo = 0, hi = 0, s = -1, bl = 0; for (let y = 0; y <= h; y++) { let n = 0; if (y < h) for (const k of best) { const i = mean(k.a + 1, k.b, y); if (i > 0 && mean(k.a - m(.6), k.a - 1, y) < i * .85 && mean(k.b + 2, k.b + m(.6), y) < i * .85) n++; } if (n > best.length * .45) { if (s < 0) s = y; bl = 0; } else if (s >= 0 && (++bl > m(.5) || y === h)) { if (y - bl - s > hi - lo) { lo = s; hi = y - bl; } s = -1; bl = 0; } } if (hi - lo < m(4)) return null;
  // entre deux fûts, le fond reste sombre sur toute la hauteur (sinon ce sont des trumeaux entre des fenêtres)
  let dk = 0, tt = 0; for (let i = 1; i < best.length; i++) { if (best[i].c - best[i - 1].c > g * 1.5) continue; for (let y = lo; y < hi; y += 2) { const l = (mean(best[i - 1].a + 1, best[i - 1].b, y) + mean(best[i].a + 1, best[i].b, y)) / 2, q = mean(best[i - 1].b + 2, best[i].a - 1, y); if (l < 0 || q < 0) continue; tt++; if (q < l * .72) dk++; } } const big = hi - lo > m(7) && best.length > 4; if (dk < tt * (big ? .8 : .95) || hi - lo < h * .42) return null;
  const c = [0, 0, 0]; let n = 0; for (const k of best) for (let y = lo; y < hi; y += 2) for (let x = k.a + 2; x < k.b - 1; x += 2) { const i = (y * w + x) * 4; if (px[i + 3] < 128) continue; c[0] += px[i]; c[1] += px[i + 1]; c[2] += px[i + 2]; n++; }
  // la colonnade occupe tout le mur, à pas égal
  const Lm = w / ppm, N = Math.max(4, Math.round((Lm - wd * 2) / (g / ppm)) + 1), xs = Array.from({ length: N }, (_, i) => wd + (Lm - wd * 2) * i / (N - 1));
  return { xs, w: K.map(k => k.l).sort((a, b) => a - b)[K.length * .75 | 0], y0: lo / ppm, y1: hi / ppm, col: c.map(v => v / Math.max(1, n)) };
}
