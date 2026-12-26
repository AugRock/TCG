// Rendu : ciel physique, soleil à sa vraie position, ombres, météo, post-traitement.
import * as THREE from '../vendor/three.js';
import { U } from './materials.js';
import { clamp, lerp, smooth } from './geo.js';

const R = Math.PI / 180;
// Position du soleil (azimut depuis le nord, hauteur), en radians
export function sunPos(date, lat, lon) {
  const d = date / 864e5 + 2440587.5 - 2451545, g = (357.529 + .98560028 * d) * R, q = 280.459 + .98564736 * d, L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * R, e = 23.439 * R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), de = Math.asin(Math.sin(e) * Math.sin(L)), H = ((280.46061837 + 360.98564737 * d + lon) % 360) * R - ra, f = lat * R;
  const alt = Math.asin(Math.sin(f) * Math.sin(de) + Math.cos(f) * Math.cos(de) * Math.cos(H)), az = Math.atan2(-Math.sin(H), Math.tan(de) * Math.cos(f) - Math.sin(f) * Math.cos(H));
  return { alt, az };
}
const ramp = (t, v) => { if (v <= t[0][0]) return t[0][1].slice(); for (let i = 1; i < t.length; i++) if (v <= t[i][0]) { const k = (v - t[i - 1][0]) / (t[i][0] - t[i - 1][0]); return t[i][1].map((x, j) => lerp(t[i - 1][1][j], x, k)); } return t[t.length - 1][1].slice(); };
const HAZE = [[-14, [.03, .027, .032]], [-7, [.045, .052, .085]], [-2, [.17, .18, .25]], [1, [.42, .36, .36]], [5, [.56, .55, .58]], [14, [.56, .65, .76]], [35, [.55, .69, .87]], [90, [.55, .72, .93]]];
const SUNC = [[-1, [1, .35, .12]], [2, [1, .5, .22]], [7, [1, .7, .43]], [15, [1, .84, .64]], [30, [1, .93, .82]], [60, [1, .97, .91]]];

