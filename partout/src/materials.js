// Matériaux : MeshStandardMaterial enrichis. Une seule famille d'uniformes partagés (heure, météo, brume).
import * as THREE from '../vendor/three.js';
import { groundTextures, roofTextures, facadeTextures, foliage, noiseTex, BAY } from './textures.js';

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
export const carMaterial = () => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .3, metalness: .25 }), { key: 'car', v: { color_vertex: '#if defined(USE_INSTANCING_COLOR)&&defined(USE_COLOR)\nif(color.r<.86)vColor.rgb=color;\n#endif' } });
// uniformes propres à chaque morceau de ville (masque du sol)
// (three.js ne renvoie pas ces valeurs entre deux objets de même matériau : chaque morceau a donc sa copie, le programme GPU reste partagé)
export const chunkMat = (m, uniforms) => patch(m.clone(), { ...m.opt, uniforms: { ...m.opt.uniforms, ...uniforms } });
const chunkU = () => ({ uMask: { value: null }, uBox: { value: new THREE.Vector4() } });
const WP = { vhead: 'varying vec3 vW;\n', v: { worldpos_vertex: '#if !defined(USE_ENVMAP)&&!defined(DISTANCE)&&!defined(USE_SHADOWMAP)\nvec4 worldPosition=modelMatrix*vec4(transformed,1.);\n#endif\nvW=(modelMatrix*vec4(transformed,1.)).xyz;' } };

