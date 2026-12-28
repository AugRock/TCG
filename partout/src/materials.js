// Matériaux : MeshStandardMaterial enrichis. Une seule famille d'uniformes partagés (heure, météo, brume).
import * as THREE from '../vendor/three.js';
import { facadeTextures, noiseTex, BAY } from './textures.js';
import { WIN } from './facadegeo.js';

export const U = {
  uTime: { value: 0 }, uNight: { value: 0 }, uWet: { value: 0 }, uSnow: { value: 0 }, uSnowL: { value: 9e3 }, uFog: { value: 0.00022 }, uFogCol: { value: new THREE.Color(.6, .7, .8) }, uFogSun: { value: new THREE.Color(1, .85, .6) },
  uSunV: { value: new THREE.Vector3(0, 1, 0) }, uLampC: { value: new THREE.Color(1, .72, .42) }, uNoise: { value: null }, uLit: { value: .5 }, uSkyA: { value: 1 }, uSeason: { value: 0 }, uGlow: { value: new THREE.Color(0, 0, 0) },
};
const HEAD = `uniform float uTime,uNight,uWet,uSnow,uSnowL,uFog,uLit,uSkyA,uSeason;uniform vec3 uFogCol,uFogSun,uSunV,uLampC;uniform sampler2D uNoise;
float h21(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}`;
const FOG = `{float fd=length(vViewPosition);float ff=1.-exp(-fd*uFog-pow(fd*uFog*.55,2.));float sd=max(dot(normalize(-vViewPosition),uSunV),0.);gl_FragColor.rgb=mix(gl_FragColor.rgb,mix(uFogCol,uFogSun,pow(sd,6.)*.65),ff);}`;

// Ajoute des morceaux de shader à un matériau standard
export function patch(mat, o = {}) {
  mat.opt = o;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, o.uniforms || {});
    sh.vertexShader = (o.vhead || '') + '\n' + sh.vertexShader; let v = sh.vertexShader, f = HEAD + (o.fhead || '') + '\n' + sh.fragmentShader;
    if (o.vhead) v = 'uniform float uTime,uSeason;\n' + v;
    for (const [k, c] of Object.entries(o.v || {})) v = v.replace(`#include <${k}>`, `#include <${k}>\n${c}`);
    for (const [k, c] of Object.entries(o.f || {})) f = f.replace(`#include <${k}>`, c.includes('@@') ? c.replace('@@', `#include <${k}>`) : `#include <${k}>\n${c}`);
    f = f.replace('#include <fog_fragment>', FOG); sh.vertexShader = v; sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => o.key || mat.type; return mat;
}
export const plain = (p, key = 'plain') => patch(new THREE.MeshStandardMaterial(p), { key: key + (p.vertexColors ? 'v' : '') + (p.map ? 'm' : '') + (p.transparent ? 't' : '') });
// carrosserie teintée par instance ; vitres, pneus et feux gardent leur couleur
export const carMaterial = () => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .1, flatShading: true }), { key: 'car', v: { color_vertex: '#if defined(USE_INSTANCING_COLOR)&&defined(USE_COLOR)\nif(color.r<.86)vColor.rgb=color;\n#endif' } });
// uniformes propres à chaque morceau de ville (masque du sol)
// (three.js ne renvoie pas ces valeurs entre deux objets de même matériau : chaque morceau a donc sa copie, le programme GPU reste partagé)
export const chunkMat = (m, uniforms) => patch(m.clone(), { ...m.opt, uniforms: { ...m.opt.uniforms, ...uniforms } });
// petites vagues, les mêmes pour l'eau proche et lointaine
const ONDE = k => `{vec2 p=vW.xz;float t=uTime;vec2 a=texture2D(uNoise,p*.031+t*.008).rg+texture2D(uNoise,p*.017-t*.006).gb-1.;vec2 b=texture2D(uNoise,p*.13+vec2(t*.03,-t*.02)).rg-.5;float k=1./(1.+length(vViewPosition)*.006);vec3 Nw=normalize(vec3((a.x*.16+b.x*.13)*k,1.,(a.y*.16+b.y*.13)*k));normal=normalize(mix(normal,(viewMatrix*vec4(Nw,0.)).xyz,${k}));}`;
const chunkU = () => ({ uMask: { value: null }, uBox: { value: new THREE.Vector4() } });
const WP = { vhead: 'varying vec3 vW;\n', v: { worldpos_vertex: '#if !defined(USE_ENVMAP)&&!defined(DISTANCE)&&!defined(USE_SHADOWMAP)\nvec4 worldPosition=modelMatrix*vec4(transformed,1.);\n#endif\nvW=(modelMatrix*vec4(transformed,1.)).xyz;' } };