export class Engine {
  constructor(canvas, q) {
    this.q = q; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true, stencil: false });
    r.shadowMap.enabled = q.shadow > 0; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.info.autoReset = false;
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2(0xffffff, 1e-5); this.cam = new THREE.PerspectiveCamera(62, 1, .12, 60000);
    this.sky = new THREE.Sky(); this.sky.scale.setScalar(40000); this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.scene.add(this.sky);
    const glow = k => k.material.onBeforeCompile = sh => { sh.uniforms.uGlow = U.uGlow; sh.fragmentShader = 'uniform vec3 uGlow;\n' + sh.fragmentShader.replace('gl_FragColor = vec4(', 'texColor = min( texColor, vec3( 40. ) ) + uGlow * ( .35 + .65 * exp( -max( normalize( vWorldPosition - cameraPosition ).y, 0. ) * 4.5 ) );\ngl_FragColor = vec4('); }; glow(this.sky); this.env = new THREE.Scene(); this.sky2 = new THREE.Sky(); this.sky2.scale.setScalar(1000); this.sky2.material.fragmentShader = this.sky2.material.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( mix( vec3( dot( texColor, vec3( .3, .55, .15 ) ) ) * vec3( 1.03, 1., .96 ), texColor, .42 ), 1.0 );'); glow(this.sky2); this.env.add(this.sky2); this.floor = new THREE.Mesh(new THREE.CircleGeometry(900, 24).rotateX(-Math.PI / 2).translate(0, -14, 0), new THREE.MeshBasicMaterial()); this.env.add(this.floor); this.pm = new THREE.PMREMGenerator(r);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = q.shadow > 0; const s = this.sun.shadow; s.mapSize.set(q.shadow || 512, q.shadow || 512); this.half = q.shadowR; Object.assign(s.camera, { left: -this.half, right: this.half, top: this.half, bottom: -this.half, near: 1, far: 900 }); s.bias = -.0004; s.normalBias = .06; s.radius = 1.6; this.scene.add(this.sun, this.sun.target);
    this.fill = new THREE.HemisphereLight(0xffffff, 0x777777, 0); this.scene.add(this.fill); this.stars(); this.rain();
    this.wx = { cloud: .3, rain: 0, snow: 0, fog: 0 }; this.dir = new THREE.Vector3(0, 1, 0); this.lastEnv = null;
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: q.msaa, depthBuffer: true }); rt.depthTexture = null;
    this.comp = new THREE.EffectComposer(r, rt); this.comp.addPass(new THREE.RenderPass(this.scene, this.cam)); this.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(4, 4), .16, .6, 2.6); if (q.bloom) this.comp.addPass(this.bloom); this.comp.addPass(new THREE.OutputPass());
    this.grade = new THREE.ShaderPass({ uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uV: { value: 1 } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 v;uniform sampler2D tDiffuse;uniform float uT,uV;void main(){vec3 c=texture2D(tDiffuse,v).rgb;float l=dot(c,vec3(.3,.59,.11));c=mix(vec3(l),c,1.08);c=mix(c,c*c*(3.-2.*c),.22);vec2 p=v-.5;c*=1.-dot(p,p)*.42*uV;float n=fract(sin(dot(v*vec2(1920.,1080.)+uT,vec2(12.9898,78.233)))*43758.5453);c+=(n-.5)*.012;gl_FragColor=vec4(c,1.);}' }); this.comp.addPass(this.grade);
    this.resize();
  }
  resize() { const w = innerWidth, h = innerHeight, p = Math.min(devicePixelRatio || 1, this.q.dpr) * (this.scale || 1); this.r.setPixelRatio(p); this.r.setSize(w, h, false); this.comp.setPixelRatio(p); this.comp.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  stars() { const n = 1800, p = new Float32Array(n * 3), c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const u = Math.random() * 2 - 1, a = Math.random() * 6.283, s = Math.sqrt(1 - u * u); p.set([Math.cos(a) * s * 9000, Math.abs(u) * 9000, Math.sin(a) * s * 9000], i * 3); const b = Math.random() ** 4 * 1.5 + .1; c.set([b, b, b * 1.1], i * 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); this.star = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.2, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); this.star.frustumCulled = false; this.star.renderOrder = -9; this.scene.add(this.star); }
  rain() {
    const n = 5200, p = new Float32Array(n * 6), k = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const a = Math.random() * 40, b = Math.random() * 24, c = Math.random() * 40; p.set([a, b, c, a, b, c], i * 6); k[i * 2 + 1] = 1; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(k, 1));
    this.drops = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, c: { value: new THREE.Vector3() }, v: { value: new THREE.Vector3() }, a: { value: 0 }, s: { value: 0 }, col: { value: new THREE.Color() } }, vertexShader: 'attribute float e;uniform float t,s;uniform vec3 c,v;varying float f;void main(){vec3 sp=vec3(1.2,mix(17.,1.6,s),.5);vec3 q=position-vec3(-1.,1.,0.)*sp*t;if(s>.5)q.xz+=sin(t*1.3+position.yx*3.)*.5;q=mod(q-c+vec3(20.,8.,20.),vec3(40.,24.,40.))+c-vec3(20.,8.,20.);q+=e*(s>.5?vec3(.0,.05,.02):vec3(-.03,.42,0.)+v*.012);f=e;gl_Position=projectionMatrix*viewMatrix*vec4(q,1.);}', fragmentShader: 'uniform float a;uniform vec3 col;varying float f;void main(){gl_FragColor=vec4(col,a);}' })); this.drops.frustumCulled = false; this.drops.visible = false; this.drops.renderOrder = 5; this.scene.add(this.drops);
  }
  setSky(date, lat, lon, wx) {
    Object.assign(this.wx, wx); const w = this.wx, { alt, az } = sunPos(date, lat, lon), d = alt / R; this.alt = d; this.az = az; this.dir.set(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt));
    const ov = smooth(.55, 1, w.cloud), night = 1 - smooth(-6, 3, d), day = smooth(-7, 8, d), hz = ramp(HAZE, d), g = (hz[0] + hz[1] + hz[2]) / 3, k = ov * .8; const hc = hz.map(x => lerp(x, g * .82, k));
    for (const s of [this.sky, this.sky2]) { const u = s.material.uniforms; u.sunPosition.value.copy(this.dir); u.rayleigh.value = lerp(1.1, 2.2, 1 - smooth(0, 18, d)) * (1 - ov * .5); u.mieCoefficient.value = lerp(.0035, .012, ov); u.mieDirectionalG.value = .8; u.cloudCoverage.value = lerp(.12, .92, w.cloud); u.cloudDensity.value = lerp(.35, .85, w.cloud); u.cloudElevation.value = .5; }
    this.sky2.material.uniforms.showSunDisc.value = 0; U.uFogCol.value.setRGB(...hc); const sc = ramp(SUNC, d); U.uFogSun.value.setRGB(...hc.map((x, i) => x + sc[i] * .45 * day * (1 - ov) * smooth(40, 4, d) + .0)); U.uFog.value = lerp(.00013, .00042, ov) + w.fog * .009 + w.rain * .00045 + w.snow * .0011;
    const sunI = smooth(-1, 12, d) * lerp(3.6, .22, ov); if (d > -2) { this.sun.color.setRGB(...sc); this.sun.intensity = sunI; this.ld = this.dir; } else { this.sun.color.setRGB(.55, .66, 1); this.sun.intensity = .055 * (1 - ov * .8); this.ld = new THREE.Vector3(.4, .8, .35).normalize(); }
    this.skyI = lerp(.02, 1, day) * lerp(1, .8, ov); this.fill.color.setRGB(.55, .62, .85); this.fill.groundColor.setRGB(.3, .24, .18); this.fill.intensity = .3 * night; this.star.material.opacity = smooth(-5, -12, d) * (1 - w.cloud); this.star.visible = this.star.material.opacity > .02;
    U.uNight.value = clamp(night + ov * smooth(12, 0, d) * .4, 0, 1); U.uSkyA.value = day; U.uWet.value = clamp(w.rain * 1.6 + (w.snow > 0 ? .25 : 0), 0, 1); U.uSnow.value = w.ground || 0; this.drops.visible = w.rain + w.snow > .02; const du = this.drops.material.uniforms; du.s.value = w.snow > w.rain ? 1 : 0; du.a.value = w.snow > w.rain ? .75 : lerp(.12, .3, clamp(w.rain, 0, 1)); du.col.value.setRGB(...hc.map(x => x * 1.15 + .05));
    U.uGlow.value.setRGB(.042, .034, .034).multiplyScalar(night * (1 + ov * 1.3)); this.r.toneMappingExposure = lerp(1.12, .78, smooth(-4, 10, d)); this.bloom.strength = lerp(.13, .3, night); this.star.material.needsUpdate = false;
    const key = `${d.toFixed(0)}|${(az * 20).toFixed(0)}|${w.cloud.toFixed(1)}|${w.snow > 0}`; if (key !== this.lastEnv) { this.lastEnv = key; this.floor.material.color.setRGB(...hc.map((x, i) => x * [.3, .29, .27][i] + sunI * .035 * sc[i] + night * [.075, .052, .03][i])); this.rt?.dispose(); this.rt = this.pm.fromScene(this.env, .015, .1, 2000); this.scene.environment = this.rt.texture; this.scene.environmentIntensity = lerp(1.15, .95, day); }
  }
  frame(t, dt, focus, vel) {
    if (!this.ld) return; // l'heure et la météo du lieu ne sont pas encore connues
    const c = this.cam; U.uTime.value = t; this.sky.position.copy(c.position); this.sky.material.uniforms.time.value = t; this.star.position.copy(c.position); U.uSunV.value.copy(this.dir).transformDirection(c.matrixWorldInverse); const u = this.drops.material.uniforms; u.t.value = t; u.c.value.copy(c.position); u.v.value.copy(vel);
    // carte d'ombre recentrée devant la voiture, calée sur ses texels (sinon les ombres tremblent)
    const f = new THREE.Vector3(); c.getWorldDirection(f); f.y = 0; f.normalize(); const P = focus.clone().addScaledVector(f, this.half * .55), s = this.half * 2 / this.sun.shadow.mapSize.x, m = new THREE.Matrix4().lookAt(this.ld, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)), inv = m.clone().invert(); P.applyMatrix4(inv); P.x = Math.round(P.x / s) * s; P.y = Math.round(P.y / s) * s; P.applyMatrix4(m); this.sun.target.position.copy(P); this.sun.position.copy(P).addScaledVector(this.ld, 450); this.sun.target.updateMatrixWorld();
    this.grade.uniforms.uT.value = t % 10; this.r.info.reset(); this.comp.render(dt);
  }
}
