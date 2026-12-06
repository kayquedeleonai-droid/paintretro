// Shared GLSL snippets. All shaders compile as GLSL ES 3.0 (three.js WebGL2).

export const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);
  const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));
  vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);
  vec3 l=1.0-g;
  vec3 i1=min(g.xyz,l.zxy);
  vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;
  vec3 x2=x0-i2+C.yyy;
  vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;
  vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);
  vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;
  vec4 y=y_*ns.x+ns.yyyy;
  vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);
  vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;
  vec4 s1=floor(b1)*2.0+1.0;
  vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
  vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);
  vec3 p1=vec3(a0.zw,h.y);
  vec3 p2=vec3(a1.xy,h.z);
  vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
  m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm(vec3 p, int oct){
  float a=0.5, s=0.0, n=0.0;
  for(int i=0;i<8;i++){ if(i>=oct) break; s+=a*snoise(p); n+=a; p=p*2.03+vec3(17.1,3.7,9.2); a*=0.5; }
  return s/n; // ~[-1,1]
}
float fbm01(vec3 p, int oct){ return clamp(fbm(p,oct)*0.75+0.5,0.0,1.0); }
vec3 hash33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float hash13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec2 voronoi(vec3 x){
  vec3 p=floor(x); vec3 f=fract(x); float res=8.0; float id=0.0;
  for(int k=-1;k<=1;k++) for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec3 b=vec3(float(i),float(j),float(k)); vec3 r=b-f+hash33(p+b); float d=dot(r,r);
    if(d<res){res=d; id=hash13(p+b);}
  }
  return vec2(sqrt(res),id);
}
float scratchField(vec3 x, float len, float width, float density){
  vec3 p=floor(x); vec3 f=fract(x); float m=0.0;
  for(int k=-1;k<=1;k++) for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec3 b=vec3(float(i),float(j),float(k)); vec3 c=p+b;
    if(hash13(c+7.7)>density) continue;
    vec3 center=b+hash33(c);
    vec3 dir=normalize(hash33(c+17.3)-0.5+1e-4);
    vec3 r=f-center; float L=len*(0.5+hash13(c+1.3));
    float t=clamp(dot(r,dir),-L,L);
    float taper=1.0-pow(abs(t)/L,2.0);
    float w=width*(0.4+0.6*hash13(c+3.1))*taper;
    float d=length(r-dir*t);
    m=max(m,1.0-smoothstep(w*0.4,w,d));
  }
  return m;
}
// 2D scratches (segments lying in a plane), so they read as lines on the surface instead of dots
float scratch2(vec2 x, float len, float width, float density){
  vec2 p=floor(x); vec2 f=fract(x); float m=0.0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 b=vec2(float(i),float(j)); vec2 c=p+b; vec3 c3=vec3(c, 3.3);
    if(hash13(c3+7.7)>density) continue;
    vec2 center=b+hash33(c3).xy;
    vec2 dir=normalize(hash33(c3+17.3).xy-0.5+1e-4);
    vec2 r=f-center; float L=len*(0.5+hash13(c3+1.3));
    float t=clamp(dot(r,dir),-L,L);
    float taper=1.0-pow(abs(t)/L,2.0);
    float w=width*(0.4+0.6*hash13(c3+3.1))*taper;
    float d=length(r-dir*t);
    m=max(m,1.0-smoothstep(w*0.4,w,d));
  }
  return m;
}
// triplanar wrapper: scratches projected on the faces of the object
float scratchTri(vec3 x, vec3 n, float len, float width, float density){
  vec3 w = pow(abs(n), vec3(6.0)); w /= (w.x+w.y+w.z+1e-5);
  return scratch2(x.zy, len, width, density)*w.x + scratch2(x.xz + 11.0, len, width, density)*w.y + scratch2(x.xy + 23.0, len, width, density)*w.z;
}
`;

export const BLEND = /* glsl */ `
float blendOverlayC(float b,float s){ return b<0.5? 2.0*b*s : 1.0-2.0*(1.0-b)*(1.0-s); }
float blendSoftC(float b,float s){ return s<0.5? b-(1.0-2.0*s)*b*(1.0-b) : b+(2.0*s-1.0)*((b<0.25? ((16.0*b-12.0)*b+4.0)*b : sqrt(b))-b); }
vec3 rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)); vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); float e=1e-10; return vec3(abs(q.z+(q.w-q.y)/(6.*d+e)),d/(q.x+e),q.x); }
vec3 hsv2rgb(vec3 c){ vec4 K=vec4(1.,2./3.,1./3.,3.); vec3 p=abs(fract(c.xxx+K.xyz)*6.-K.www); return c.z*mix(K.xxx,clamp(p-K.xxx,0.,1.),c.y); }
vec3 blendMode(vec3 b, vec3 s, int m){
  if(m==0) return s;
  if(m==1) return b*s;
  if(m==2) return 1.0-(1.0-b)*(1.0-s);
  if(m==3) return vec3(blendOverlayC(b.r,s.r),blendOverlayC(b.g,s.g),blendOverlayC(b.b,s.b));
  if(m==4) return vec3(blendSoftC(b.r,s.r),blendSoftC(b.g,s.g),blendSoftC(b.b,s.b));
  if(m==5) return min(b+s,1.0);
  if(m==6) return max(b-s,0.0);
  if(m==7) return min(b/max(1.0-s,1e-4),1.0);
  if(m==8) return 1.0-min((1.0-b)/max(s,1e-4),1.0);
  if(m==9) return min(b,s);
  if(m==10) return max(b,s);
  if(m==11) return abs(b-s);
  if(m==12){ vec3 hb=rgb2hsv(b); vec3 hs=rgb2hsv(s); return hsv2rgb(vec3(hs.x,hs.y,hb.z)); }
  if(m==13){ vec3 hb=rgb2hsv(b); vec3 hs=rgb2hsv(s); return hsv2rgb(vec3(hb.x,hb.y,hs.z)); }
  // lighting: mid-grey = unchanged, darker = shades proportionally (works on bright colours), brighter = lights up
  if(m==14 || m==15){ vec3 hi = max(s - 0.5, 0.0) * 2.0; return clamp(b * s * 2.0 + (1.0 - b) * hi * hi * 0.3, 0.0, 1.0); }
  return s;
}
`;

export const BLEND_MODES = [
  ['Normal', 0], ['Multiplicar', 1], ['Tela', 2], ['Sobrepor', 3], ['Luz suave', 4],
  ['Adicionar', 5], ['Subtrair', 6], ['Subexpor cor', 7], ['Superexpor cor', 8],
  ['Escurecer', 9], ['Clarear', 10], ['Diferença', 11], ['Cor', 12], ['Luminosidade', 13], ['Iluminação (luz e sombra)', 14], ['Luz adicional (soma luzes)', 15],
];

// Vertex shader that rasterizes the mesh in UV space (texture space).
export const UV_VERT = /* glsl */ `
attribute float partId;
varying vec3 vPos;
varying vec3 vNrm;
varying vec2 vUv;
varying float vPart;
void main(){
  vPos = position; vNrm = normal; vUv = uv; vPart = partId;
  gl_Position = vec4(uv*2.0-1.0, 0.0, 1.0);
}
`;

export const PARTS_FN = /* glsl */ `
uniform sampler2D uParts;
vec4 partState(float pid){ int id=int(pid+0.5); return texelFetch(uParts, ivec2(id%256, id/256), 0); }
`;

export const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
