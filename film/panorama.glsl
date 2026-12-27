#version 300 es
precision highp float;
uniform vec2 pixels;
uniform sampler2D picture0, picture1, picture2;
uniform float time,change,shade,night,blackout;
uniform vec2 aperture;
out vec4 pixel;
float hash(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float stars(vec2 p,float grid,float density) {
  vec2 id=floor(p*grid);
  vec2 o=vec2(.17)+.66*vec2(hash(id+.65),hash(id.yx-1.6));
  vec2 d=(fract(p*grid)-o);
  float j=hash(id-3.);
  float l=length(d);
  float shape=exp(-l*l*520.)+.11*exp(-l*l*36.);
  return step(1.-density,j)*shape*(.55+.45*sin(1.9*time+120.*j));
}
vec2 cover(vec2 uv, float centre, float zoom) {
  vec2 span=vec2((749./2098.)*pixels.x/pixels.y,1.)/zoom;
  return (uv-.5)*span+vec2(mix(centre,.5,span.x),.5);
}
// The oncoming wave is a transparent layer above the real toolbar.
// Distort only a narrow, rounded lip. The interior matches the coast
// framing and the pan velocity at the cut to the tab bar.
vec4 opening(vec2 uv) {
  float scale=min(pixels.x,pixels.y);
  vec2 d=(uv-vec2(.5,aperture.x))*pixels/scale;
  float r=aperture.y;
  float depth=r-length(d);
  if(depth*scale < -1.) return vec4(0.);
  vec2 n=d/max(.00001,length(d));
  float w=clamp(.36*r,.001,.063);
  float edge=clamp(1.-depth/w,0.,1.);
  float bend=1.-sqrt(max(0.,1.-edge*edge));
  float zoom=1.04+.024*time+.195*(1.-smoothstep(-.71,-.03,time));
  vec2 offset=.94*w*bend*n*scale/pixels;
  vec2 q=cover(uv-offset,.40+.03*time,zoom);
  vec2 split=vec2(749./2098.,1.)*n*.0028*bend;
  vec3 c=vec3(texture(picture0,q-split).r,texture(picture0,q).g,texture(picture0,q+split).b);
  float beam=pow(abs(dot(n,vec2(.6,.8))),6.);
  float gloss=.29+.71*beam;
  c*=1.-.38*edge*edge;
  c+=vec3(.39,.77,1.)*bend*gloss;
  c+=vec3(.58,.89,1.)*gloss*exp(-abs(depth-.007)*390.);
  c+=vec3(1.,.71,.95)*gloss*.78*exp(-abs(depth-.0017)*760.);
  c+=(hash(gl_FragCoord.xy)-.5)*.006;
  float alpha=smoothstep(-.85,.85,depth*scale);
  return vec4(c*alpha,alpha);
}
vec3 lake(vec2 uv) {
  float t=time-2.68;
  vec2 q=cover(uv,.645+.014*sin(t*.46),1.012+.005*t);
  q.y-=.177*smoothstep(5.,8.4,t);
  vec3 c=texture(picture2,q).rgb;
  c*=1.-.34*smoothstep(.0,.19,-q.y);
  float gray=dot(c,vec3(.27,.59,.14));
  vec3 blue=vec3(.013,.025,.080)+vec3(.105,.29,.61)*pow(gray,1.23);
  blue+=vec3(.01,.057,.135)*smoothstep(.55,.9,q.y);
  float l=clamp((q.y+.15)*1.85,0.,1.);
  vec3 sky=mix(vec3(.013,.025,.117),vec3(.095,.29,.59),l);
  sky+=vec3(.18,.055,.084)*l*l;
  vec2 world=(uv-.5)*pixels/min(pixels.x,pixels.y);
  vec2 s=world+vec2(.11,.019)*night;
  float starlight=.94*stars(s,29.,.18)+.73*stars(s,47.,.17)+.43*stars(s,109.,.20);
  float dust=exp(-15.*pow(abs(s.x*.42-s.y-.39),2.));
  sky+=vec3(.115,.09,.16)*dust;
  sky+=vec3(.86,.92,1.)*starlight*(1.+dust);
  float ridge=smoothstep(.56,.7,c.g)*smoothstep(.53,.66,c.r)*(1.-smoothstep(.3,.398,q.y));
  ridge=max(ridge,1.-smoothstep(0.,.14,q.y));
  blue=mix(blue,sky,ridge);
  return mix(c,blue,night);
}
void main() {
  vec2 uv=vec2(gl_FragCoord.x/pixels.x,1.-gl_FragCoord.y/pixels.y);
  if(aperture.y>0.){
    pixel=opening(uv);
    return;
  }
  float tall=step(pixels.x,pixels.y);
  float prog=fract(change);
  float wave=sin(3.14159265*prog);
  float band=uv.x+uv.y*.27+sin(uv.y*4.)*.035;
  float edge=1.65*prog-.19;
  float veil=1.-smoothstep(edge-.17,edge+.17,band);
  vec2 warp=vec2(.036,-.012)*exp(-230.*(band-edge)*(band-edge))*wave;
  vec2 a=cover(uv+warp,.40+.03*time,1.04+.024*time);
  vec2 b=cover(uv-warp,.786+.029*(time-2.),1.09-.026*(time-1.25));
  vec3 c=change<1.?mix(texture(picture0,a).rgb,texture(picture1,b).rgb,veil)
      :mix(texture(picture1,b).rgb,lake(uv-warp),change==2.?1.:veil);
  c+=wave*(.06*exp(-360.*(band-edge)*(band-edge))+.22*exp(-19100.*(band-edge)*(band-edge)));
  // Flag the surf and sunlit sand as the rail enters. Keep the active
  // label's real accent color, including the glass that passes over it.
  float rail=smoothstep(.0,.32,time)*(1.-smoothstep(2.71,3.51,time));
  c*=1.-.53*rail*smoothstep(.21,.66,uv.y);
  float sun=1.-smoothstep(.0,.76,uv.x);
  c*=1.-shade*mix(sun*.83,.32+.19*(1.-uv.y),tall);
  c*=1.-smoothstep(8.,8.62,time)*.31*exp(-15.*pow(abs(uv.y-.36),2.))*(1.-night);
  c*=1.-.16*smoothstep(.0,.4,time)*smoothstep(.28,.81,length(uv-.5));
  c=mix(c,vec3(.02,.028,.077),blackout);
  pixel=vec4(c+(hash(gl_FragCoord.xy)-.5)*.006,1.);
}