export function makeMaterials(q) {
  U.uNoise.value = noiseTex(); const M = { photo: { value: null } }, gt = groundTextures(q.tex > 256 ? 512 : 256), rt = roofTextures(), ft = facadeTextures();
  const bump = `vec3 bumpN(vec3 n,vec3 p,float h,float k){vec3 dx=dFdx(p),dy=dFdy(p);vec3 r1=cross(dy,n),r2=cross(n,dx);float d=dot(dx,r1);vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2);return normalize(abs(d)*n-k*g);}`;

  // sol construit : chaussée, trottoirs, bordures, quais, herbe…
  const groundF = marks => ({
    key: marks ? 'marks' : 'ground', uniforms: { uT: { value: gt }, ...chunkU() },
    vhead: 'attribute float aK;varying float vK;\n' + WP.vhead, v: { begin_vertex: 'vK=aK;', ...WP.v },
    fhead: `precision highp sampler2DArray;varying float vK;varying vec3 vW;uniform sampler2DArray uT;uniform sampler2D uMask;uniform vec4 uBox;float gH;float gR;float gP;${bump}`,
    f: {
      map_fragment: `int k=int(vK+.5);vec3 an=abs(normalize(cross(dFdx(vW),dFdy(vW))));vec2 p=an.y>.6?vW.xz:(an.x>an.z?vW.zy:vW.xy);
        float sc=k==0||k==12?.27:k==3?.3:k==5?.4:k==1?.25:k==10?.22:.33;vec4 t=texture(uT,vec3(p*sc,float(k)));vec4 mac=texture2D(uNoise,p*.011);vec4 mic=texture2D(uNoise,p*.09);
        vec3 c=t.rgb;gH=t.a;gR=.93;gP=0.;float cam=length(vViewPosition);
        if(k==0){float patchy=smoothstep(.52,.6,texture2D(uNoise,p*.021+.3).g);c*=mix(.86,1.12,mac.r)*mix(1.,.82,patchy);float cr=abs(texture2D(uNoise,p*.045).r-.5);c*=mix(.72,1.,smoothstep(.0,.012,cr+max(0.,.02-.03*mac.g)));gR=.88;gP=1.-smoothstep(.38,.56,mac.g*.7+mic.r*.3);}
        else if(k==5){c*=mix(vec3(.82,.88,.75),vec3(1.12,1.08,.95),mac.r);gR=1.;}
        else{c*=mix(.84,1.1,mac.r)*mix(.92,1.06,mic.g);gP=.6*(1.-smoothstep(.36,.5,mac.g*.7+mic.r*.3));}
        vec2 mu=(vW.xz-uBox.xy)*uBox.z;vec4 mk=texture2D(uMask,vec2(mu.x,mu.y));float ao=1.-mk.b*.75;c*=mix(1.,ao,.55);
        ${marks ? 'if(t.a<.16&&cam<60.)discard;gR=.7;' : ''}
        float wet=uWet;c*=mix(1.,.55,wet*(k==8?0.:1.));gR=mix(gR,mix(.42,.04,gP),wet);gH=mix(gH,.5,wet*gP);
        float sL=max(uSnow,smoothstep(uSnowL-160.,uSnowL+160.,vW.y+mac.g*120.-60.)*(k==0?.42:.95)),sn=sL*smoothstep(.25,.5,mac.r*.5+mic.g*.5+(k==0?-.12:.2))*step(.6,an.y);c=mix(c,vec3(.86,.89,.93),sn);
        diffuseColor.rgb=c;`,
      roughnessmap_fragment: 'roughnessFactor=gR;', metalnessmap_fragment: 'metalnessFactor=k==8?.8:0.;',
      normal_fragment_maps: 'normal=bumpN(normal,-vViewPosition,gH,.012*(1.-smoothstep(15.,60.,length(vViewPosition))));',
      emissivemap_fragment: 'totalEmissiveRadiance+=diffuseColor.rgb*uLampC*mk.g*uNight*1.5;',
      aomap_fragment: 'reflectedLight.indirectDiffuse*=ao;reflectedLight.indirectSpecular*=mix(1.,ao,.7);',
    },
  });
  M.ground = patch(new THREE.MeshStandardMaterial(), groundF(false));
  M.marks = patch(new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), groundF(true));

  // terrain : photo aérienne ou carte peinte + grain de près
  M.terrain = () => patch(new THREE.MeshStandardMaterial(), {
    key: 'terrain', uniforms: { uT: { value: gt }, uCol: { value: null }, uWat: { value: null }, uCity: { value: 0 }, uOrtho: { value: 0 }, ...chunkU() },
    vhead: 'varying vec2 vU;\n' + WP.vhead, v: { begin_vertex: 'vU=uv;', ...WP.v },
    fhead: `precision highp sampler2DArray;varying vec2 vU;varying vec3 vW;uniform sampler2DArray uT;uniform sampler2D uCol,uWat,uMask;uniform vec4 uBox;uniform float uCity,uOrtho;float gR,gW;vec4 mk;${bump}float gH;`,
    f: {
      map_fragment: `vec3 c=texture2D(uCol,vU).rgb;if(uOrtho>.5)c=max(mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.3),0.)*.62;gW=texture2D(uWat,vU).r;mk=vec4(0.);float cam=length(vViewPosition);
        if(uCity>.5){mk=texture2D(uMask,(vW.xz-uBox.xy)*uBox.z);if(mk.r>.5)discard;gW=0.;}
        float gr=smoothstep(.0,.035,c.g-max(c.r,c.b)*.97);vec4 mac=texture2D(uNoise,vW.xz*.013);
        float nr=1.-smoothstep(30.,220.,cam),pv=uCity>.5?mk.a*(1.-gr)*(uOrtho>.5?.0:1.):0.;vec4 g=texture(uT,vec3(vW.xz*.4,5.)),s=texture(uT,vec3(vW.xz*.31,4.));vec3 d=mix(s.rgb/.23,g.rgb/vec3(.105,.135,.042),gr);
        c*=mix(vec3(1.),mix(vec3(1.),d,uOrtho>.5?.5:.85),nr);c*=mix(.82,1.16,mix(.5,mac.r,uOrtho>.5?.3:1.));gH=mix(s.a,g.a,gr)*nr;gR=1.;if(pv>0.){vec4 pt=texture(uT,vec3(vW.xz*.33,2.));float cr=abs(texture2D(uNoise,vW.xz*.045).r-.5);c=mix(c,pt.rgb*mix(.72,1.02,mac.r)*mix(.8,1.,smoothstep(0.,.012,cr)),pv);gH=mix(gH,pt.a*.4,pv);}
        c*=1.-mk.b*.5;c=mix(c,vec3(.055,.085,.09),gW*.85);gR=mix(gR,.08,gW);c*=mix(1.,.68,uWet*(1.-gW));gR=mix(gR,.6,uWet*(1.-gW)*(1.-gr));c=mix(c,vec3(.86,.89,.93),max(uSnow*smoothstep(.2,.45,mac.r),smoothstep(uSnowL-200.,uSnowL+200.,vW.y+mac.r*160.-80.)*mix(.35,1.,smoothstep(.55,.85,abs(normalize(cross(dFdx(vW),dFdy(vW))).y)+.12)))*(1.-gW));diffuseColor.rgb=c;`,
      roughnessmap_fragment: 'roughnessFactor=gR;', normal_fragment_maps: 'normal=bumpN(normal,-vViewPosition,gH,.03*(1.-gW));',
      emissivemap_fragment: 'totalEmissiveRadiance+=diffuseColor.rgb*uLampC*(uCity>.5?mk.g*1.5:0.)*uNight;',
      aomap_fragment: 'reflectedLight.indirectDiffuse*=1.-mk.b*.7;reflectedLight.directSpecular=mix(reflectedLight.directSpecular,min(reflectedLight.directSpecular*.25,vec3(.8)),gW);reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,reflectedLight.indirectSpecular*.7/(1.+reflectedLight.indirectSpecular*1.5),gW);',
    },
  });

  // façades
  const NL = 'const float BAY[14]=float[14](' + BAY.map(b => b.toFixed(2)).join(',') + ');';
  M.wall = patch(new THREE.MeshStandardMaterial(), {
    key: 'wall', uniforms: { uFC: { value: ft.color }, uFM: { value: ft.mask }, uPh: M.photo, ...chunkU() },
    vhead: 'attribute vec4 aP;flat varying vec4 vP;attribute vec4 aW;attribute vec4 aC;flat varying vec4 vA;flat varying vec4 vC;varying vec2 vU;varying vec3 vN2;\n' + WP.vhead, v: { begin_vertex: 'vP=aP;vA=aW;vC=aC;vU=uv;vN2=normal;', ...WP.v },
    fhead: `precision highp sampler2DArray;flat varying vec4 vP;uniform sampler2DArray uPh;flat varying vec4 vA;flat varying vec4 vC;varying vec2 vU;varying vec3 vN2;varying vec3 vW;uniform sampler2DArray uFC,uFM;uniform sampler2D uMask;uniform vec4 uBox;float gl;vec3 inter;float gR;vec2 dH;vec3 lampW;${NL}`,
    f: {
      map_fragment: `int st=int(mod(vA.w,32.)+.5);float gt=floor(vA.w/32.);float L=vA.x,H=vA.y,F=vA.z,sd=vC.a*255.;float bw0=BAY[st];float n=max(1.,floor(L/bw0+.5));if(gt==1.)n=max(1.,floor(L/2.8+.5));float bw=L/n,fh=H/F;
        vec2 q=vec2(vU.x/bw,vU.y/fh);vec2 id=floor(q),f=q-id;vec2 gx=dFdx(q),gy=dFdy(q);bool dorm=gt==3.;
        bool blank=!dorm&&(st==10||st==13||id.y<0.||id.y>=F||L<bw0*.52||gt==2.&&st>9&&st!=11);float r1=h21(id+sd*.37),r2=h21(id.yx*1.7+sd);
        float lay=float(st*4);if(dorm){lay=60.;f=vec2(vU.x/L,vU.y/H);gx=dFdx(f);gy=dFdy(f);}else if(blank)lay=40.;else if(id.y<.5&&gt==1.)lay=56.+floor(h21(vec2(floor(sd),floor(id.x*.34)))*3.999);else if(id.y<.5&&gt==0.)lay+=(st==7?(r1<.3?3.:0.):(floor(h21(vec2(sd,3.))*n)==id.x?3.:2.));else{float alt=st==0?step(4.,id.y+.5)*step(h21(vec2(sd,9.)),.6):st==1||st==9?step(h21(vec2(sd,4.)),.45):st==8?step(.55,h21(vec2(id.x,sd))):step(.68,r1);lay+=alt;}
        vec4 cA=textureGrad(uFC,vec3(f,lay),gx,gy),mA=textureGrad(uFM,vec3(f,lay),gx,gy);vec3 wc=pow(vC.rgb,vec3(2.2));vec3 c=cA.rgb*mix(vec3(1.),wc*1.12,mA.b);
        gl=mA.r;float cam=length(vViewPosition);dH=vec2(textureGrad(uFM,vec3(f+vec2(.012,0.),lay),gx,gy).g-mA.g,textureGrad(uFM,vec3(f+vec2(0.,.012),lay),gx,gy).g-mA.g)*(1.-smoothstep(40.,140.,cam));
        vec2 nu=vec2(vU.x+sd*3.,vU.y);float dirt=texture2D(uNoise,nu*vec2(.09,.021)).r,big=texture2D(uNoise,nu*.013).g;c*=mix(1.,mix(.76,1.07,dirt)*mix(.88,1.06,big),(1.-gl)*(st==5?.3:1.));c*=mix(.72,1.,smoothstep(-.2,1.6,vU.y));if(!blank&&!dorm)c*=mix(1.,.86,smoothstep(.9,1.,f.y)*(1.-gl));
        gR=mix(st==7?.55:.9,.06,gl);vec3 V=normalize(vW-cameraPosition),N=normalize(vN2),Rt=abs(N.y)>.95?vec3(1.,0.,0.):normalize(cross(vec3(0.,1.,0.),N));inter=vec3(0.);
        if(gl>.05&&cam<420.){ // pièce derrière la vitre
          vec3 d=vec3(dot(V,Rt),V.y,max(-dot(V,N),.02));vec2 p=f*vec2(bw,fh);if(dorm)p=f*vec2(1.3,1.75);float dep=gt==1.&&id.y<.5?6.:3.6;vec3 t=vec3((d.x>0.?bw-p.x:-p.x)/d.x,(d.y>0.?fh-p.y:-p.y)/d.y,dep/d.z);float tt=min(t.x,min(t.y,t.z));vec3 hp=vec3(p,0.)+d*tt;
          bool shop=gt==1.&&id.y<.5;vec3 wl=mix(vec3(.62,.56,.47),mix(vec3(.72,.7,.66),vec3(.5,.55,.55),r2),r1);vec3 rc=tt==t.z?wl:tt==t.x?wl*.8:(d.y>0.?vec3(.8):vec3(.3,.22,.15));
          if(shop){float sh=h21(vec2(floor(sd),5.));if(tt!=t.y&&hp.y<2.3&&sh>.35){float sy=hp.y*2.4,sx=(tt==t.x?hp.z:hp.x)*(sh>.7?9.:5.);vec2 g=floor(vec2(sx,sy));float a=h21(g+sd),top=.35+.5*h21(g*1.3+sd);float it=step(fract(sy),top)*step(.08,fract(sx));vec3 pc=mix(vec3(.75,.72,.66),mix(vec3(.62,.34,.24),vec3(.3,.42,.5),step(.5,h21(g+sd*1.9))),.55*step(.55,a));rc=mix(rc*.45,pc*(.55+.5*a),it);if(fract(sy)<.07)rc=vec3(.42,.38,.32);}}else if(tt==t.z&&hp.y<1.1&&fract(hp.x*.45+r1)<.55)rc*=.35;
          rc*=exp(-hp.z*.16);float on=shop?mix(1.,.55,step(.5,r2)):step(r2,uLit)*(.25+.75*fract(r1*7.3));float cur=!shop&&r1>.42?smoothstep(.02,.0,min(abs(f.x-.5)-.04-r2*.12,1.))*0.+step(.1+r2*.1,abs(f.x-.5)):0.;vec3 curt=mix(vec3(.75,.72,.66),vec3(.55,.5,.46),r2);
          vec3 lamp=mix(vec3(1.,.66,.34),vec3(1.,.84,.64),r1);if(shop)lamp=vec3(1.,.88,.72);inter=mix(rc,curt,cur)*mix(vec3(.055*uSkyA),lamp*(shop?1.5:.8),on*uNight)+(shop?rc*.12*uSkyA:vec3(0.));inter*=smoothstep(.05,.6,gl)*(1.-smoothstep(250.,420.,cam));
        }else if(gl>.05)inter=vec3(1.,.72,.42)*.3*step(r2,uLit)*uNight*gl;
        vec2 mu=((vW+N*2.2).xz-uBox.xy)*uBox.z;float lm=texture2D(uMask,clamp(mu,0.,1.)).g;lampW=uLampC*lm*uNight*(smoothstep(12.,2.5,vU.y)*1.3+.1)+uLampC*.018*uNight;
        c=mix(c,c*.72,uWet*.6*(1.-gl));diffuseColor.rgb=mix(c,vec3(.42,.47,.5)*(st==5?wc*2.4:vec3(1.)),gl);
        if(vP.z>0.){float ly=floor(vP.x);vec2 pu=vec2(vP.x-ly+clamp(vU.x,0.,L)*vP.z,vP.y+max(vU.y,0.)*vP.w);vec4 ph=texture(uPh,vec3(pu,ly));float k=smoothstep(.45,.85,ph.a);vec3 pc=ph.rgb/max(ph.a,.02);float lu=dot(pc,vec3(.3,.59,.11));gl*=1.-k;dH*=1.-k;gR=mix(gR,mix(.45,.9,smoothstep(.02,.14,lu)),k);
          if(uNight>.01){vec4 bl=textureLod(uPh,vec3(pu,ly),4.5);float bu=dot(bl.rgb/max(bl.a,.02),vec3(.3,.59,.11));vec2 wp=vec2(vU.x/2.6,vU.y/3.1),wq=floor(wp),wf=abs(fract(wp)-.5);float sh=smoothstep(3.9,3.1,vU.y)*smoothstep(.3,.8,vU.y),on=mix(step(h21(wq+sd),uLit*.7)*smoothstep(.5,.34,max(wf.x,wf.y)),.75,sh)*smoothstep(mix(.10,.16,sh),mix(.045,.05,sh),bu);inter=mix(inter,mix(vec3(1.,.68,.36),vec3(1.,.82,.6),sh)*(pc*2.6+.035)*(.6+.8*h21(wq*1.3+sd))*on*uNight,k);}else inter*=1.-k;diffuseColor.rgb=mix(diffuseColor.rgb,pc*mix(1.,.8,uWet*.5),k);}`,
      roughnessmap_fragment: 'roughnessFactor=gR;', metalnessmap_fragment: 'metalnessFactor=gl*(st==5?.75:.32);',
      normal_fragment_maps: `{vec3 Nw=normalize(N-(Rt*dH.x+vec3(0.,1.,0.)*dH.y)*1.6*step(.5,abs(1.-abs(N.y))));if(gl>.5){vec2 j=vec2(h21(id+sd),h21(id+sd+7.))-.5;Nw=normalize(N+Rt*j.x*.03+vec3(0.,1.,0.)*j.y*.02);}normal=normalize((viewMatrix*vec4(Nw,0.)).xyz);}`,
      emissivemap_fragment: 'totalEmissiveRadiance+=inter+diffuseColor.rgb*lampW*(1.-gl);',
      aomap_fragment: 'float wao=mix(.55,1.,smoothstep(0.,7.,vU.y));reflectedLight.indirectDiffuse*=wao*(1.-gl);reflectedLight.directDiffuse*=1.-gl;reflectedLight.indirectSpecular*=mix(.35,1.,smoothstep(-.12,.25,reflect(V,N).y+vU.y*.012));',
    },
  });
  // toits
  M.roof = patch(new THREE.MeshStandardMaterial(), {
    key: 'roof', uniforms: { uRT: { value: rt }, uCol: { value: null }, uBoxO: { value: new THREE.Vector4() } }, vhead: 'attribute vec4 aW;attribute vec4 aC;flat varying float vK;flat varying vec4 vC;varying vec2 vU;\n' + WP.vhead, v: { begin_vertex: 'vK=aW.x;vC=aC;vU=uv;', ...WP.v },
    fhead: `precision highp sampler2DArray;flat varying float vK;flat varying vec4 vC;varying vec2 vU;varying vec3 vW;uniform sampler2DArray uRT;uniform sampler2D uCol;uniform vec4 uBoxO;float gH,gR;${bump}`,
    f: { map_fragment: `int k=int(vK+.5);vec4 t=texture(uRT,vec3(vU*(k==3||k==4?.3:.5),vK));float ma=texture2D(uNoise,vU*.03+vC.a*7.).r;vec3 c=pow(vC.rgb,vec3(2.2))*t.r*1.5*mix(.72,1.18,ma);float up=step(.3,abs(normalize(cross(dFdx(vW),dFdy(vW))).y));if(uBoxO.w>.5&&up>0.){float far=smoothstep(50.,260.,length(vW-cameraPosition));vec3 oc=texture2D(uCol,clamp((vW.xz-uBoxO.xy)*uBoxO.z,0.,1.),mix(3.,0.,far)).rgb;oc=max(mix(vec3(dot(oc,vec3(.3,.59,.11))),oc,1.25),0.);c=mix(c,oc*.85*mix(clamp(t.r*1.5,.6,1.25),1.,far),.88);}gH=t.a;gR=k==2?.42:.86;c*=mix(1.,.6,uWet);gR=mix(gR,.35,uWet);c=mix(c,vec3(.86,.89,.93),max(uSnow,smoothstep(uSnowL-160.,uSnowL+160.,vW.y))*step(.5,abs(normalize(cross(dFdx(vW),dFdy(vW))).y)));diffuseColor.rgb=c;`, roughnessmap_fragment: 'roughnessFactor=gR;', metalnessmap_fragment: 'metalnessFactor=k==2?.5:0.;', normal_fragment_maps: 'normal=bumpN(normal,-vViewPosition,gH,.03*(1.-smoothstep(30.,110.,length(vViewPosition))));' },
  });
  // garde-corps
  M.rail = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .5 }), {
    key: 'rail', vhead: 'attribute vec4 aW;attribute vec4 aC;varying float vK;varying vec3 vC;varying vec2 vU;\n', v: { begin_vertex: 'vK=aW.x;vC=aC.rgb;vU=uv;' }, fhead: 'varying float vK;varying vec3 vC;varying vec2 vU;',
    f: { map_fragment: `float w=fwidth(vU.x);if(vK<.5){float b=abs(fract(vU.x*8.)-.5);bool s=b>.5-.1-w*3.||vU.y>.93||vU.y<.06;float cu=abs(length(vec2(fract(vU.x*4.)-.5,(vU.y-.5)*1.6))-.3);if(!s&&cu>.06+w)discard;}diffuseColor.rgb=mix(pow(vC,vec3(2.2)),vec3(.3,.28,.25),vK>.5?0.:.75*smoothstep(.03,.16,w))*(vK>.5?mix(.85,1.,step(.03,abs(fract(vU.x*.8)-.5))):1.);` },
  });
  // eau
  M.water = patch(new THREE.MeshStandardMaterial({ color: 0x1a3036, roughness: .16, metalness: 0 }), {
    key: 'water', ...WP, fhead: 'varying vec3 vW;', f: { normal_fragment_maps: `{vec2 p=vW.xz;float t=uTime;vec2 a=texture2D(uNoise,p*.031+t*.008).rg+texture2D(uNoise,p*.017-t*.006).gb-1.;vec2 b=texture2D(uNoise,p*.13+vec2(t*.03,-t*.02)).rg-.5;float k=1./(1.+length(vViewPosition)*.006);vec3 Nw=normalize(vec3((a.x*.16+b.x*.13)*k,1.,(a.y*.16+b.y*.13)*k));normal=normalize((viewMatrix*vec4(Nw,0.)).xyz);}`, aomap_fragment: 'reflectedLight.directSpecular=min(reflectedLight.directSpecular*.25,vec3(.8));reflectedLight.indirectSpecular=reflectedLight.indirectSpecular*.7/(1.+reflectedLight.indirectSpecular*1.5);' },
  });
  // feuillage
  const fol = foliage();
  M.leaves = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .8, alphaTest: .35 }), {
    key: 'leaves', uniforms: { uL: { value: fol } }, vhead: 'attribute vec4 aL;attribute float aSeed;varying vec3 vL;varying vec2 vU;varying float vS;varying float vAO;\n',
    v: { begin_vertex: `{vec4 wp=instanceMatrix*vec4(position,1.);float ph=dot(wp.xz,vec2(.13,.17));float a=uTime*1.4+ph+position.y;transformed.x+=sin(a)*.05*aL.y;transformed.z+=cos(a*1.3)*.05*aL.y;vL=vec3(aL.x,aSeed,position.y);vU=uv;vS=aSeed;vAO=aL.z;}` },
    fhead: 'precision highp sampler2DArray;uniform sampler2DArray uL;varying vec3 vL;varying vec2 vU;varying float vS;varying float vAO;',
    f: { map_fragment: `float ly=vL.x;if(ly<.5&&uSeason>.75)ly=1.;vec4 t=texture(uL,vec3(vU,ly));diffuseColor.rgb=t.rgb*mix(.7,1.2,vS)*mix(.45,1.,vAO);if(ly<.5){vec3 au=mix(vec3(1.7,1.0,.35),vec3(1.9,.7,.3),vS);diffuseColor.rgb*=mix(vec3(1.),au,smoothstep(.2,.7,uSeason+vS*.2-.1)*step(uSeason,.76));}float mip=length(fwidth(vU))*40.;diffuseColor.a=t.a*(ly==1.?1.6:1.)*(1.+mip*.25);`, emissivemap_fragment: 'totalEmissiveRadiance+=diffuseColor.rgb*uFogSun*.05*uSkyA*max(dot(normalize(-vViewPosition),uSunV),0.);' },
  });
  M.textures = { gt, rt, ft, fol };
  return M;
}
