import * as THREE from '../vendor/three.js';
import { Frame, clamp, lerp, hash, smooth } from './geo.js';
import { makeMaterials, U } from './materials.js';
import { Engine } from './engine.js';
import { World } from './world.js';
import { Car, CARS, Sound } from './car.js';
import { Traffic, voie } from './traffic.js';
import { People } from './people.js';
import { Monuments } from './monuments.js';
import { latestRelease } from './tiles.js';
import { providersAt } from './imagery.js';
import { search, reverse, weather, streetView, parseCoords } from './services.js';
import { segDist } from './buildings.js';
import { Street } from './street.js';

const $ = i => document.getElementById(i), Pq = new URLSearchParams(location.search), touch = matchMedia('(hover:none) and (pointer:coarse)').matches;
const QUAL = {
  high: { workers: 3, near: 460, far: 2000, map: 1024, shadow: 4096, shadowR: 140, msaa: 4, bloom: 1, dpr: 1.5, tex: 512, cars: 28, gens: 54, photo: 8, photoR: 125, pages: 12, villes: 27 },
  med: { workers: 3, near: 320, far: 1300, map: 1024, shadow: 2048, shadowR: 100, msaa: 4, bloom: 1, dpr: 1.25, tex: 512, cars: 20, gens: 46, photo: 6, photoR: 95, pages: 9, villes: 20 },
  low: { workers: 2, near: 230, far: 850, map: 512, shadow: 2048, shadowR: 75, msaa: 4, bloom: 0, dpr: 2, tex: 256, cars: 12, gens: 34, photo: 3, photoR: 70, pages: 8, villes: 10 },
};
const cores = navigator.hardwareConcurrency || 4, qn = Pq.get('q') || (touch ? 'low' : cores >= 8 ? 'high' : 'med'), Q = { ...QUAL[qn] || QUAL.med }; Q.workers = Math.min(Q.workers, Math.max(1, cores - 1)); for (const k in Q) if (Pq.has(k)) Q[k] = +Pq.get(k);

// Page déjà coupée par le téléphone : on allège l'image pour que ça n'arrive plus (oublié au bout de trois jours sans coupure)
const partie = window.partie || { coupures: 0 }, leger = Pq.has('q') ? 0 : Math.min(2, partie.coupures);
if (leger) { const f = [1, .85, .7][leger]; Object.assign(Q, { near: Math.round(Q.near * f), far: Math.round(Q.far * f), dpr: Q.dpr * (leger > 1 ? .75 : .85), msaa: Math.min(Q.msaa, 2), cars: Math.round(Q.cars * f), gens: Math.round(Q.gens * f), pages: 6 }); if (leger > 1) Object.assign(Q, { villes: 7, photo: 1, shadow: Math.min(Q.shadow, 1024), bloom: 0, workers: Math.max(1, Q.workers - 1) }); }

const PLACES = [
  { name: 'Place Graslin, Nantes', city: 'Nantes', lat: 47.21335, lon: -1.56245 }, { name: 'Place Vendôme, Paris', city: 'Paris', lat: 48.86745, lon: 2.32955 }, { name: 'Shibuya, Tokyo', city: 'Tokyo', lat: 35.6595, lon: 139.7005 },
  { name: 'Lombard Street, San Francisco', city: 'San Francisco', lat: 37.80205, lon: -122.4196 }, { name: 'Times Square, New York', city: 'New York', lat: 40.758, lon: -73.9855 }, { name: 'Côte amalfitaine', city: 'Amalfi', lat: 40.6335, lon: 14.6035 }, { name: 'Col du Galibier', city: 'Valloire', lat: 45.0642, lon: 6.4078 },
];
const S = { lazy: Pq.has('lazy'), place: PLACES[0], car: 'hatch', color: '#c8202a', time: Pq.has('t') ? (Pq.get('t') === 'live' ? 'live' : +Pq.get('t') || 'beau') : 'beau', wx: Pq.get('wx') || 'clear', cam: 0, mode: 'menu', off: 3600, temp: null, label: '', live: { cloud: .35, rain: 0, snow: 0, fog: 0, ground: 0 } };
try { Object.assign(S, JSON.parse(localStorage.getItem('partout') || '{}')); } catch { }
const save = () => { try { localStorage.setItem('partout', JSON.stringify({ car: S.car, color: S.color, place: S.place })); } catch { } };
const rep = partie.reprise; if (rep) { S.place = { ...rep.place, lat: rep.lat, lon: rep.lon, city: rep.loin ? '' : rep.place.city }; S.cam = rep.cam || 0; if (!Pq.has('t')) S.time = rep.time; if (!Pq.has('wx')) S.wx = rep.wx; } else if (Pq.has('lat')) S.place = { lat: +Pq.get('lat'), lon: +Pq.get('lon'), name: Pq.get('name') || '', city: Pq.get('name') || '' }; if (Pq.has('car')) S.car = Pq.get('car');

