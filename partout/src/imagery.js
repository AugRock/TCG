// Photos aériennes publiques et sans clé : le vrai sol du lieu quand un organisme national le publie.
// [nom, crédit, zones (lon0,lat0,lon1,lat1), zoom max, URL]
export const PROVIDERS = [
  { id: 'ign', name: 'IGN BD ORTHO', country: ['FR', 'GP', 'MQ', 'RE', 'GF', 'YT'], max: 19, box: [[-5.3, 41.2, 9.7, 51.2], [-62, 14, -60.7, 18.2], [55, -21.5, 56, -20.7]], url: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}` },
  { id: 'swisstopo', name: 'swisstopo SWISSIMAGE', country: ['CH', 'LI'], max: 19, box: [[5.9, 45.8, 10.6, 47.9]], url: (z, x, y) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${z}/${x}/${y}.jpeg` },
  { id: 'pdok', name: 'PDOK Luchtfoto', country: ['NL'], max: 19, box: [[3.3, 50.7, 7.3, 53.6]], url: (z, x, y) => `https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/${z}/${x}/${y}.jpeg` },
  { id: 'pnoa', name: 'PNOA © IGN España', country: ['ES'], max: 19, box: [[-9.5, 35.9, 4.4, 43.9], [-18.3, 27.5, -13.3, 29.5]], url: (z, x, y) => `https://www.ign.es/wmts/pnoa-ma?layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix=${z}&TileCol=${x}&TileRow=${y}` },
  { id: 'basemapat', name: 'basemap.at', country: ['AT'], max: 19, box: [[9.4, 46.3, 17.2, 49.1]], url: (z, x, y) => `https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/${z}/${y}/${x}.jpeg` },
  { id: 'gsi', name: 'GSI Japon', country: ['JP'], max: 18, box: [[122.8, 24, 146, 45.6]], url: (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg` },
  { id: 'usgs', name: 'USGS The National Map', country: ['US'], max: 16, box: [[-125, 24.4, -66.9, 49.4], [-160.3, 18.9, -154.7, 22.3]], url: (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}` },
];
const inBox = (p, lon, lat) => p.box.some(b => lon > b[0] && lat > b[1] && lon < b[2] && lat < b[3]);
export const providersAt = (lat, lon) => PROVIDERS.filter(p => inBox(p, lon, lat));

export class Imagery {
  constructor(on = true) { this.on = on; this.bad = new Map(); }
  // Dessine la photo aérienne d'une tuile de terrain. Renvoie false si rien n'est disponible.
  async draw(ctx, F, z, x, y, res, ox, oz, s) {
    if (!this.on) return false; const [lon, lat] = F.toLonLat(ox + s / 2, oz + s / 2);
    for (const p of providersAt(lat, lon)) {
      if ((this.bad.get(p.id) || 0) > 3) continue;
      const dz = Math.min(Math.round(Math.log2(res / 256)), p.max - z); if (dz < 0) continue; const n = 2 ** dz, c = s / n;
      const got = await Promise.all(Array.from({ length: n * n }, async (_, i) => {
        try { const r = await fetch(p.url(z + dz, x * n + i % n, y * n + (i / n | 0)), { signal: AbortSignal.timeout(6000) }); if (!r.ok) return null; return await createImageBitmap(await r.blob()); } catch { return null; }
      }));
      const ok = got.filter(Boolean).length; if (ok < n * n * .7) { this.bad.set(p.id, (this.bad.get(p.id) || 0) + 1); continue; }
      this.bad.set(p.id, 0); got.forEach((b, i) => { if (b) ctx.drawImage(b, ox + (i % n) * c, oz + (i / n | 0) * c, c + s / res * .5, c + s / res * .5); }); return true;
    }
    return false;
  }
}
