// Monuments dont la carte ne donne qu'un volume plein (treillis, câbles, statues, verre) : on les sculpte nous-mêmes.
// az : direction (degrés, 0 = nord) vers laquelle regarde le monument ; R : rayon où les volumes de la carte sont retirés.
export const LIEUX = [
  { id: 'eiffel', lat: 48.85826, lon: 2.2945, az: 44, R: 78, seul: 1 },
  { id: 'tokyo', lat: 35.65859, lon: 139.74545, az: 34, R: 50, seul: 1 },
  { id: 'liberte', lat: 40.68925, lon: -74.04453, az: 147, R: 30, Amax: 1500 },
  { id: 'christ', lat: -22.95195, lon: -43.21049, az: 88, R: 9, cime: 60 },
  { id: 'pyramide', lat: 48.86101, lon: 2.33585, az: 21, R: 16, Amax: 3000, vide: 32 },
  { id: 'roue', lat: 51.50331, lon: -0.11962, az: 96, R: 72, seul: 1 },
  { id: 'atomium', lat: 50.89494, lon: 4.34152, az: 0, R: 58, seul: 1 },
  { id: 'pise', lat: 43.72301, lon: 10.39663, az: 180, R: 13 },
  { id: 'goldengate', lat: 37.81401, lon: -122.47789, lat2: 37.8255, lon2: -122.47923, R: 45, seul: 1, pont: /golden gate bridge/i, tab: 62, flanc: 343 },
  { id: 'brooklyn', lat: 40.70727, lon: -73.99834, lat2: 40.7041, lon2: -73.99435, R: 28, pont: /brooklyn bridge/i, tab: 36, flanc: 284 },
  { id: 'flaubert', lat: 49.44416, lon: 1.063885, lat2: 49.4432, lon2: 1.06439, R: 44, seul: 1, pont: /pont (gustave.)?flaubert/i },
  { id: 'groshorloge', lat: 49.441526, lon: 1.091259, az: 119.4, R: 16, nom: /gros.horloge|tour du beffroi/i },
];
// Volumes justes sur la carte, mais dont la couleur ou la hauteur manque : flèche de fonte de la cathédrale de Rouen, 151 m
const RETOUCHES = [{ lat: 49.4402, lon: 1.0951, R: 14, mur: 60, f: b => { b.roofCol = b.height > 120 ? '#4f5b59' : '#7f9c92'; if (b.height > 120) { b.roofH += 151 - b.height; b.height = 151; } } }];
// ceux qui sont autour d'un point du monde, en mètres locaux
export const proches = (F, d = 9000) => LIEUX.map(m => { const [x, z] = F.toLocal(m.lon, m.lat), b = m.lat2 ? F.toLocal(m.lon2, m.lat2) : null; return { ...m, x, z, b }; }).filter(m => Math.hypot(m.x, m.z) < d);
// hauteur imposée au tablier d'un pont sculpté (sinon -1e9)
export function tablier(F) {
  const B = proches(F, 16000).filter(m => m.b && m.tab).map(m => { const dx = m.b[0] - m.x, dz = m.b[1] - m.z, L = Math.hypot(dx, dz); return { m, L, ux: dx / L, uz: dz / L }; });
  return !B.length ? null : (x, z) => { let h = -1e9; for (const { m, L, ux, uz } of B) { const X = x - m.x, Z = z - m.z, t = X * ux + Z * uz, o = Math.abs(X * uz - Z * ux), d = Math.max(0, -t, t - L); if (o < 42 && d < m.flanc) h = Math.max(h, m.tab - d * .03); } return h; };
}
// retire de la carte les volumes remplacés
export function place(F, list) {
  for (const r of RETOUCHES) { const [x, z] = F.toLocal(r.lon, r.lat); if (Math.hypot(x, z) < 16000) for (const b of list) if (b.part && b.minH > r.mur && Math.hypot(b.cx - x, b.cz - z) < r.R) r.f(b); }
  const P = proches(F, 16000); if (!P.length) return list; const C = P.flatMap(m => m.b ? [[m.x, m.z, m], [m.b[0], m.b[1], m]] : [[m.x, m.z, m]]);
  const garde = b => !C.some(([x, z, m]) => { const cx = (b.bb[0] + b.bb[2]) / 2, cz = (b.bb[1] + b.bb[3]) / 2; return Math.hypot(cx - x, cz - z) < m.R && b.A < (m.Amax || 1e9) && (!m.nom || m.nom.test(b.name || b.par?.name || '')) && (!m.seul || b.part || b.par || b.A > 250 || b.height > 60); });
  for (let i = list.length - 1; i >= 0; i--) if (!garde(list[i])) list.splice(i, 1); if (list.env) for (let i = list.env.length - 1; i >= 0; i--) if (!garde(list.env[i])) list.env.splice(i, 1); return list;
}
