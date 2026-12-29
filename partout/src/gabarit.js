// Gabarit des voies : rien n'est posé sur une chaussée, une voie de tram ou un pont, dans aucune ville. Ce qui gêne est décalé sur le côté, rétréci, ou retiré.
import { EdgeGrid, segDist } from './buildings.js';

// place prise au sol par chaque objet, en mètres
const PLACE = { lamp: .3, signal: .5, stop: .55, yield: .55, busstop: .45, shelter: 1.9, bench: .9, bin: .4, bollard: .25, hydrant: .3, mast: .25, recycling: 1.5, postbox: .45, pole: .3, pylon: 2.2, bikes: 1.3, cabinet: .7, bac: .7 }, HAUT = { lamp: 7.6, mast: 7, pole: 8, pylon: 30, shelter: 2.8 };
const LIBRE = 4; // hauteur libre sous un feuillage au-dessus d'une voie

export class Gabarit {
  constructor(net, flanc) {
    const G = this.g = new EdgeGrid(16), D = this.d = new EdgeGrid(16);
    for (const q of net.surf) { const r = q.r; if (!r.drive && !r.rail) continue; const o = { q, r, hw: r.rail ? 1.55 : q.w / 2, prive: r.sub === 'driveway' || r.sub === 'parking_aisle' }; for (let i = 1; i < q.pts.length; i++) G.add(q.pts[i - 1][0], q.pts[i - 1][1], q.pts[i][0], q.pts[i][1], o); }
    for (const b of net.bridges) for (let i = 1; i < b.prof.length; i++) { const p = b.prof[i - 1], q = b.prof[i]; D.add(p[0], p[1], q[0], q[1], { hw: flanc(b), y0: p[2], y1: q[2] }); }
  }
  // place libre autour d'un point : distance au bord de la voie la plus proche (négative : dessus), et direction pour s'en éloigner
  voie(x, z, R = 8, sauf, prive = true) { let b = null, m = R; this.g.near(x, z, R + 11, e => { const o = e[4]; if (o.q === sauf || !prive && o.prive) return; const [d, t] = segDist(x, z, e[0], e[1], e[2], e[3]), c = d - o.hw; if (c >= m) return; m = c; const px = x - e[0] - (e[2] - e[0]) * t, pz = z - e[1] - (e[3] - e[1]) * t, l = Math.hypot(px, pz); b = l > .05 ? [px / l, pz / l] : [(e[1] - e[3]) / (Math.hypot(e[2] - e[0], e[3] - e[1]) || 1), (e[2] - e[0]) / (Math.hypot(e[2] - e[0], e[3] - e[1]) || 1)]; }); return [m, b]; }
  // même mesure pour les tabliers que l'objet, haut de H, toucherait
  pont(x, z, y, H, R = 8) { let m = R, h = 0; this.d.near(x, z, R + 11, e => { const o = e[4], [d, t] = segDist(x, z, e[0], e[1], e[2], e[3]), c = d - o.hw, v = o.y0 + (o.y1 - o.y0) * t; if (c < m && y + H > v - 1.4) { m = c; h = v; } }); return [m, h]; }
  // cherche la place la plus proche où un objet de rayon r ne gêne plus ; null s'il faut y renoncer
  range(x, z, r, max, libre, prive = true) { const x0 = x, z0 = z; for (let k = 0; k < 5; k++) { const [c, n] = this.voie(x, z, r + .5, null, prive); if (c >= r) return Math.hypot(x - x0, z - z0) <= max && (!k || libre(x, z)) ? [x, z] : null; x += n[0] * (r - c + .03); z += n[1] * (r - c + .03); } return null; }
  objet(k, x, z, y, libre) { const r = PLACE[k] ?? (/^table/.test(k) ? .95 : /^parasol/.test(k) ? 1.55 : .5), p = this.range(x, z, r, r < 1 ? 2.5 : 1.2, libre); if (!p || this.pont(p[0], p[1], y, HAUT[k] || 3)[0] < r) return null; return p; }

  // trees : [x, y, z, hauteur, forme, hasard, largeur] ; forme 0 feuillu, 1 sapin, 2 palmier, 3 buisson
  arbres(T, sol, libre) {
    const o = [], serre = new Set(), cle = (x, z) => Math.round(x / 2.4) * 1048576 + Math.round(z / 2.4); for (let i = 0; i < T.length; i += 7) { const p = this.voie(T[i], T[i + 2], .6); if (p[0] >= .55) serre.add(cle(T[i], T[i + 2])); }
    for (let i = 0; i < T.length; i += 7) {
      let [x, y, z, h, k, sd, w] = T.slice(i, i + 7); if (k === 3) { h = Math.min(h, 1.9); w = Math.min(w, h * 1.15, 1.7); }
      const p = this.range(x, z, k === 3 ? .75 : .55, 6, libre); if (!p) continue; if (p[0] !== x || p[1] !== z) { const c = cle(p[0], p[1]); if (serre.has(c)) continue; serre.add(c); x = p[0]; z = p[1]; y = sol(x, z) - .05; }
      const large = k === 0 ? 3.4 : k === 1 ? 2.75 : 1.05, c = Math.min(this.voie(x, z, 9, null, false)[0], 9);
      if (k !== 2 && c < large * w) { // le feuillage déborde sur la voie : assez haut, il passe au-dessus ; sinon on le rétrécit
        if (k === 1 && h > .8) { k = 0; h = Math.max(h, 1.05); w = Math.min(w, h); }
        if (k === 0 && h >= .85) { h = Math.max(h, LIBRE / 3.15); w = Math.min(w, h * 1.15); } else { w = Math.min(w, (c + .15) / large); if (w < .4) continue; h = Math.min(h, w * 2.4); }
      }
      const H = [8.9, 8.6, 8, 1.4][k] * h, L = [3.4, 2.75, 2.6, 1.05][k], [d, v] = this.pont(x, z, y, H); if (d < .5) continue; if (d < L * w) { if (y + (k === 0 ? 3.1 : k === 2 ? 6 : 0) * h < v + LIBRE) { w = Math.min(w, (d - .1) / L); if (w < .4) continue; } }
      o.push(x, y, z, h, k, sd, w);
    }
    return o;
  }
}