// Sols : une couleur franche par matière (même ordre que K dans roads.js)
const SOL = ['#75736f', '#d2c2a4', '#c0b6a3', '#9b9185', '#bca885', '#86a552', '#d9d2c2', '#f4f1e8', '#8d949b', '#bfb8a8', '#bdac8c', '#e6b53a', '#aca08a'].map(h => new THREE.Color(h)); // .Color convertit en lumière linéaire
const V3 = c => `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`;
// Facettes : pavage de triangles, chacun légèrement plus clair ou plus foncé que ses voisins
const FACET = 'float facet(vec2 p,float s){p/=s;vec2 q=p+(p.x+p.y)*.366;q+=.22*sin(q.yx*1.7);vec2 i=floor(q),f=q-i;return h21(i+step(f.x,f.y)*.371);}';
// Vitre : aplat sombre, reflet en biais, lumière chaude derrière à la nuit tombée
// couleur de la photo aérienne remise dans des tons de dessin ; hors des villes, un gris neutre au bord des routes est de l'herbe vue d'avion
const TEINTE = 'vec3 teinte(vec3 c,float ph,float herbe){float l=dot(c,vec3(.3,.59,.11));if(ph>.5){float gn=(c.g-max(c.r,c.b))/max(l,.01),sat=(max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b)))/max(l,.01),ne=herbe*(1.-smoothstep(.32,.7,sat))*smoothstep(.02,.05,l)*(1.-smoothstep(.42,.6,l))*step(c.r,c.g*1.22);c.g=mix(min(c.g,c.r*1.01),c.g,smoothstep(.0,.10,gn));c.b=min(c.b,dot(c.rg,vec2(.5))*.94);l=dot(c,vec3(.3,.59,.11));c=max(mix(vec3(l),c,1.7),vec3(0.));float l2=max(dot(c,vec3(.3,.59,.11)),.004),t=clamp(.055+pow(l,.72)*.62,.06,.46);c*=t/l2;float g=smoothstep(.14,.34,gn);c=mix(c,vec3(.27,.40,.105)*(t/.32),g*.55);c=mix(c,vec3(.245,.345,.10)*(.45+.55*t/.32),ne*(1.-g)*.8);}return c;}';
const VITRE = `void vitre(vec2 f,float r,float shop,float far,out vec3 c,out vec3 li){float dg=f.y*.8+f.x*.55;float st=smoothstep(.0,.015,dg-.52-r*.3)*smoothstep(.0,.015,.72+r*.3-dg);c=mix(vec3(.030,.052,.078),vec3(.085,.135,.185),f.y);c+=vec3(.10,.125,.14)*st*(1.-far);
  float on=shop>.5?step(.12,fract(r*7.7)):step(fract(r*13.3),uLit*.8);vec3 warm=mix(vec3(1.,.60,.26),vec3(1.,.82,.55),fract(r*5.1));li=warm*on*uNight*(shop>.5?1.25:.75)*(.55+.45*(1.-f.y));
  if(shop>.5){float n=floor(3.+fract(r*3.3)*4.),x=f.x*n,h=.18+.34*h21(vec2(floor(x),r*91.));float it=step(f.y,h)*step(.16,fract(x))*step(fract(x),.84);vec3 g=.5+.5*cos(6.283*(h21(vec2(floor(x)+3.,r*57.))+vec3(0.,.33,.67)));c=mix(c+vec3(.05,.045,.035),mix(vec3(.45,.40,.33),g,.35)*.42,it);li=mix(li,li*(.4+g*.8),it);}}`;

