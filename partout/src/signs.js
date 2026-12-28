// Enseignes des vrais commerces et plaques de rue, dessinées dans un atlas de texture par morceau de ville.
import * as THREE from '../vendor/three.js';
import { hash, rend } from './geo.js';
import { plain } from './materials.js';
import { rgb } from './buildings.js';

const FONTS = ['600 34px "Helvetica Neue",Arial,sans-serif', '700 34px Georgia,serif', '800 32px "Arial Narrow",Arial,sans-serif', '500 36px Futura,"Century Gothic",Verdana,sans-serif', 'italic 700 35px Georgia,serif'];
const THEME = [[/pharm/, ['#0c7a3f', '#ffffff']], [/bank|insurance/, ['#17407d', '#ffffff']], [/bak|patis/, ['#5b3218', '#f6dfb0']], [/hotel/, ['#1d1d22', '#e6c67a']], [/florist/, ['#2f5d36', '#f7f0df']], [/super|grocer|market/, ['#b3261c', '#ffffff']], [/tobacco/, ['#a81f22', '#ffffff']], [/hair|beauty|nail|barber|salon/, ['#f2efe9', '#26262a']], [/butcher/, ['#7d1a1c', '#ffffff']], [/book/, ['#22384c', '#f2ead8']]];
const ANY = [['#1c1c1f', '#f4f1ea'], ['#22392f', '#f0e6c8'], ['#f1eee6', '#1e1e22'], ['#6a1c20', '#f5ead2'], ['#1f3350', '#ffffff'], ['#c9502a', '#ffffff'], ['#e9dfc8', '#4a2c1c'], ['#35404a', '#ffffff'], ['#0f5a5c', '#ffffff']];
const PLATE = { FR: ['#17407f', '#ffffff', '#1f6b3c'], US: ['#136b43', '#ffffff', '#ffffff'], CA: ['#136b43', '#ffffff', '#ffffff'], GB: ['#f4f4f0', '#15151a', '#15151a'], IE: ['#17407f', '#fff', '#fff'], DE: ['#f4f4f0', '#15151a', '#15151a'], NL: ['#1d4a94', '#fff', '#fff'], IT: ['#f2efe6', '#1c1c20', '#555'], ES: ['#1f3f7d', '#fff', '#fff'], JP: ['#1d4a94', '#fff', '#fff'], '': ['#1b4a86', '#fff', '#fff'] };

export function signAtlas(G, d, net = 1) { // net : finesse des lettres (réduite sur téléphone)
  const W = 2048, rows = [], cv = document.createElement('canvas'), g = cv.getContext('2d'), it = []; let x = 0, y = 0;
  for (const s of d.signs) { const h = 60, w = Math.min(512, Math.max(90, Math.round(h * s.w / s.h))); if (x + w + 4 > W) { x = 0; y += h + 4; } if (y + h > 2048) break; it.push([s, x, y, w, h]); x += w + 4; }
  if (!it.length) return null; const H = Math.ceil((y + 64) / 8) * 8; cv.width = Math.round(W * net); cv.height = Math.round(H * net); g.scale(cv.width / W, cv.height / H); const P = [], N = [], T = [], I = [], E = [], poles = [], items = [];
  for (const [s, X, Y, w, h] of it) {
    const sd = hash(s.t.length * 31 + s.t.charCodeAt(0), s.t.charCodeAt(s.t.length - 1), s.t.charCodeAt(1) || 0), pl = s.k === 1; let [bg, fg, bd] = pl ? PLATE[s.c] || PLATE[''] : THEME.find(t => t[0].test(s.c))?.[1] || ANY[Math.floor(sd * ANY.length)];
    g.fillStyle = bg; g.fillRect(X, Y, w, h); if (pl) { g.strokeStyle = bd; g.lineWidth = 5; g.strokeRect(X + 2.5, Y + 2.5, w - 5, h - 5); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = pl ? '700 30px "Arial Narrow",Arial,sans-serif' : FONTS[Math.floor(sd * 7919 % 1 * FONTS.length)]; const t = !pl && sd > .45 ? s.t.toUpperCase() : s.t, tw = g.measureText(t).width, k = Math.min(1.15, (w - 18) / tw); g.save(); g.translate(X + w / 2, Y + h / 2 + 1); g.scale(k, Math.min(1.1, Math.max(k, .72))); g.fillText(t, 0, 0); g.restore();
    const quad = sg => { const nx = s.nx * sg, nz = s.nz * sg, rx = nz, rz = -nx, b = P.length / 3, cx = s.x - d.ox + nx * .03, cz = s.z - d.oz + nz * .03; for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(cx + rx * s.w / 2 * a, s.y + s.h / 2 * c, cz + rz * s.w / 2 * a); N.push(nx, 0, nz); T.push((X + (a + 1) / 2 * w) / W, 1 - (Y + (1 - c) / 2 * h) / H); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
    items.push({ x: s.x, y: s.y, z: s.z, w: s.w, h: s.h, k: s.k, c: rgb(bg) }); quad(1); if (pl) { quad(-1); poles.push(s); }
  }
  const tex = rend(new THREE.CanvasTexture(cv)); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; const m = plain({ map: tex, roughness: .55, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .0 }, 'sign'), ge = new THREE.BufferGeometry();
  const ob = m.onBeforeCompile; m.onBeforeCompile = (sh, r) => { ob(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance=diffuseColor.rgb*uNight*.9;'); };
  ge.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); ge.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); ge.setIndex(I);
  const h = new THREE.Mesh(ge, m); h.userData.own = true; h.receiveShadow = true; G.add(h);
  if (poles.length) { const pg = signAtlas.pole ??= new THREE.CylinderGeometry(.03, .035, 3, 6).translate(0, 1.5, 0), pm = signAtlas.mat ??= plain({ color: 0x7d8286, roughness: .5, metalness: .4 }, 'pole'), im = new THREE.InstancedMesh(pg, pm, poles.length), mt = new THREE.Matrix4(); poles.forEach((s, i) => im.setMatrixAt(i, mt.makeTranslation(s.x - d.ox, s.y - 2.75, s.z - d.oz))); im.castShadow = true; G.add(im); }
  h.userData.items = items; return h;
}
