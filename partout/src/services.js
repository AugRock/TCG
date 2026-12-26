// Services publics sans clé : recherche d'adresse, météo du moment, photo réelle de l'endroit.
const get = async (u, ms = 7000) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(u, { signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); } };

// « 47.21, -1.55 » ou lien Google Maps collé tel quel
export function parseCoords(s) { let m = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || s.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/); return m && Math.abs(m[1]) <= 85 && Math.abs(m[2]) <= 180 ? { lat: +m[1], lon: +m[2] } : null; }
// Secours pour la France (Géoplateforme de l'IGN) quand Photon ne répond pas
const IGN = 'https://data.geopf.fr/geocodage';
async function searchFR(q) { const j = await get(`${IGN}/search?q=${encodeURIComponent(q)}&limit=6`); return j.features.filter(f => f.properties.score > .45).map(f => { const p = f.properties; return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], name: p.name, sub: [p.city !== p.name ? p.city : p.postcode, 'France'].filter(Boolean).join(', '), city: p.city || p.name, cc: 'FR' }; }); }
async function reverseFR(lat, lon) { const p = (await get(`${IGN}/reverse?lon=${lon.toFixed(5)}&lat=${lat.toFixed(5)}&limit=1`)).features[0]?.properties; if (!p) throw new Error('hors de France'); return { city: p.city || '', country: 'France', cc: 'FR' }; }
export async function search(q, near) { try { return await searchAll(q, near); } catch (e) { const r = await searchFR(q); if (!r.length) throw e; return r; } }
async function searchAll(q, near) {
  const c = parseCoords(q); if (c) return [{ ...c, name: `${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}`, sub: 'Coordonnées' }];
  const j = await get(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lang=fr&limit=6${near ? `&lat=${near.lat}&lon=${near.lon}&location_bias_scale=0.2` : ''}`);
  return j.features.map(f => { const p = f.properties, st = p.street ? `${p.housenumber ? p.housenumber + ' ' : ''}${p.street}` : '', name = p.name || st || p.city, sub = [p.name && st && st !== name ? st : '', p.city && p.city !== name ? p.city : '', p.state && p.state !== name && !p.city ? p.state : '', p.country].filter(Boolean).join(', '); return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], name, sub, city: p.city || (p.type === 'city' ? p.name : '') || p.name, cc: p.countrycode }; });
}
export async function reverse(lat, lon) { try { return await reverseAll(lat, lon); } catch { return reverseFR(lat, lon); } }
async function reverseAll(lat, lon) { const j = await get(`https://photon.komoot.io/reverse?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&lang=fr&limit=1`), p = j.features[0]?.properties || {}; return { city: p.city || p.town || p.village || p.name || '', country: p.country || '', cc: p.countrycode || '' }; }
export async function weather(lat, lon) {
  const j = await get(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,weather_code,cloud_cover,precipitation,wind_speed_10m,snow_depth,visibility&timezone=auto`), c = j.current, w = c.weather_code;
  const rain = (w >= 51 && w <= 67) || (w >= 80 && w <= 82) || w >= 95, snow = (w >= 71 && w <= 77) || w === 85 || w === 86, k = [51, 61, 80].includes(w) ? .3 : [55, 65, 82, 95, 96, 99].includes(w) ? 1 : .6;
  return { off: j.utc_offset_seconds, temp: Math.round(c.temperature_2m), wx: { cloud: c.cloud_cover / 100, rain: rain ? k : 0, snow: snow ? k : 0, fog: w === 45 || w === 48 ? .5 : 0, ground: snow || c.snow_depth > .03 ? .9 : 0 }, label: rain ? 'pluie' : snow ? 'neige' : w === 45 || w === 48 ? 'brouillard' : c.cloud_cover > 80 ? 'couvert' : c.cloud_cover > 35 ? 'nuageux' : 'ciel clair' };
}
export const streetView = (lat, lon, h) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}&heading=${Math.round(h)}`;