// Matières des murs, dessinées à grands traits (blocs, briques, planches…) et fondues avec la distance. p : mètres le long du mur, hauteur
const MATIERE = `vec3 matiere(int k,vec2 p,vec3 c){float w=max(fwidth(p.x),fwidth(p.y));float n=texture2D(uNoise,p*.043).g-.5;c*=1.+n*(k==5?.34:.2);if(k<5)return c;
  if(k==5){float m=texture2D(uNoise,p*vec2(.21,.13)).r-.5;return c*(1.+m*.16);}
  if(k==6){float r=floor(p.y/.48);vec2 g=vec2(p.x/1.05+.5*mod(r,2.),p.y/.48),i=floor(g),f=fract(g);float e=min(min(f.x,1.-f.x)*1.05,min(f.y,1.-f.y)*.48),z=1.-smoothstep(.06,.22,w);c*=1.+(h21(i)-.5)*.17*(1.-smoothstep(.15,.5,w));return c*(1.-.26*z*(1.-smoothstep(.010,.024+w,e)));}
  if(k==7||k==15){float r=floor(p.y/.125);vec2 g=vec2(p.x/.36+.5*mod(r,2.),p.y/.125),i=floor(g),f=fract(g);float e=min(min(f.x,1.-f.x)*.36,min(f.y,1.-f.y)*.125),z=1.-smoothstep(.02,.075,w),q=h21(i);c*=1.+(q-.5)*.34*(1.-smoothstep(.04,.2,w))+(step(.9,q)-.1)*-.14*z;c=mix(c,c*1.25+.05,.55*z*(1.-smoothstep(.006,.014+w,e)));if(k==15){float b=abs(fract(p.y/1.15)-.5);c=mix(c,vec3(.80,.75,.64),smoothstep(.43-w,.43,b));}return c;}
  if(k==8){vec2 q=p+.028*sin(p.yx*vec2(7.7,5.1)+vec2(0.,1.3));float r=floor(q.y/.36);vec2 g=vec2(q.x/(.46+.3*h21(vec2(r,3.)))+h21(vec2(r,7.)),q.y/.36),i=floor(g),f=fract(g);float e=min(min(f.x,1.-f.x)*.55,min(f.y,1.-f.y)*.36),z=1.-smoothstep(.05,.18,w),a=h21(i),b=h21(i+9.);c*=1.+((a-.5)*.42+vec3(.05,0.,-.07)*(b-.4)*2.)*(1.-smoothstep(.1,.4,w));return mix(c,c*1.22+.035,.6*z*(1.-smoothstep(.018,.045+w,e)));}
  if(k==9){float f=fract(p.y/.21),z=1.-smoothstep(.03,.14,w);return c*(1.+(h21(vec2(floor(p.y/.21),floor(p.x/3.7)))-.5)*.10*z)*mix(1.,mix(.80,1.05,smoothstep(0.,.35,f)),z);}
  if(k==10){vec2 g=p/vec2(3.1,2.85),f=fract(g);float e=min(min(f.x,1.-f.x)*3.1,min(f.y,1.-f.y)*2.85);c*=1.+(h21(floor(g))-.5)*.08;return c*(1.-.3*(1.-smoothstep(.012,.03+w,e))*(1.-smoothstep(.1,.4,w)));}
  if(k==11){vec2 g=p/.3,f=abs(fract(g)-.5);float z=1.-smoothstep(.03,.13,w),d=length(f),m=max(step(abs(d-.33),.06),step(abs(f.x-f.y),.05)*step(d,.28));return mix(mix(vec3(.80,.83,.83),c,.62),mix(vec3(.84,.86,.86),c*.72,m),z);}
  if(k==12){float f=fract(p.y/.11),z=1.-smoothstep(.02,.075,w);return c*mix(.93,mix(.70,1.08,smoothstep(.05,.7,f)),z);}
  if(k==18){vec2 g=p/vec2(4.6,9.4),f=fract(g);float u=abs(f.x-.5)*4.6,v=f.y*9.4,z=1.-smoothstep(.3,1.2,w),t=clamp((v-4.9)/1.45,0.,1.),l=1.45*sqrt(1.-t*t),o=smoothstep(-w,w,l-u)*step(.55,v)*step(v,6.35);c*=1.+(h21(floor(p/vec2(1.3,.62)))-.5)*.16*z;c=mix(c,c*vec3(.30,.27,.26)*(1.+.5*v/6.),o);c*=mix(1.,1.13,smoothstep(1.86-w,1.9,u));c*=1.-.25*step(7.7,v)*step(v,8.)+.12*step(8.,v);return c;}
  if(k==17){vec2 g=p/vec2(2.7,8.6),i=floor(g),f=fract(g);float u=abs(f.x-.5)*2.7,v=f.y*8.6,z=1.-smoothstep(.25,.9,w),t=clamp((v-4.7)/2.1,0.,1.),l=.66*(1.-t*t)*step(1.1,v),e=l-u,o=smoothstep(-w,w,e)*step(.001,l)*step(v,6.8),b=smoothstep(-.2-w,-.2,e)*step(v,7.1)*step(.8,v);
    c*=1.+(h21(floor(p/vec2(1.05,.48)))-.5)*.10*z;c=mix(c,c*1.12,b*z);float m=step(abs(f.x-.5)*2.7,.05);c=mix(c,mix(vec3(.05,.08,.14),c*.95,m*z),o*mix(.42,.82,z));c*=1.-.20*smoothstep(1.12-w,1.12,u)*step(f.x,.5)*z;c*=1.+.10*smoothstep(1.12-w,1.12,u)*step(.5,f.x);c=mix(c,c*1.14,smoothstep(.42+w,.42,v));return c*(1.-.24*smoothstep(1.,.42,v)*step(.42,v)*z);}
  if(k==13)return c*(1.+(h21(floor(p*5.))-.5)*.3*(1.-smoothstep(.05,.25,w)));
  return c;}`;
