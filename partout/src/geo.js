// Projection : Web Mercator remis à l'échelle au point de départ, en mètres.
// x = est, z = sud, y = altitude. L'origine est le point de départ du joueur.
export const WORLD = 2 * Math.PI * 6378137;
const D = Math.PI / 180;

export function lonLatToUnit(lon, lat) {
  return [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * D)) / Math.PI) / 2];
}

export class Frame {
  constructor(lat, lon) {
    this.lat = lat; this.lon = lon;
    [this.u0, this.v0] = lonLatToUnit(lon, lat);
    this.s = WORLD * Math.cos(lat * D);
  }
  toLocal(lon, lat) {
    const [u, v] = lonLatToUnit(lon, lat);
    return [(u - this.u0) * this.s, (v - this.v0) * this.s];
  }
  toLonLat(x, z) {
    const u = x / this.s + this.u0, v = z / this.s + this.v0;
    return [u * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) / D];
  }
  tileSize(z) { return this.s / 2 ** z; }
  tileOrigin(z, tx, ty) { const n = 2 ** z; return [(tx / n - this.u0) * this.s, (ty / n - this.v0) * this.s]; }
  tileAt(z, x, zz) { const n = 2 ** z; return [(x / this.s + this.u0) * n, (zz / this.s + this.v0) * n]; }
}

// Bruit déterministe : le même lieu donne toujours le même décor.
export function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// Une fois partis dans la carte graphique, un maillage ou une image n'ont plus besoin de leur copie en mémoire : on la rend tout de suite
const rien = () => { };
export const livre = a => { a.onUploadCallback = function () { this.array = new this.array.constructor(0); this.onUploadCallback = rien; }; };
export const rend = t => { t.onUpdate = () => { const i = t.image; t.onUpdate = null; i?.close?.(); if (i?.getContext) i.width = i.height = 0; t.source.data = null; }; return t; };
