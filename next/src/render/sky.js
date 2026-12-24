// Procedural sky: painted once into a panorama (clouds, sun, haze, far hills), then drawn as a cheap dome.
// A small blurred copy without the sun disc lights the scene.
import * as THREE from 'three';

const PAINT = `precision highp float; varying vec2 vUv; uniform vec3 uSun; uniform float uEnv;
float h(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n3(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*n3(p); p=p*2.03+7.1; a*=.5; } return s; }
void main(){
  float az=(vUv.x-.5)*6.2831853, el=(vUv.y-.5)*3.1415927; vec3 d=vec3(cos(az)*cos(el),sin(el),sin(az)*cos(el)); float y=max(d.y,0.), sd=max(dot(d,uSun),0.);
  vec3 zen=vec3(.115,.27,.60), hor=vec3(.60,.72,.84), c=mix(hor,zen,pow(1.-exp(-y*3.4),.85)); c=mix(c,vec3(.93,.82,.66),.42*exp(-y*9.)*(.45+.55*pow(sd,2.)));
  c+=vec3(1.,.84,.6)*(.16*pow(sd,6.)+.30*pow(sd,60.));
  if(d.y>.015){ vec3 q=vec3(d.x,0.,d.z)/(d.y+.14); float w=fbm(q*.55+3.); float f=fbm(vec3(q.x*1.15+w*1.4,1.7,q.z*1.7+w)); float cov=smoothstep(.52,.76,f)*smoothstep(.015,.16,d.y);
    float th=smoothstep(.52,.95,f), l=fbm(vec3(q.x*1.15+w*1.4,1.7,q.z*1.7+w)+uSun*.22); vec3 cc=mix(vec3(1.02,.98,.92),vec3(.62,.67,.75),clamp((l-f)*3.+th*.9,0.,1.)); cc+=vec3(1.,.85,.6)*.35*pow(sd,8.); c=mix(c,cc,cov*.88);
    float ci=smoothstep(.5,.9,fbm(vec3(q.x*.5,9.,q.z*3.2+q.x*.6)))*.28*smoothstep(.05,.3,d.y); c=mix(c,vec3(.96,.97,1.),ci); }
  float r1=.055+.045*n3(vec3(d.x,0.,d.z)*3.+1.)+.012*n3(vec3(d.x,0.,d.z)*14.), r2=.028+.05*n3(vec3(d.x,3.,d.z)*4.2)+.007*n3(vec3(d.x,0.,d.z)*30.);
  float aa=.0016; c=mix(c,mix(hor*.86,vec3(.40,.50,.62),.55),smoothstep(r1+aa,r1-aa,d.y)); c=mix(c,vec3(.34,.41,.44),smoothstep(r2+aa,r2-aa,d.y));
  if(uEnv>.5){ if(d.y<0.) c=mix(vec3(.40,.35,.28),vec3(.33,.28,.21),min(1.,-d.y*3.)); gl_FragColor=vec4(c,1.); }
  else { c+=vec3(1.,.93,.78)*(1.6*smoothstep(.99965,.9999,sd)+.5*pow(sd,900.)); gl_FragColor=vec4(sqrt(clamp(c*.5,0.,1.)),1.); }
}`;
const QUAD_V = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

export function createSky(gl, sunDir, low) {
  const mat = new THREE.ShaderMaterial({ vertexShader: QUAD_V, fragmentShader: PAINT, uniforms: { uSun: { value: new THREE.Vector3(...sunDir).normalize() }, uEnv: { value: 0 } }, depthTest: false, depthWrite: false });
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
    paint() { const rt = gl.getRenderTarget(), pm = new THREE.PMREMGenerator(gl); mat.uniforms.uEnv.value = 0; gl.setRenderTarget(big); gl.render(qs, cam); mat.uniforms.uEnv.value = 1; gl.setRenderTarget(small); gl.render(qs, cam); if (env) env.dispose(); env = pm.fromEquirectangular(small.texture); pm.dispose(); gl.setRenderTarget(rt); },
    dispose() { big.dispose(); small.dispose(); env.dispose(); mat.dispose(); dome.geometry.dispose(); dome.material.dispose(); } };
  S.paint(); return S;
}