const MT = 'const int MT[' + WIN.length + ']=int[' + WIN.length + '](' + WIN.map((t, i) => t ? t.m : i === 10 ? 5 : 0).join(',') + ');const int SHU[' + WIN.length + ']=int[' + WIN.length + '](' + WIN.map(t => t?.shut > .3 ? 1 : 0).join(',') + ');';

export const LEAFV = '{float ph=dot((instanceMatrix*vec4(0.,0.,0.,1.)).xz,vec2(.13,.17)),a=uTime*1.2+ph,k=max(0.,transformed.y-2.)*.012;transformed.x+=sin(a)*k;transformed.z+=cos(a*1.3)*k;}';
// un feuillage qui engloberait la caméra se resserre autour du tronc
const PRES = 'if(abs(aL.x-1.)<.1)transformed.xz*=.62;{float d=distance((modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xz,cameraPosition.xz),r=length(instanceMatrix[0].xyz)*3.;transformed.xz*=mix(1.,smoothstep(r*.55,r*1.35,d),smoothstep(2.4,3.4,transformed.y));}'; // vent

export function makeMaterials(q) {
  U.uNoise.value = noiseTex(); const M = {}, ft = facadeTextures();
  const snowTop = 'smoothstep(uSnowL-160.,uSnowL+160.,vW.y)';

  // sol construit : chaussée, trottoirs, bordures, quais, herbe…
  const groundF = marks => ({
    key: marks ? 'marks' : 'ground', uniforms: { ...chunkU() },
    vhead: 'attribute float aK;varying float vK;\n' + WP.vhead, v: { begin_vertex: 'vK=aK;', ...WP.v },
    fhead: `varying float vK;varying vec3 vW;uniform sampler2D uMask;uniform vec4 uBox;float gR;const vec3 SOL[13]=vec3[13](${SOL.map(V3).join(',')});${FACET}`,
    f: {
      map_fragment: `int k=int(vK+.5);vec3 an=abs(normalize(cross(dFdx(vW),dFdy(vW))));vec2 p=an.y>.6?vW.xz:(an.x>an.z?vW.zy:vW.xy);float cam=length(vViewPosition),nf=1.-smoothstep(60.,240.,cam);
        vec3 c=SOL[k];gR=k==0?.82:.95;float fa=facet(p,k==5?3.2:k==0||k==12?7.:4.)-.5;c*=1.+fa*nf*(k==5?.26:k==0?.09:k==7||k==11?0.:.07);if(k==5)c=mix(c,c*vec3(1.25,.98,.62),uSeason*.45);
        if((k==1||k==2||k==3||k==10)&&an.y>.6){float s=k==3?.45:k==1?.8:k==2?.9:1.2;vec2 g=p/s;g.x+=mod(floor(g.y),2.)*.5;vec2 e=abs(fract(g)-.5),w=fwidth(g);float ln=max(smoothstep(.5-.022/s-w.x*1.2,.5-.012/s,e.x),smoothstep(.5-.022/s-w.y*1.2,.5-.012/s,e.y))*(1.-smoothstep(14.,46.,cam));c*=1.-ln*.16;c*=1.+(h21(floor(g))-.5)*.10*(1.-smoothstep(20.,70.,cam));}
        vec2 mu=(vW.xz-uBox.xy)*uBox.z;vec4 mk=texture2D(uMask,mu);float ao=1.-mk.b*.6;c*=mix(1.,ao,.5);
        c*=mix(1.,.62,uWet);gR=mix(gR,k==0?.16:.4,uWet);float mac=texture2D(uNoise,p*.011).g,sL=max(uSnow,smoothstep(uSnowL-160.,uSnowL+160.,vW.y+mac*120.-60.)*(k==0?.35:.95)),sn=sL*step(.5,facet(p,k==0?.9:2.6)*.5+sL*.62+(k==0||k==7?-.34:0.))*step(.6,an.y);c=mix(c,vec3(.80,.85,.91),sn);
        diffuseColor.rgb=c;`,
      roughnessmap_fragment: 'roughnessFactor=gR;', metalnessmap_fragment: 'metalnessFactor=k==8?.6:0.;',
      emissivemap_fragment: 'totalEmissiveRadiance+=diffuseColor.rgb*uLampC*mk.g*uNight*1.5;',
      aomap_fragment: 'reflectedLight.indirectDiffuse*=ao;reflectedLight.indirectSpecular*=mix(1.,ao,.7);',
    },
  });
  M.ground = patch(new THREE.MeshStandardMaterial(), groundF(false));
  M.marks = patch(new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), groundF(true));

  // terrain : une couleur par triangle, relevée sur la photo aérienne puis remise dans des tons de dessin
  M.terrain = () => patch(new THREE.MeshStandardMaterial({ flatShading: true }), {
    key: 'terrain', uniforms: { uCol: { value: null }, uWat: { value: null }, uCity: { value: 0 }, uOrtho: { value: 0 }, uLod: { value: 3.5 }, uFin: { value: 0 }, uVert: { value: 0 }, ...chunkU() },
    vhead: `uniform sampler2D uCol;uniform float uOrtho,uLod,uVert;flat varying vec3 vT;varying vec2 vU;${TEINTE}\n` + WP.vhead,
    v: { begin_vertex: `vU=uv;vT=teinte(textureLod(uCol,uv,uLod).rgb,uOrtho,uVert*(1.-smoothstep(1300.,1900.,(modelMatrix*vec4(position,1.)).y)));`, ...WP.v },
    fhead: `flat varying vec3 vT;varying vec2 vU;varying vec3 vW;uniform sampler2D uWat,uMask,uCol;uniform vec4 uBox;uniform float uCity,uOrtho,uLod,uFin,uVert;float gR,gW;vec4 mk;${FACET}${TEINTE}
      vec2 coeur(vec2 p,float s){p/=s;vec2 q=p+(p.x+p.y)*.366;q+=.22*sin(q.yx*1.7);vec2 i=floor(q),f=q-i;q=i+(f.x<f.y?vec2(.333,.667):vec2(.667,.333));q-=.22*sin(q.yx*1.7);return (q-(q.x+q.y)*.2113)*s;}`,
    f: {
      map_fragment: `vec3 c=vT;gW=smoothstep(.35,.65,texture2D(uWat,vU).r);mk=vec4(0.);float cam=length(vViewPosition);if(uCity>.5){mk=texture2D(uMask,(vW.xz-uBox.xy)*uBox.z);gW=0.;if(uFin>.5)c=teinte(textureLod(uCol,clamp((coeur(vW.xz,9.)-uBox.xy)*uBox.z,0.,1.),uLod).rgb,uOrtho,uVert*(1.-smoothstep(1300.,1900.,vW.y)));}
        float nr=1.-smoothstep(40.,260.,cam),gr=smoothstep(.0,.03,c.g-max(c.r,c.b)*.97);c*=1.+(facet(vW.xz,3.4)-.5)*.17*nr;if(uCity>.5)c=mix(c,vec3(.36,.325,.265)*(.94+.12*facet(vW.xz,4.)),clamp(mk.a*1.5-gr*.35,0.,1.)*.92);
        gR=1.;c*=1.-mk.b*.4;c=mix(c,vec3(.0203,.0762,.0976),gW);gR=mix(gR,.16,gW);c*=mix(1.,.72,uWet*(1.-gW));vec3 fn=normalize(cross(dFdx(vW),dFdy(vW)));float mac=texture2D(uNoise,vW.xz*.013).r,sl=max(uSnow,smoothstep(uSnowL-200.,uSnowL+200.,vW.y+mac*160.-80.)*mix(.3,1.,smoothstep(.55,.85,abs(fn.y)+.12)));c=mix(c,vec3(.80,.85,.91),step(.42,sl*.8+facet(vW.xz,4.6)*.25)*step(.05,sl)*(1.-gW));diffuseColor.rgb=c;`,
      roughnessmap_fragment: 'roughnessFactor=gR;', normal_fragment_maps: ONDE('gW'),
      emissivemap_fragment: 'totalEmissiveRadiance+=diffuseColor.rgb*uLampC*(uCity>.5?mk.g*1.5:0.)*uNight;',
      aomap_fragment: 'reflectedLight.indirectDiffuse*=1.-mk.b*.6;reflectedLight.directSpecular=mix(reflectedLight.directSpecular,min(reflectedLight.directSpecular*.25,vec3(.8)),gW);reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,reflectedLight.indirectSpecular*.7/(1.+reflectedLight.indirectSpecular*1.5),gW);',
    },
  });

  // façades vues de loin : aplats dessinés par style ; de près, la façade en volumes prend le relais (aP.x = 1 : mur uni)
  const NL = 'const float BAY[' + BAY.length + ']=float[' + BAY.length + '](' + BAY.map(b => b.toFixed(2)).join(',') + ');';
  M.wall = patch(new THREE.MeshStandardMaterial(), {
    key: 'wall', uniforms: { uFC: { value: ft.color }, uFM: { value: ft.mask }, ...chunkU() },
    vhead: 'attribute vec4 aP;flat varying vec4 vP;attribute vec4 aW;attribute vec4 aC;flat varying vec4 vA;flat varying vec4 vC;varying vec2 vU;varying vec3 vN2;\n' + WP.vhead, v: { begin_vertex: 'vP=aP;vA=aW;vC=aC;vU=uv;vN2=normal;if(aP.x>.5)transformed-=normal*.6;', ...WP.v },
    fhead: `precision highp sampler2DArray;flat varying vec4 vP;flat varying vec4 vA;flat varying vec4 vC;varying vec2 vU;varying vec3 vN2;varying vec3 vW;uniform sampler2DArray uFC,uFM;uniform sampler2D uMask;uniform vec4 uBox;float gl;vec3 inter;float gR;vec3 lampW;${NL}${MT}${MATIERE}${VITRE}`,
    f: {
      map_fragment: `int st=int(mod(vA.w,32.)+.5);float gt=floor(vA.w/32.);float L=vA.x,H=vA.y,F=vA.z,sd=vC.a*255.;float bw0=BAY[st];float n=max(1.,floor(L/bw0+.5));float bw=L/n,fh=H/F;
        vec2 q=vec2(vU.x/bw,vU.y/fh);vec2 id=floor(q),f=q-id;vec2 gx=dFdx(q),gy=dFdy(q);bool dorm=gt==3.&&st==13;bool near_=vP.x>.5;
        bool blank=near_||!dorm&&(st==10||st==13||id.y<0.||id.y>=F||L<bw0*.52);float r1=h21(id+sd*.37),r2=h21(id.yx*1.7+sd);
        float lay=float(st*4);if(dorm){lay=float(${WIN.length * 4}+4);f=vec2(vU.x/L,vU.y/H);gx=dFdx(f);gy=dFdy(f);}else if(blank)lay=40.;else if(id.y<.5&&gt==1.)lay=float(${WIN.length * 4})+floor(h21(vec2(floor(sd),floor(id.x*.34)))*3.999);else if(id.y<.5&&gt==0.)lay+=(st==7?(r1<.3?3.:0.):(floor(h21(vec2(sd,3.))*n)==id.x?3.:2.));else{float alt=SHU[st]==1?step(h21(vec2(sd,4.)),.5):st==0?0.:step(.68,r1);lay+=alt;}
        vec4 cA=textureGrad(uFC,vec3(f,lay),gx,gy),mA=textureGrad(uFM,vec3(f,lay),gx,gy);vec3 wc=pow(near_?vP.yzw*.55:vC.rgb,vec3(2.2));if(st!=13&&!dorm)wc=matiere(st==10&&gt>2.?gt>4.?18:gt>3.?17:6:st==18&&wc.r>wc.g*1.7?7:MT[st],vU,wc);vec3 c=blank?wc:cA.rgb*mix(vec3(1.),wc,mA.b);if(mA.g>.5&&!blank)c=cA.rgb*pow(.55+.45*cos(6.283*(h21(vec2(sd,2.))*.6+vec3(.05,.16,.27))),vec3(1.6));
        gl=blank?0.:mA.r;float cam=length(vViewPosition);c*=mix(.80,1.,smoothstep(-.2,2.6,vU.y));c*=1.+(h21(vec2(sd,id.y))-.5)*.03;
        gR=.92;vec3 V=normalize(vW-cameraPosition),N=normalize(vN2);inter=vec3(0.);if(gl>.05){vec3 gc,li;bool sh=gt==1.&&id.y<.5;vitre(f,r1,sh?1.:0.,1.,gc,li);if(st==5)gc=mix(gc,wc*.9,.55);c=mix(c,gc,gl);inter=li*gl*(st==5?.6:1.);gR=mix(gR,.16,gl);}
        vec2 mu=((vW+N*2.2).xz-uBox.xy)*uBox.z;float lm=texture2D(uMask,clamp(mu,0.,1.)).g;lampW=uLampC*lm*uNight*(smoothstep(12.,2.5,vU.y)*1.1+.1)+uLampC*.018*uNight;c*=mix(1.,.78,uWet*(1.-gl));diffuseColor.rgb=c;`,
      roughnessmap_fragment: 'roughnessFactor=gR;', metalnessmap_fragment: 'metalnessFactor=gl*(st==5?.6:.25);',
      emissivemap_fragment: 'totalEmissiveRadiance+=inter+diffuseColor.rgb*lampW*(1.-gl);',
      aomap_fragment: 'float wao=mix(.62,1.,smoothstep(0.,6.,vU.y));reflectedLight.indirectDiffuse*=wao;reflectedLight.indirectSpecular*=mix(.35,1.,smoothstep(-.12,.25,reflect(V,N).y+vU.y*.012));',
    },
  });
  // façades proches en volumes : couleur par sommet ; aK = matière, hasard, position dans la vitre ; color.a = hauteur au-dessus du sol
  M.fac = patch(new THREE.MeshStandardMaterial(), {
    key: 'fac', vhead: 'attribute vec4 color;attribute vec4 aK;varying vec4 vC;varying vec4 vK;varying vec3 vN2;\n' + WP.vhead, v: { begin_vertex: 'vC=color;vK=aK;vN2=normal;', ...WP.v },
    fhead: `varying vec4 vC;varying vec4 vK;varying vec3 vN2;varying vec3 vW;float gl,gR,gM;vec3 inter;${MATIERE}${VITRE}`,
    f: { map_fragment: `int k=int(vK.x*255.+.5);vec3 c=pow(vC.rgb,vec3(2.2));gl=0.;gR=.9;gM=0.;inter=vec3(0.);float hy=vC.a*32.;if(k==1||k==2){vec3 gc,li;vitre(vK.zw,vK.y,k==2?1.:0.,0.,gc,li);c=gc;inter=li;gl=1.;gR=.14;gM=.2;}else if(k==3){gR=.5;gM=.35;}else{if(k>4||k==0)c=matiere(k,vec2(dot(vW.xz,normalize(vec2(vN2.z,-vN2.x)+1e-5)),vW.y),c);if(k==16){vec2 g=vK.zw*vec2(5.,9.),f=fract(g);float q=h21(floor(g)+vK.y*60.);c=mix(vec3(.05,.10,.30),mix(vec3(.35,.05,.05),mix(vec3(.45,.30,.05),vec3(.05,.22,.16),step(.75,q)),step(.55,q)),step(.35,q));c*=.55+.45*step(.1,f.x)*step(.1,f.y);inter=c*uNight*1.6;gR=.2;}if(k==14){vec2 g=vec2(vK.z,vK.w*9.),f=fract(g);float gy=step(.18,f.x)*step(f.x,.82)*step(.16,f.y)*step(f.y,.84)*step(.35,h21(floor(vec2(vK.z*4.,vK.w*36.))+c.rg*9.));c=mix(c,vec3(.92,.90,.82),gy);inter=c*uNight*1.1;}c*=mix(.80,1.,smoothstep(-.2,2.6,hy));}
        c*=mix(1.,.78,uWet*(1.-gl));float sn=max(uSnow,smoothstep(uSnowL-160.,uSnowL+160.,vW.y))*step(.6,vN2.y);c=mix(c,vec3(.80,.85,.91),sn);diffuseColor.rgb=c;`,
      roughnessmap_fragment: 'roughnessFactor=gR;', metalnessmap_fragment: 'metalnessFactor=gM;', emissivemap_fragment: 'totalEmissiveRadiance+=inter+diffuseColor.rgb*uLampC*uNight*(1.-gl)*(smoothstep(11.,2.,hy)*.26+.03);', aomap_fragment: 'reflectedLight.indirectDiffuse*=mix(.62,1.,smoothstep(0.,6.,hy));' },
  });
  // toits : une couleur par bâtiment, tirée de la photo aérienne quand elle existe
  M.roof = patch(new THREE.MeshStandardMaterial({ flatShading: true }), {
    key: 'roof', uniforms: { uCol: { value: null }, uBoxO: { value: new THREE.Vector4() } }, vhead: 'attribute vec4 aW;attribute vec4 aC;flat varying float vK;flat varying vec4 vC;flat varying vec4 vO;varying vec2 vU;uniform sampler2D uCol;uniform vec4 uBoxO;\n' + WP.vhead,
    v: { begin_vertex: 'vK=aW.x;vC=aC;vU=uv;vO=vec4(0.);if(uBoxO.w>.5&&aW.w>.5){vec2 m=(modelMatrix*vec4(aW.y,0.,aW.z,1.)).xz;vec2 t=clamp((m-uBoxO.xy)*uBoxO.z,0.,1.);vO=vec4(textureLod(uCol,t,2.6).rgb,1.);}', ...WP.v },
    fhead: 'flat varying float vK;flat varying vec4 vC;flat varying vec4 vO;varying vec2 vU;varying vec3 vW;float gR;',
    f: { map_fragment: `int k=int(vK+.5);vec3 c=pow(vC.rgb,vec3(2.2));if(vO.w>.5){vec3 o=vO.rgb;if(o.g<1.25*o.r||o.g<o.b*1.15||o.g<.13)o.g=min(o.g,(o.r+o.b)*.52);o.b=min(o.b,dot(o.rg,vec2(.5))*(k==1?1.04:1.22));float l=dot(o,vec3(.3,.59,.11)),t=clamp(.05+pow(l,.7)*.7,.07,.5);o=max(mix(vec3(l),o,1.5),vec3(.002));o*=t/max(dot(o,vec3(.3,.59,.11)),.004);c=mix(c,o,k==1?.45:.72);}float cam=length(vViewPosition),up=abs(normalize(cross(dFdx(vW),dFdy(vW))).y);
        float w=fwidth(vU.y),s=k==1?.42:k==2?.0:.5;if(s>0.&&k!=3&&k!=4&&up<.985){float r=vU.y/s,rw=w/s;c*=1.-.13*smoothstep(.5-.09-rw,.5-.05,abs(fract(r)-.5))*(1.-smoothstep(.25,.7,rw));c*=1.+(h21(vec2(floor(r),floor(vU.x/1.4+mod(floor(r),2.)*.5)))-.5)*.10*(1.-smoothstep(.2,.6,rw));}else if(k==2){float r=vU.x/.65,rw=fwidth(vU.x)/.65;c*=1.+.10*smoothstep(.5-.07-rw,.5-.03,abs(fract(r)-.5))*(1.-smoothstep(.25,.7,rw));}
        gR=k==2?.55:.9;c*=mix(1.,.65,uWet);gR=mix(gR,.35,uWet);c=mix(c,vec3(.80,.85,.91),max(uSnow,${snowTop})*step(.5,up));diffuseColor.rgb=c;`, roughnessmap_fragment: 'roughnessFactor=gR;', metalnessmap_fragment: 'metalnessFactor=k==2?.25:0.;' },
  });
  // garde-corps
  M.rail = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .5 }), {
    key: 'rail', vhead: 'attribute vec4 aW;attribute vec4 aC;varying float vK;varying vec3 vC;varying vec2 vU;\n', v: { begin_vertex: 'vK=aW.x;vC=aC.rgb;vU=uv;' }, fhead: 'varying float vK;varying vec3 vC;varying vec2 vU;',
    f: { map_fragment: `float w=fwidth(vU.x);if(vK<.5){float b=abs(fract(vU.x*8.)-.5);bool s=b>.5-.1-w*3.||vU.y>.93||vU.y<.06;float cu=abs(length(vec2(fract(vU.x*4.)-.5,(vU.y-.5)*1.6))-.3);if(!s&&cu>.06+w)discard;}diffuseColor.rgb=mix(pow(vC,vec3(2.2)),vec3(.3,.28,.25),vK>.5?0.:.75*smoothstep(.03,.16,w))*(vK>.5?mix(.85,1.,step(.03,abs(fract(vU.x*.8)-.5))):1.);` },
  });
  // eau
  M.water = patch(new THREE.MeshStandardMaterial({ color: 0x274e58, roughness: .16, metalness: 0 }), {
    key: 'water', ...WP, fhead: 'varying vec3 vW;', f: { normal_fragment_maps: ONDE('1.'), aomap_fragment: 'reflectedLight.directSpecular=min(reflectedLight.directSpecular*.25,vec3(.8));reflectedLight.indirectSpecular=reflectedLight.indirectSpecular*.7/(1.+reflectedLight.indirectSpecular*1.5);' },
  });
  // végétation : feuillages en facettes ; l'hiver ne laisse que les branches
  M.leaves = patch(new THREE.MeshStandardMaterial({ flatShading: true, roughness: .95 }), {
    key: 'leaves', vhead: 'attribute vec4 aL;attribute float aSeed;varying vec4 vL;varying float vS;varying vec3 vW;\n',
    v: { begin_vertex: LEAFV + PRES + 'vL=aL;vS=aSeed;', worldpos_vertex: '#if !defined(USE_ENVMAP)&&!defined(DISTANCE)&&!defined(USE_SHADOWMAP)\nvec4 worldPosition=modelMatrix*instanceMatrix*vec4(transformed,1.);\n#endif\nvW=worldPosition.xyz;' },
    fhead: 'varying vec4 vL;varying float vS;varying vec3 vW;',
    f: { map_fragment: `vec3 c;if(vL.x>.5&&vL.x<1.5)c=vec3(.115,.075,.05);else if(vL.x>2.5)c=mix(vec3(.10,.19,.05),vec3(.16,.25,.07),vS);else if(vL.x>1.5)c=mix(vec3(.040,.105,.055),vec3(.075,.155,.06),vS);else{c=mix(vec3(.095,.20,.045),vec3(.21,.30,.06),vS);vec3 au=mix(vec3(.55,.24,.04),vec3(.46,.10,.035),fract(vS*7.));c=mix(c,au,smoothstep(.2,.7,uSeason+vS*.2-.1)*step(uSeason,.76));}
        c*=.72+.5*vL.z;c*=1.+(vL.w-.5)*.22;vec3 fn=normalize(cross(dFdx(vW),dFdy(vW)));float sn=max(uSnow,smoothstep(uSnowL-160.,uSnowL+160.,vW.y));c=mix(c,vec3(.80,.85,.91),step(.35,fn.y)*sn*(vL.x>.5&&vL.x<1.5?.6:.92));diffuseColor.rgb=c;`, emissivemap_fragment: 'totalEmissiveRadiance+=diffuseColor.rgb*uFogSun*.04*uSkyA;' },
  });
  return M;
}
