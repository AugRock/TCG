// Relief : tuiles « terrarium » publiques d'AWS, lissées par une B-spline cubique
// (surface sans cassure, indispensable pour rouler dessus).
const URL_T = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';

let ctx2d = null;
async function decode(blob) {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  if (!ctx2d) {
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
    ctx2d = cv.getContext('2d', { willReadFrequently: true });
  }
  ctx2d.drawImage(bmp, 0, 0);
  const d = ctx2d.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
  for (let i = 0, j = 0; i < 65536; i++, j += 4) h[i] = Math.max(d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768, -7);
  return h;
}

const FR = [[41.3, 51.1, -5.2, 9.6], [14.3, 18.2, -61.9, -60.8], [-21.5, -20.8, 55.1, 55.9]];
export const demZoom = f => FR.some(b => f.lat > b[0] && f.lat < b[1] && f.lon > b[2] && f.lon < b[3]) ? 14 : 13;
export class Dem {
  constructor(frame, zoom = 13, max = 72) { this.max = max; // tuiles gardées : les plus anciennes sont oubliées en route
    this.f = frame; this.z = zoom; this.n = 2 ** zoom;
    this.tiles = new Map(); this.pending = new Map();
    this.lastK = -1; this.last = null;
    this.ox = frame.u0 * this.n * 256 - 0.5; this.oy = frame.v0 * this.n * 256 - 0.5;
    this.sc = this.n * 256 / frame.s;           // pixels par mètre
    // Hors d'Europe et des États-Unis la source est le radar SRTM, qui voit les toits : on retire ces bosses en ville.
    const { lat, lon } = frame, box = (a, b, c, d) => lat > a && lat < b && lon > c && lon < d; this.soft = zoom >= 12 && !box(35.5, 72, -25, 45) && !box(24, 50, -125, -66) && !box(50, 72, -170, -52);
    // niveau de la mer, sauf là où des terres habitées sont plus basses (Pays-Bas, Caspienne, mer Morte, vallées salées)
    this.mer = box(51.2, 53.7, 3.2, 7.4) || box(36, 48.5, 46, 55) || box(29.5, 33.3, 35, 36) || box(32.4, 37, -117.4, -115) || box(42, 43.5, 87.5, 91) ? -1e9 : 0;
    this.fr = zoom === 14; this.mn = new Map(); this.ck = new Map();
  }
  key(tx, ty) { return tx * 4194304 + ty; }
  // France : terrain nu de l'IGN (sans les bâtiments), au mètre près ; complété par la source mondiale aux frontières
  async ign(tx, ty) {
    const R = 20037508.342789244, s = 2 * R / this.n, x0 = -R + tx * s, y1 = R - ty * s;
    try {
      const r = await fetch(`https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLES=&FORMAT=image/x-bil;bits=32&CRS=EPSG:3857&BBOX=${x0},${y1 - s},${x0 + s},${y1}&WIDTH=256&HEIGHT=256`); if (!r.ok) return null; const b = await r.arrayBuffer(); if (b.byteLength !== 262144) return null;
      const h = new Float32Array(b); let bad = 0; for (let i = 0; i < 65536; i++) if (!(h[i] > -60 && h[i] < 4900)) { h[i] = NaN; bad++; } if (bad > 60000) return null;
      if (bad) { const p = await (await fetch(`${URL_T}/${this.z - 1}/${tx >> 1}/${ty >> 1}.png`)).blob().then(decode), qx = (tx & 1) * 128, qy = (ty & 1) * 128; for (let i = 0; i < 65536; i++) if (h[i] !== h[i]) h[i] = p[(qy + (i >> 9)) * 256 + qx + ((i & 255) >> 1)]; }
      return h;
    } catch { return null; }
  }
  load(tx, ty) {
    tx = ((tx % this.n) + this.n) % this.n;
    if (ty < 0 || ty >= this.n) return Promise.resolve();
    const k = this.key(tx, ty);
    if (this.tiles.has(k)) { const h = this.tiles.get(k); this.tiles.delete(k); this.tiles.set(k, h); return Promise.resolve(); }
    if (!this.pending.has(k)) this.pending.set(k, (async () => {
      let h = this.fr ? await this.ign(tx, ty) : null;
      for (let i = 0; i < 3 && !h; i++) {
        try { const r = await fetch(`${URL_T}/${this.z}/${tx}/${ty}.png`); if (!r.ok) break; h = await decode(await r.blob()); }
        catch { await new Promise(r => setTimeout(r, 400 * (i + 1))); }
      }
      this.tiles.set(k, h || new Float32Array(65536)); this.lastK = -1; if (this.tiles.size > this.max) this.tiles.delete(this.tiles.keys().next().value);
      this.pending.delete(k);
    })());
    return this.pending.get(k);
  }
  ensure(x0, z0, x1, z1) {
    const m = this.soft ? 12 : 4, a = Math.floor((x0 * this.sc + this.ox - m) / 256), b = Math.floor((x1 * this.sc + this.ox + m) / 256);
    const c = Math.floor((z0 * this.sc + this.oy - m) / 256), d = Math.floor((z1 * this.sc + this.oy + m) / 256), p = [];
    for (let x = a; x <= b; x++) for (let y = c; y <= d; y++) p.push(this.load(x, y));
    return Promise.all(p);
  }
  has(ix, iy) { return this.tiles.has(this.key(ix >> 8, iy >> 8)); }
  low(ix, iy) { // [minimum, amplitude] sur 5 × 5 points
    const k = ix * 4194304 + iy; let v = this.mn.get(k); if (v) return v; let a = 1e9, b = -1e9, full = true;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { if (!this.has(ix + i, iy + j)) { full = false; continue; } const h = this.src(ix + i, iy + j); if (h < a) a = h; if (h > b) b = h; }
    v = [a > 1e8 ? 0 : a, b - a]; if (full) { if (this.mn.size > 90000) this.mn.clear(); this.mn.set(k, v); } return v;
  }
  raw(ix, iy) {
    if (!this.soft) return this.src(ix, iy);
    const k = ix * 4194304 + iy; let v = this.ck.get(k); if (v !== undefined) return v; let s = 0, w = 0, r = 0, full = true;
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const g = Math.exp(-(i * i + j * j) / 5), [m, d] = this.low(ix + i, iy + j); s += m * g; r += d * g; w += g; if (!this.has(ix + i + 2 * Math.sign(i), iy + j + 2 * Math.sign(j))) full = false; }
    const t = Math.min(1, Math.max(0, (r / w - 16) / 24)); v = (s / w) * (1 - t) + this.src(ix, iy) * t; if (full) { if (this.ck.size > 160000) this.ck.clear(); this.ck.set(k, v); } return v;
  }
  src(ix, iy) {
    const tx = ix >> 8, ty = iy >> 8, k = this.key(tx, ty);
    if (k !== this.lastK) { this.lastK = k; this.last = this.tiles.get(k) || null; }
    return this.last ? this.last[((iy & 255) << 8) | (ix & 255)] : 0;
  }
  h(x, z) {
    const px = x * this.sc + this.ox, py = z * this.sc + this.oy, ix = Math.floor(px), iy = Math.floor(py), t = px - ix, s = py - iy;
    const t2 = t * t, t3 = t2 * t, s2 = s * s, s3 = s2 * s;
    const a0 = (1 - 3 * t + 3 * t2 - t3) / 6, a1 = (4 - 6 * t2 + 3 * t3) / 6, a2 = (1 + 3 * t + 3 * t2 - 3 * t3) / 6, a3 = t3 / 6;
    const b = [(1 - 3 * s + 3 * s2 - s3) / 6, (4 - 6 * s2 + 3 * s3) / 6, (1 + 3 * s + 3 * s2 - 3 * s3) / 6, s3 / 6];
    let r = 0;
    for (let j = 0; j < 4; j++) {
      const y = iy - 1 + j;
      r += b[j] * (a0 * this.raw(ix - 1, y) + a1 * this.raw(ix, y) + a2 * this.raw(ix + 1, y) + a3 * this.raw(ix + 2, y));
    }
    return r;
  }
  // Niveau de l'eau : minimum local du relief (le lit de la rivière), lissé.
  water(x, z) {
    const px = x * this.sc + this.ox, py = z * this.sc + this.oy;
    const S = 6, gx = Math.floor(px / S), gy = Math.floor(py / S), t = px / S - gx, s = py / S - gy;
    const m = (i, j) => {
      const k = i * 1048576 + j; this.wc ??= new Map();
      let v = this.wc.get(k);
      if (v === undefined) {
        v = 1e9;
        for (let a = -6; a <= 6; a += 1) for (let c = -6; c <= 6; c += 1) v = Math.min(v, this.raw(i * S + a, j * S + c));
        v = Math.max(v, this.mer); if (this.wc.size > 60000) this.wc.clear(); this.wc.set(k, v); // la mer est à zéro, pas à la profondeur du fond
      }
      return v;
    };
    return (m(gx, gy) * (1 - t) + m(gx + 1, gy) * t) * (1 - s) + (m(gx, gy + 1) * (1 - t) + m(gx + 1, gy + 1) * t) * s;
  }
  normal(x, z, e = 6) {
    const dx = (this.h(x + e, z) - this.h(x - e, z)) / (2 * e), dz = (this.h(x, z + e) - this.h(x, z - e)) / (2 * e);
    const l = 1 / Math.hypot(dx, 1, dz);
    return [-dx * l, l, -dz * l];
  }
}
