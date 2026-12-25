// Procedural sky: painted once into a panorama (clouds, sun, haze, far hills), then drawn as a cheap dome.
// A small blurred copy without the sun disc lights the scene. The colours come from the map (look.js).
import * as THREE from 'three';

const PAINT = `precision highp float; varying vec2 vUv; uniform vec3 uSun, zenith, horizon, haze, glow, cloud, shade, far, near, ground; uniform float uEnv, cover, hills, peak;
float h(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n3(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*n3(p); p=p*2.03+7.1; a*=.5; } return s; }
float ridge(vec3 p){ float a=.6,s=0.; for(int i=0;i<4;i++){ s+=a*(1.-abs(2.*n3(p)-1.)); p=p*2.1+3.7; a*=.42; } return s; }
void main(){
  float az=(vUv.x-.5)*6.2831853, el=(vUv.y-.5)*3.1415927; vec3 d=vec3(cos(az)*cos(el),sin(el),sin(az)*cos(el)); float y=max(d.y,0.), sd=max(dot(d,uSun),0.);
  vec3 c=mix(horizon,zenith,pow(1.-exp(-y*3.4),.85)); c=mix(c,haze,.42*exp(-y*9.)*(.45+.55*pow(sd,2.)));
  c+=glow*(.16*pow(sd,6.)+.30*pow(sd,60.));
  if(d.y>.015){ vec3 q=vec3(d.x,0.,d.z)/(d.y+.14); float w=fbm(q*.55+3.); float f=fbm(vec3(q.x*1.15+w*1.4,1.7,q.z*1.7+w)); float cov=smoothstep(.52-cover,.76-cover,f)*smoothstep(.015,.16,d.y);
    float th=smoothstep(.52-cover,.95-cover,f), l=fbm(vec3(q.x*1.15+w*1.4,1.7,q.z*1.7+w)+uSun*.22); vec3 cc=mix(cloud,shade,clamp((l-f)*3.+th*.9,0.,1.)); cc+=glow*.35*pow(sd,8.); c=mix(c,cc,cov*.88);
    float ci=smoothstep(.5,.9,fbm(vec3(q.x*.5,9.,q.z*3.2+q.x*.6)))*.28*smoothstep(.05,.3,d.y); c=mix(c,cloud*vec3(.94,.99,1.08),ci); }
  // two ranges of hills; peak draws the far one as mountains: a lit and a shaded side to every top, bare rock lower down
  vec3 q1=vec3(d.x,0.,d.z), f1=mix(horizon*.86,far,.55); float aa=.0016;
  float r1=hills*(.055+.045*n3(q1*3.+1.)+.012*n3(q1*14.)), r2=hills*mix(.028+.05*n3(vec3(d.x,3.,d.z)*4.2)+.007*n3(q1*30.),.026+.018*ridge(q1*9.)+.030*n3(q1*3.+9.)+.006*n3(q1*90.),peak);
  if(peak>0.){ float u=vUv.x*22., yy=d.y/(hills*peak*.155), top=-1., mid=0., big=2., rough=(n3(q1*34.)-.5)*.07+(n3(q1*110.)-.5)*.03;
    for(int i=0;i<5;i++){ float k=floor(u)+float(i)-2., id=mod(k+22.,22.), p=k+.2+.6*h(vec3(id,2.,5.)), s=.42+.58*pow(h(vec3(id,7.,1.)),1.4), t=s-abs(u-p)*(.34+.16*h(vec3(id,1.,3.)))+rough; top=max(top,t); if(t>yy&&s<big){ mid=p; big=s; } }
    r1=hills*peak*.155*top; float down=max(0.,big-yy), cr=u-mid+(n3(vec3(down*7.,floor(mid),2.))-.5)*min(.7,down*1.6), side=smoothstep(-.03,.03,uSun.x*d.z-uSun.z*d.x>0.?cr:-cr);
    float rock=smoothstep(.50,.60,ridge(vec3(u*3.4+cr*1.5,down*5.,3.))*.72+n3(q1*70.+d.y*60.)*.16+min(.22,down*.34)-(side>.5?.12:.0)-.06);
    f1=mix(mix(mix(shade,zenith,.22),cloud*.97,side),mix(far,horizon,.22)*(.8+.45*side),rock*.85); f1=mix(f1,horizon,.10+.35*smoothstep(.1,.9,down)); }
  c=mix(c,f1,smoothstep(r1+aa,r1-aa,d.y)); c=mix(c,near,smoothstep(r2+aa,r2-aa,d.y));
  if(uEnv>.5){ if(d.y<0.) c=ground*(1.-.2*min(1.,-d.y*3.)); gl_FragColor=vec4(c,1.); }
  else { c+=vec3(1.,.93,.78)*(1.6*smoothstep(.99965,.9999,sd)+.5*pow(sd,900.)); gl_FragColor=vec4(sqrt(clamp(c*.5,0.,1.)),1.); }
}`;
const QUAD_V = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

const COLORS = ['zenith', 'horizon', 'haze', 'glow', 'cloud', 'shade', 'far', 'near', 'ground'], NUMBERS = ['cover', 'hills', 'peak'];
export function createSky(gl, look, sunDir, low) {
  const mat = new THREE.ShaderMaterial({ vertexShader: QUAD_V, fragmentShader: PAINT, uniforms: { uSun: { value: sunDir }, uEnv: { value: 0 }, ...Object.fromEntries(COLORS.map((k) => [k, { value: new THREE.Vector3() }])), ...Object.fromEntries(NUMBERS.map((k) => [k, { value: 0 }])) }, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), qs = new THREE.Scene(), cam = new THREE.Camera(); quad.frustumCulled = false; qs.add(quad);
  const big = new THREE.WebGLRenderTarget(low ? 2048 : 4096, low ? 1024 : 2048, { depthBuffer: false, generateMipmaps: false }), small = new THREE.WebGLRenderTarget(512, 256, { type: THREE.HalfFloatType, depthBuffer: false });
  big.texture.wrapS = THREE.RepeatWrapping; small.texture.mapping = THREE.EquirectangularReflectionMapping;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uMap: { value: big.texture }, uGain: { value: 1 } },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.); gl_Position=p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform sampler2D uMap; uniform float uGain; void main(){ vec3 d=normalize(vD); vec2 u=vec2(atan(d.z,d.x)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.1415927+.5); vec3 c=textureLod(uMap,u,0.).rgb; gl_FragColor=vec4(c*c*2.*uGain,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n gl_FragColor.rgb+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.; }` }));
  dome.frustumCulled = false; dome.renderOrder = 10; dome.name = 'sky'; dome.layers.set(0);
  let env = null;
  const S = { dome, get env() { return env.texture; },
    // `look` is a map's sky; sunDir is shared with the renderer, which changes it first
    paint(next) { if (next) look = next; for (const k of COLORS) mat.uniforms[k].value.set(...look[k]); for (const k of NUMBERS) mat.uniforms[k].value = look[k]; const rt = gl.getRenderTarget(), pm = new THREE.PMREMGenerator(gl); mat.uniforms.uEnv.value = 0; gl.setRenderTarget(big); gl.render(qs, cam); mat.uniforms.uEnv.value = 1; gl.setRenderTarget(small); gl.render(qs, cam); if (env) env.dispose(); env = pm.fromEquirectangular(small.texture); pm.dispose(); gl.setRenderTarget(rt); },
    dispose() { big.dispose(); small.dispose(); env.dispose(); mat.dispose(); dome.geometry.dispose(); dome.material.dispose(); } };
  S.paint(); return S;
}