let street, E, M, W, car, traffic, people, monu, frame, release, sound = new Sound(), nav = [], t0 = performance.now(), T = 0, spawned = false, boot = 0;
const WX = { live: 'Celle de là-bas', clear: 'Beau', clouds: 'Couvert', rain: 'Pluie', snow: 'Neige' }, WXV = { clear: { cloud: .15, rain: 0, snow: 0, fog: 0, ground: 0 }, clouds: { cloud: .95, rain: 0, snow: 0, fog: .02, ground: 0 }, rain: { cloud: 1, rain: .8, snow: 0, fog: .06, ground: 0 }, snow: { cloud: .9, rain: 0, snow: .8, fog: .12, ground: .95 } };
const TM = { beau: 'Belle lumière', live: 'Maintenant', 8.6: 'Matin', 13.01: 'Midi', 17.2: 'Fin de journée', 21.5: 'Nuit' };

function sky() {
  const now = Date.now(); let ms = now; const beau = S.time === 'beau'; if (S.time !== 'live') { const d = new Date(now + S.off * 1e3); ms = (beau ? Date.UTC(d.getUTCFullYear(), S.place.lat < 0 ? 11 : 5, 12) : Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) + (beau ? 16.4 : S.time) * 36e5 - S.off * 1e3; }
  E.setSky(ms, S.place.lat, S.place.lon, S.wx === 'live' ? S.live : WXV[S.wx] || S.live, beau ? { alt: .72, az: S.place.lat < 0 ? 5.5 : 3.95 } : null); const d = new Date(ms + S.off * 1e3), mo = (d.getUTCMonth() + d.getUTCDate() / 31 + (S.place.lat < 0 ? 6 : 0)) % 12, la = Math.abs(S.place.lat);
  const med = la > 28 && la < 44 && S.place.lon > -10 && S.place.lon < 42;
  const win = (1 + Math.cos((mo - .8) / 12 * 6.2832)) / 2, T0 = [[0, 5000], [30, 5200], [45, 3100], [60, 1600], [72, 500], [90, 0]]; let sl = 0; for (let i = 1; i < T0.length; i++) if (la <= T0[i][0]) { sl = lerp(T0[i - 1][1], T0[i][1], (la - T0[i - 1][0]) / (T0[i][0] - T0[i - 1][0])); break; } sl -= win * 1750 * smooth(12, 45, la);
  U.uSnowL.value = beau ? sl + 400 : S.temp !== null && !S.live.ground ? Math.max(sl, (car?.y || 0) + 150) : Math.max(sl, la < 57 ? 500 : 60);
  U.uSeason.value = Pq.has('season') ? +Pq.get('season') : la < 28 || med ? 0 : mo >= 10.6 || mo < 3.1 ? 1 : mo > 8.6 ? clamp((mo - 8.6) / 2, .1, .75) : 0; const hh = d.getUTCHours(); U.uLit.value = hh >= 17 && hh < 23 ? .46 : hh < 1 || hh === 23 ? .3 : hh < 6 ? .08 : .3;
  const tx = `${String(hh).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; $('now').textContent = beau ? '' : tx + (S.temp !== null && S.wx === 'live' && S.time === 'live' ? ` · ${S.temp}°, ${S.label}` : '');
}
// La partie en cours, notée toutes les deux secondes : index.html s'en sert pour reprendre au même endroit si la page est coupée
let suite = null, noteT = 0;
function note(fin) {
  if (S.mode !== 'drive' && fin !== 'menu' && !S.vers) return; const p = S.place, la = spawned && W && document.body.classList.contains('on'); let lat = p.lat, lon = p.lon, yaw = suite?.yaw, pont = suite?.pont, loin = suite?.loin;
  if (la) { [lon, lat] = frame.toLonLat(car.x, car.z); yaw = car.yaw; pont = W.ground(car.x, car.z)[0] - car.y > 1.5 ? false : undefined; loin = loin || Math.hypot(car.x, car.z) > 3000; }
  try { localStorage.setItem('partout-partie', JSON.stringify({ t: Date.now(), fin, onglet: partie.onglet, url: location.search, place: p, lat, lon, yaw, pont, loin, rue: $('street').textContent, ville: S.city, cam: S.cam, time: S.time, wx: S.wx })); } catch { }
}
addEventListener('pagehide', () => note('quittee')); document.addEventListener('visibilitychange', () => note(document.hidden ? 'cachee' : undefined));

let tour = 0; // un seul départ à la fois : un chargement dépassé par un autre s'arrête là, sinon il remettait le menu en pleine partie
async function go(p, drive, r = null) {
  const n = ++tour;
  suite = r; S.vers = drive; if (drive) { document.body.classList.remove('menu'); $('mot').textContent = r ? 'On reprend où tu étais…' : p.name || p.city ? 'En route : ' + (p.name || p.city) : 'En route…'; }
  S.place = p; S.city = p.city || p.name; save(); spawned = false; nav = []; boot = performance.now(); $('load').classList.remove('done'); $('load').firstElementChild.style.width = '4%'; document.body.classList.remove('on'); $('city').textContent = S.city; $('street').textContent = '';
  S.off = [ 'FR' ].includes(p.cc) || (p.lon > -5 && p.lon < 20 && p.lat > 35 && p.lat < 62) ? 3600 : Math.round(p.lon / 15) * 3600; S.temp = null; S.live = { cloud: .35, rain: 0, snow: 0, fog: 0, ground: 0 };
  W?.dispose(); traffic?.clear(); people?.clear(); frame = new Frame(p.lat, p.lon); if (drive) note(); const v = release || await latestRelease(); if (n !== tour) return; release = v; W = new World(frame, E.scene, M, Q, release, Pq.get('ortho') !== '0'); car.w = W; street.reset(W); if (traffic) traffic.w = W; if (people) { people.w = W; people.plein = false; people.lu = 0; } monu?.set(W); W.onLost = r => { nav = nav.filter(n => n !== r); traffic?.retire(r); }; W.onNav = r => { nav.push(r); traffic?.add(r); const [bx, bz, bs] = r.box; if (!spawned && bx <= 0 && bz <= 0 && bx + bs > 0 && bz + bs > 0) spawn(); };
  await W.dem.ensure(-300, -300, 300, 300); if (n !== tour) return; drive ||= S.vers; car.place(0, 0, 0); sky(); credits(); S.mode = drive ? 'drive' : 'menu'; S.vers = false; document.body.classList.toggle('menu', !drive); $('hud').hidden = !drive;
  if (drive) { $('keys').style.opacity = 1; setTimeout(() => $('keys').style.opacity = 0, 11000); }
  weather(p.lat, p.lon).then(w => { if (S.place !== p) return; S.off = w.off; S.temp = w.temp; S.label = w.label; S.live = w.wx; sky(); }).catch(() => { }); if (!p.city) reverse(p.lat, p.lon).then(r => { if (S.place === p && r.city) { S.city = p.city = r.city; $('city').textContent = r.city; } }).catch(() => { });
}
function nearestRoad(x, z, min = 2, filt) { let b = null, bd = 1e9; for (const n of nav) for (const r of n.roads) { if (!r.drive || r.rank < min || r.tun || filt && !filt(r)) continue; const p = r.p; for (let i = 2; i < p.length; i += 2) { const [d, t] = segDist(x, z, p[i - 2], p[i - 1], p[i], p[i + 1]); if (d < bd) { bd = d; const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], l = Math.hypot(dx, dz) || 1; b = { r, d, x: p[i - 2] + dx * t, z: p[i - 1] + dz * t, tx: dx / l, tz: dz / l, cc: n.cc }; } } } return b; }
const LH = new Set(['GB', 'IE', 'JP', 'AU', 'NZ', 'IN', 'TH', 'ZA', 'HK', 'SG', 'MY', 'ID', 'KE']);
// Point de départ : près du lieu tapé, sur une rue dégagée devant la voiture, tournée vers le lieu si possible
function spawn(x = 0, z = 0) {
  if (suite && !x && !z) { const s = suite, b = nearestRoad(0, 0, 1); if (b && b.d < b.r.w / 2 + 4) { spawned = true; depart(0, 0, s.yaw ?? Math.atan2(-b.tz, b.tx), s.pont); return; } } // reprise : même endroit, même sens
  const want = Pq.has('h') && !x && !z ? Pq.get('h') * Math.PI / 180 : null, mo = monu?.l.map(m => ({ x: m.b ? (m.x + m.b[0]) / 2 : m.x, z: m.b ? (m.z + m.b[1]) / 2 : m.z })).filter(m => { const d = Math.hypot(m.x - x, m.z - z); return d > 40 && d < 1500; })[0]; let best = null; // un monument à côté ? on démarre face à lui
  for (const n of nav) for (const r of n.roads) {
    if (!r.drive || r.tun || r.sub === 'driveway') continue; const p = r.p, m = p.length / 2, L = [0]; for (let i = 1; i < m; i++) L.push(L[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]));
    const T = L[m - 1], at = s => { s = clamp(s, 0, T); let i = 1; while (i < m - 1 && L[i] < s) i++; const t = (s - L[i - 1]) / Math.max(.01, L[i] - L[i - 1]); return [lerp(p[i * 2 - 2], p[i * 2], t), lerp(p[i * 2 - 1], p[i * 2 + 1], t), p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]]; };
    if (Math.abs(p[0] - x) > 900 + T || Math.abs(p[1] - z) > 900 + T) continue;
    for (let s = Math.min(6, T / 2); s <= T; s += 9) { const q = at(s), d = Math.hypot(q[0] - x, q[1] - z); if (best && d > best.c + 40) continue;
      for (const dir of r.oneway ? [r.oneway] : [1, -1]) {
        const l = Math.hypot(q[2], q[3]) || 1, tx = q[2] / l * dir, tz = q[3] / l * dir, e = at(s + dir * 28), room = Math.min(28, dir > 0 ? T - s : s), el = Math.hypot(e[2], e[3]) || 1, turn = 1 - (e[2] * tx + e[3] * tz) * dir / el, ahead = d > 8 ? -((x - q[0]) * tx + (z - q[1]) * tz) / d : 0;
        const c = d + (28 - room) * 1.1 + turn * 40 + (r.rank < 3 ? 45 : r.rank < 4 ? 15 : r.rank > 7 ? 30 : 0) + (r.w < 3.4 ? 18 : 0) + ahead * 14 + (mo ? 22 * (1 - ((mo.x - q[0]) * tx + (mo.z - q[1]) * tz) / (Math.hypot(mo.x - q[0], mo.z - q[1]) || 1)) : 0) + (want !== null ? 60 * (1 - (tx * Math.sin(want) - tz * Math.cos(want))) : 0); if (!best || c < best.c) best = { c, d, r, x: q[0], z: q[1], tx, tz, dir, cc: n.cc };
      } }
  }
  const b = best; if (!b || b.d > 1500 && !x) return; spawned = true; const o = b.r.oneway && b.r.w > 9 ? (b.r.w / 2 - b.r.w / Math.round(b.r.w / 3.4) * 1.5) * (LH.has(b.cc) ? -1 : 1) : voie(b.r, b.dir, 0, LH.has(b.cc));
  depart(b.x - b.tz * o, b.z + b.tx * o, Math.atan2(-b.tz, b.tx), b.r.pont);
}
// Pose la voiture en faisant place nette : rien de garé ni en circulation sur l'emplacement
function depart(x, z, yaw, pont) { W.clear(x, z); traffic.away(x, z); car.place(x, z, yaw, pont); camInit = true; }
const petit = () => matchMedia('(max-width:700px),(max-height:480px)').matches;
function credits() { const a = providersAt(S.place.lat, S.place.lon)[0]; $('credit').open = (!S.mode || S.mode === 'menu') && !petit(); $('credit').lastElementChild.textContent = `© contributeurs OpenStreetMap, Overture Maps · relief : ${W.dem.fr ? 'IGN, ' : ''}Terrain Tiles (AWS)${a && W.ortho ? ' · couleurs du sol : ' + a.name : ''}${street.n ? ' · façades redessinées d’après les photos Panoramax (Licence Ouverte 2.0, CC BY-SA 4.0)' : ''}`; }

/* ---------- commandes ---------- */
const K = {}, inp = { steer: 0, thr: 0, brk: 0, hand: 0 }, tc = { s: 0, g: 0, b: 0 }; addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; K[e.code] = 1; if (S.mode === 'drive') { if (['ArrowUp', 'ArrowDown', 'Space', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (e.repeat) return; ({ KeyC: () => act('cam'), KeyT: () => act('time'), KeyM: () => act('wx'), KeyV: () => $('real').click(), KeyR: () => spawn(car.x, car.z), Escape: () => act('menu') })[e.code]?.(); } }); addEventListener('keyup', e => { K[e.code] = 0; }); addEventListener('blur', () => { for (const k in K) K[k] = 0; });
function read() { const kb = (...c) => c.some(k => K[k]) ? 1 : 0; let s = kb('ArrowRight', 'KeyD') - kb('ArrowLeft', 'KeyA', 'KeyQ'), g = kb('ArrowUp', 'KeyW', 'KeyZ'), b = kb('ArrowDown', 'KeyS'), h = kb('Space'); const p = navigator.getGamepads?.().find?.(q => q?.connected); if (p) { const a = p.axes[0]; if (Math.abs(a) > .08) s = Math.sign(a) * ((Math.abs(a) - .08) / .92) ** 1.4; g = Math.max(g, p.buttons[7]?.value || 0); b = Math.max(b, p.buttons[6]?.value || 0); h ||= p.buttons[0]?.pressed ? 1 : 0; } if (tc.s) s = tc.s; inp.steer = clamp(s, -1, 1); inp.thr = Math.max(g, tc.g); inp.brk = Math.max(b, tc.b); inp.hand = h; if (S.auto) Object.assign(inp, S.auto(car)); }
function act(a) {
  if (a === 'menu') { note('menu'); S.mode = 'menu'; S.vers = false; retour(); $('credit').open = !petit(); document.body.classList.add('menu'); $('hud').hidden = true; orbit = 0; } if (a === 'cam') { S.cam = (S.cam + 1) % 4; camInit = true; } if (a === 'time') { const o = ['beau', 'live', 8.6, 13.01, 17.2, 21.5]; S.time = o[(o.indexOf(S.time) + 1) % o.length]; sky(); toast(TM[S.time]); } if (a === 'wx') { const o = Object.keys(WX); S.wx = o[(o.indexOf(S.wx) + 1) % o.length]; sky(); toast('Météo : ' + WX[S.wx].toLowerCase()); }
}
function toast(t) { const k = $('keys'); k.textContent = t; k.style.opacity = 1; clearTimeout(toast.t); toast.t = setTimeout(() => k.style.opacity = 0, 2200); }
// Retour à la partie depuis le menu : tout de suite si la ville est encore là, sinon en la rechargeant
function retour() {
  const b = $('retour'), d = S.mode === 'menu' && spawned && W ? null : partie.derniere, rue = d ? d.rue : $('street').textContent, ville = d ? d.ville : S.city; b.hidden = !(d || W && spawned); b.textContent = 'Reprendre la route' + (ville || rue ? ' · ' + [rue, ville].filter(Boolean).join(', ') : '');
  b.onclick = () => { sound.start(); if (d) { S.cam = d.cam || 0; go({ ...d.place, lat: d.lat, lon: d.lon, city: d.loin ? '' : d.place.city }, true, d); } else auVolant(); };
}
function auVolant() { document.body.classList.remove('menu'); $('hud').hidden = false; S.mode = 'drive'; S.vers = true; $('credit').open = false; camInit = true; sound.start(); note(); }
let sur = 0; document.querySelectorAll('nav [data-a]').forEach(b => b.onclick = () => { // en roulant au doigt, on demande confirmation avant de quitter
  b.blur(); if (b.dataset.a === 'menu' && touch && Math.abs(car.vx) > 2 && Date.now() - sur > 3000) { sur = Date.now(); const t = b.dataset.t ??= b.textContent; b.textContent = 'Quitter ? Touche encore'; setTimeout(() => b.textContent = t, 3000); return; } sur = 0; act(b.dataset.a);
});
// Au volant, un doigt parti du bord de l'écran ne doit ni revenir à la page précédente, ni recharger la page, ni zoomer
addEventListener('touchstart', e => { if (S.mode === 'drive' && !e.target.closest?.('nav,#maj,#credit')) e.preventDefault(); }, { passive: false });
for (const n of ['touchend', 'pointerup', 'keydown']) addEventListener(n, () => { if (S.mode === 'drive' && sound.c?.state !== 'running') sound.start(); }); // après une reprise, le son attend le premier geste
// Carte graphique reprise par le téléphone : l'image est perdue, on recharge et on repart du même endroit
$('view').addEventListener('webglcontextlost', e => {
  e.preventDefault(); note(document.hidden ? 'cachee' : undefined); perdu = true; const go = () => location.reload(); document.hidden ? document.addEventListener('visibilitychange', go, { once: true }) : setTimeout(go, 300);
});
{ // volant tactile : il se recentre sous le pouce, 46 px suffisent pour braquer à fond
  const zn = $('zone'), st = $('stick'), k = st.firstElementChild, mv = e => { let x = (e.clientX - tc.x) / 46; if (Math.abs(x) > 1.25) { tc.x = e.clientX - Math.sign(x) * 46 * 1.25; } x = clamp(x, -1, 1); const a = Math.abs(x); tc.s = a < .05 ? 0 : Math.sign(x) * ((a - .05) / .95) ** 1.25; k.style.transform = `translateX(${x * 42}px)`; };
  zn.onpointerdown = e => { e.preventDefault(); zn.setPointerCapture(e.pointerId); tc.x = e.clientX; const r = zn.getBoundingClientRect(), w = st.offsetWidth; st.style.left = clamp(e.clientX - r.left - w / 2, 6, r.width - w) + 'px'; st.style.top = clamp(e.clientY - r.top - w / 2, 0, r.height - w - 6) + 'px'; st.style.bottom = 'auto'; mv(e); }; zn.onpointermove = e => { if (zn.hasPointerCapture(e.pointerId)) mv(e); }; zn.onpointerup = zn.onpointercancel = () => { tc.s = 0; k.style.transform = ''; };
  for (const [i, p] of [['tg', 'g'], ['tb', 'b']]) { $(i).onpointerdown = () => tc[p] = 1; $(i).onpointerup = $(i).onpointercancel = $(i).onpointerleave = () => tc[p] = 0; } }
let drag = null, look = [0, 0], lookT = 0; $('view').onpointerdown = e => drag = [e.clientX, e.clientY]; addEventListener('pointermove', e => { if (!drag) return; look[0] -= (e.clientX - drag[0]) * .006; look[1] = clamp(look[1] + (e.clientY - drag[1]) * .004, -.35, .9); drag = [e.clientX, e.clientY]; lookT = 2.5; }); addEventListener('pointerup', () => drag = null);

/* ---------- caméra ---------- */
let camInit = true, camYaw = 0, camP = new THREE.Vector3(), camD = 6, orbit = 0;
// Volant lâché : la voiture s'aligne en douceur sur la rue, sans jamais décider à la place du joueur
let capT = 0, capE = 0, capK = 0;
function cap(dt) {
  const libre = Math.abs(inp.steer) < .08 && !inp.hand; capK = libre ? Math.min(1, capK + dt * 2.2) : 0; capT -= dt;
  if (libre && capT < 0) { capT = .1; const v = Math.abs(car.vx), L = 4 + v * .45, X = car.x + Math.cos(car.yaw) * L, Z = car.z - Math.sin(car.yaw) * L, b = car.vx > 3 && nearestRoad(X, Z, 1); capE = 0; if (b && b.d < b.r.w / 2 + 1) { let e = Math.atan2(-b.tz, b.tx) - car.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); if (Math.abs(e) > Math.PI / 2) e -= Math.sign(e) * Math.PI; if (Math.abs(e) < .45) capE = -e * 1.7; } }
  inp.aide = libre && Number.isFinite(capE) ? capE * capK : 0;
}
function camera(dt) {
  const c = E.cam, B = car.B, v = Math.abs(car.vx); if (S.mode === 'menu') { orbit += dt * .05; const a = orbit + 2.2, d = 15; let X = car.x + Math.cos(a) * d, Z = car.z + Math.sin(a) * d; const y = car.y + 5; [X, Z] = free(car.x, car.z, X, Z); camP.lerp(new THREE.Vector3(X, Math.max(y, W.ground(X, Z)[0] + 1.6), Z), camInit ? 1 : 1 - Math.exp(-dt * 1.5)); camInit = false; c.position.copy(camP); c.fov = 55; c.updateProjectionMatrix(); const f = new THREE.Vector3(car.x, car.y + 2.4, car.z); c.lookAt(f); return; }
  if (lookT > 0) lookT -= dt; else if (!drag) { look[0] *= Math.exp(-dt * 4); look[1] *= Math.exp(-dt * 4); } const fw = [Math.cos(car.yaw), -Math.sin(car.yaw)], back = K.KeyB ? Math.PI : 0;
  if (S.cam < 2) {
    const mv = v > 4 ? Math.atan2(car.vy, car.vx) : 0; let ty = car.yaw - mv * .4 * Math.sign(car.vx || 1) - car.r * .16 * Math.min(1, v / 8); let da = ty - camYaw; da = Math.atan2(Math.sin(da), Math.cos(da)); camYaw = camInit ? ty : camYaw + da * (1 - Math.exp(-dt * 7)); const D = [B.L * .5 + 3.3 + v * .028, B.L * .5 + 7 + v * .05][S.cam], H = [1.72, 3.4][S.cam] + (B.H - 1.46) * .8 + look[1] * 6, a = camYaw + look[0] + back; let X = car.x - Math.cos(a) * D, Z = car.z + Math.sin(a) * D; [X, Z] = free(car.x, car.z, X, Z); const gy = W.ground(X, Z, car.y + 2)[0], y = Math.max(car.y + H, gy + .7), P = new THREE.Vector3(X, y, Z), k = camInit ? 1 : 1 - Math.exp(-dt * 24); camP.x = lerp(camP.x, X, k); camP.z = lerp(camP.z, Z, k); camP.y = camInit ? y : lerp(camP.y, y, 1 - Math.exp(-dt * 7)); c.position.copy(camP); const f = 3.2 + v * .06; c.lookAt(car.x + Math.cos(a) * f, car.y + 1.22 + (B.H - 1.46) * .6, car.z - Math.sin(a) * f);
  } else { const inn = S.cam === 3; car.vis.children.forEach(m => m.visible = !inn); car.body.updateWorldMatrix(true, false); const p = new THREE.Vector3(inn ? .12 : B.ax[0] - .55, inn ? B.H - .28 : B.hood + .32, inn ? (LH.has(W.cc) ? .36 : -.36) : 0).applyMatrix4(car.body.matrixWorld); c.position.copy(p); const a = car.yaw + look[0] + back - car.steer * .22; c.lookAt(p.x + Math.cos(a) * 10, p.y + Math.sin(car.pt || 0) * 10 - .25 - look[1] * 8, p.z - Math.sin(a) * 10); }
  if (S.cam < 3 && car.vis && !car.vis.children[0].visible) car.vis.children.forEach(m => m.visible = true); camInit = false; const fv = (S.cam < 2 ? 58 : 66) + Math.min(16, v * .34); c.fov = lerp(c.fov, fv, 1 - Math.exp(-dt * 3)); c.updateProjectionMatrix();
}
function free(x, z, X, Z) { const L = Math.hypot(X - x, Z - z), n = Math.ceil(L / .5); for (let i = 3; i <= n; i++) { const t = i / n, a = x + (X - x) * t, b = z + (Z - z) * t; let hit = false; W.collide(a, b, .35, e => { if (!hit && e[4] === 0 && segDist(a, b, e[0], e[1], e[2], e[3])[0] < .35) hit = true; }); if (hit) { const k = Math.max(.2, (i - 1) / n); return [x + (X - x) * k, z + (Z - z) * k]; } } return [X, Z]; }

/* ---------- tableau de bord ---------- */
const mc = $('map').getContext('2d'); let lastHud = 0;
function hud(now) {
  $('speed').firstElementChild.textContent = Math.round(Math.abs(car.speed)); if (now - lastHud < 90) return; const slow = Math.floor(now / 500) !== Math.floor(lastHud / 500); lastHud = now;
  if (slow) { const b = nearestRoad(car.x, car.z, 1), ok = b && b.d < b.r.w / 2 + 6; $('street').textContent = ok ? b.r.name : ''; const L = $('limit'); L.hidden = !(ok && b.r.limit); if (ok) L.textContent = Math.round(b.r.limit); const [lon, lat] = frame.toLonLat(car.x, car.z); $('real').href = streetView(lat, lon, (90 - car.yaw * 180 / Math.PI + 720) % 360); if (Math.floor(now / 15000) !== Math.floor((now - 500) / 15000)) sky(); }
  const s = 440, k = s / lerp(300, 620, smooth(10, 32, Math.abs(car.vx))); mc.setTransform(1, 0, 0, 1, 0, 0); mc.fillStyle = '#dfe0d6'; mc.fillRect(0, 0, s, s); mc.translate(s / 2, s * .62); mc.rotate(car.yaw - Math.PI / 2); mc.scale(k, k); mc.translate(-car.x, -car.z); mc.lineCap = mc.lineJoin = 'round'; const R = 420;
  mc.fillStyle = '#9fc3d6'; for (const n of nav) for (const w of n.water) { mc.beginPath(); w.forEach((p, i) => i ? mc.lineTo(p[0], p[1]) : mc.moveTo(p[0], p[1])); mc.fill(); }
  for (const pass of [0, 1]) for (const n of nav) for (const r of n.roads) { const p = r.p; if (Math.abs(p[0] - car.x) > R + 300 || Math.abs(p[1] - car.z) > R + 300 || r.sub === 'driveway' || r.sub === 'parking_aisle') continue; mc.strokeStyle = pass ? (r.rank >= 7 ? '#f3c41b' : r.drive ? '#ffffff' : '#efe9dc') : '#a7a898'; mc.lineWidth = Math.max(r.w, r.drive ? 6 : 3) + (pass ? 0 : 3); mc.beginPath(); for (let i = 0; i < p.length; i += 2) i ? mc.lineTo(p[i], p[i + 1]) : mc.moveTo(p[i], p[i + 1]); mc.stroke(); }
  mc.setTransform(1, 0, 0, 1, s / 2, s * .62); mc.fillStyle = '#c8202a'; mc.strokeStyle = '#fff'; mc.lineWidth = 5; mc.beginPath(); mc.moveTo(0, -20); mc.lineTo(14, 16); mc.lineTo(0, 8); mc.lineTo(-14, 16); mc.closePath(); mc.stroke(); mc.fill();
}

/* ---------- menu ---------- */
function group(id, o, cur, cb) { const el = $(id); el.innerHTML = ''; for (const [k, l] of Object.entries(o)) { const b = document.createElement('button'); b.type = 'button'; b.textContent = l; b.classList.toggle('sel', String(cur()) === k); b.onclick = () => { cb(k); [...el.children].forEach(c => c.classList.toggle('sel', c === b)); }; el.append(b); } }
group('cars', Object.fromEntries(Object.entries(CARS).map(([k, v]) => [k, v.name])), () => S.car, k => { S.car = k; car.build(k, S.color); save(); }); group('times', TM, () => S.time, k => { S.time = +k || k; sky(); }); group('skies', WX, () => S.wx, k => { S.wx = k; sky(); });
for (const c of ['#c8202a', '#17407f', '#e9e7df', '#1d1f22', '#f3c41b', '#1f6b3c', '#8f979c']) { const b = document.createElement('button'); b.type = 'button'; b.style.backgroundColor = c; b.setAttribute('aria-label', 'Couleur ' + c); b.classList.toggle('sel', S.color === c); b.onclick = () => { S.color = c; car.color(c); save(); [...$('colors').children].forEach(x => x.classList.toggle('sel', x === b)); }; $('colors').append(b); }
for (const p of PLACES) { const b = document.createElement('button'); b.type = 'button'; b.textContent = p.name; b.onclick = () => { sound.start(); go({ ...p }, true); }; $('places').append(b); }
let res = [], sel = -1, deb; const q = $('q'), sg = $('sugg'), draw = () => { sg.innerHTML = ''; res.forEach((r, i) => { const li = document.createElement('li'); li.textContent = r.name; if (r.sub) { const s = document.createElement('small'); s.textContent = r.sub; li.append(s); } li.classList.toggle('sel', i === sel); li.onpointerdown = e => { e.preventDefault(); start(r); }; sg.append(li); }); sg.hidden = !res.length; };
const start = r => { res = []; draw(); q.value = r.name; q.blur(); $('msg').textContent = ''; sound.start(); go(r, true); };
q.oninput = () => { clearTimeout(deb); sel = -1; const v = q.value.trim(); if (v.length < 3) { res = []; draw(); return; } deb = setTimeout(async () => { try { const r = await search(v); if (q.value.trim() === v) { res = r; draw(); } } catch { } }, 260); }; q.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = clamp(sel + (e.key === 'ArrowDown' ? 1 : -1), -1, res.length - 1); draw(); } if (e.key === 'Escape') { res = []; draw(); } };
$('find').onsubmit = async e => { e.preventDefault(); if (sel >= 0 && res[sel]) return start(res[sel]); const v = q.value.trim(); if (!v) return auVolant(); $('msg').textContent = 'Je cherche…'; try { const r = res.length ? res : await search(v); if (r[0]) return start(r[0]); $('msg').textContent = 'Aucun lieu trouvé à ce nom. Ajoute la ville ou le pays.'; } catch { $('msg').textContent = 'La recherche d\'adresse ne répond pas. Colle des coordonnées ou un lien Google Maps.'; } };

/* ---------- boucle ---------- */
let perdu = false, acc = 0, prev = 0, lastUp = 0, slowF = 0, fps = 60;
function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(.1, (now - prev) / 1e3 || .016); prev = now; if (!W || perdu || document.hidden && !S.force) return; if (now - noteT > 2000) { noteT = now; note(); } T += dt; fps = lerp(fps, 1 / dt, .05);
  const ready = spawned && W.cellAt(car.x, car.z)?.lod === 0; if (S.mode === 'drive') read(); else Object.assign(inp, { steer: 0, thr: 0, brk: 1, hand: 1 });
  if (ready && S.mode === 'drive') cap(dt);
  if (ready) { if (!car.posee) car.pose(); acc += dt; let n = 0; while (acc > 1 / 120 && n++ < 14) { car.step(1 / 120, inp); acc -= 1 / 120; } } else if (spawned) car.pose();
  if (now - lastUp > 220) { lastUp = now; W.update(car.x, car.z, Math.cos(car.yaw), -Math.sin(car.yaw)); if (spawned) monu.update(car.x, car.z, traffic.roads); progress(now); }
  if (ready) { street.sweep(car.x, car.z); street.update(car.x, car.z); }
  if (ready) { traffic.update(dt, car, E.cam.position); people.update(dt, car); } car.view(dt, T); if (!S.freeze) camera(dt); const cy = Math.cos(car.yaw), sy = Math.sin(car.yaw); if (!S.lazy) E.frame(T, dt, car.g.position, new THREE.Vector3(cy * car.vx, 0, -sy * car.vx)); sound.set(car, E.wx, S.mode !== 'drive'); if (S.mode === 'drive') hud(now);
  // résolution adaptative : on préfère perdre quelques pixels que des images
  if (!Pq.has('fix') && document.body.classList.contains('on')) { slowF = clamp(slowF + (fps < 42 ? 1 : fps > 57 ? -.4 : -.05), -300, 90); if (slowF > 60 && (E.scale || 1) > .55) { E.scale = Math.max(.55, (E.scale || 1) * .85); E.resize(); slowF = 0; } else if (slowF < -290 && (E.scale || 1) < 1) { E.scale = Math.min(1, (E.scale || 1) * 1.1); E.resize(); slowF = 0; } }
}
function progress(now) {
  if (document.body.classList.contains('on') && !W.pending) { $('load').classList.add('done'); return; } let n = 0, ok = 0; for (const c of W.cells.values()) if (c.d < Q.near * .5) { n++; if (c.ok) ok++; } const f = spawned && n ? ok / n : 0; $('load').firstElementChild.style.width = 6 + f * 94 + '%';
  const ici = spawned && W.cellAt(car.x, car.z); if (f >= 1 || ici && (ici.ok && now - boot > 25000 || ici.lod === 0 && now - boot > 90000)) { if (!document.body.classList.contains('on')) { camInit = true; document.body.classList.add('on'); credits(); } } if (!spawned && now - boot > 20000) $('msg').textContent = 'Pas de route trouvée ici, ou les données tardent à arriver.';
}
addEventListener('resize', () => E.resize());
E = new Engine($('view'), Q); M = makeMaterials(Q); street = new Street(E.scene, M, Q); car = new Car(E.scene, { ground: () => [0, 3], collide() { } }, S.car, S.color); traffic = new Traffic(E.scene, car.w, Q.cars); people = new People(E.scene, car.w, Q.gens); monu = new Monuments(E.scene);
window.partout = { S, E, M, Q, get W() { return W; }, get car() { return car; }, get traffic() { return traffic; }, get people() { return people; }, get monu() { return monu; }, U, sky, go, spawn, act, get fps() { return fps; }, get ready() { return document.body.classList.contains('on'); }, get frame() { return frame; }, street };
if (leger) $('ver').textContent += ` · affichage allégé : le téléphone a coupé la page ${partie.coupures} fois ces derniers jours`; if (!rep) retour();
requestAnimationFrame(loop); go(S.place, !!rep || Pq.has('drive'), rep);
