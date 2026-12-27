#version 300 es
precision highp float;
uniform vec2 pixels;
uniform float time;
uniform vec3 orb;
uniform float swarm;
uniform float day;
uniform float ink;
uniform float closeup;
out vec4 pixel;

float sq(float x) { return x*x; }
float bell(float x) {return exp(-x*x);}
float hash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}

vec3 paper(vec2 p,float t){
  float tall=step(pixels.x,pixels.y);
  vec2 uv=p/mix(vec2(1.78,1.),vec2(1.,1.78),tall);
  float u=uv.x-.17*uv.y;
  float v=uv.y+.21*uv.x;
  float d=length(vec2(u,.86*v))-.52+.108*sin(5.7*u+1.9*v+t*.62)+.086*v;
  vec3 base=mix(vec3(.97,.98,1.),vec3(.63,.785,1.),smoothstep(.06,.66,length(uv)));
  vec3 glass=mix(vec3(.33,.64,1.),vec3(.745,.46,.95),smoothstep(-.55,.44,v+.21*cos(5.*u+t)));
  glass=mix(glass,vec3(1.,.645,.63),smoothstep(.28,.58,u-.57*v));
  float hue=smoothstep(.24,.56,length(uv));
  vec3 paper=mix(base,glass,hue*(.42+.31*bell((d-.04)*16.)));
  float lines=.5+.5*sin(d*369.+4.*u);
  paper+=vec3(.17,.14,.105)*(bell((d+.028)*46.)+.36*lines*bell(d*14.));
  paper+=vec3(.29,.26,.16)*bell(d*224.);
  paper-=vec3(.16,.096,.020)*(bell((d-.031)*28.)+.47*bell((d-.009)*218.));
  float f=uv.y+.39*cos(uv.x*3.-.25*t)-.082;
  float a=bell((f+.015)*24.)+.6*bell((f+.052)*209.);
  paper+=vec3(.16,.19,.21)*a*hue;
  paper=mix(paper,vec3(.99,.986,1.),.62*closeup*bell(length(uv*vec2(1.,.6))*2.));
  return paper;
}
// The stage is lit by broad ribbons and thin, ruled caustics. Their
// different depths give the glass DOM controls moving edges to refract.
vec3 studio(vec2 p){
  float t=time;
  float tall=step(pixels.x,pixels.y);
  vec2 q=p;
  float sweep=smoothstep(2.9,5.4,t)-smoothstep(8.,11.,t);
  q.x+=.38-.82*sweep+.345*tall*smoothstep(3.95,4.75,t)*(1.-smoothstep(6.15,7.72,t));
  q.y+=.08*sin(.82*t+.4);
  vec3 c=vec3(.013,.023,.076);
  c+=vec3(.034,.06,.19)*bell((p.y+.36)*1.3);
  c+=vec3(.045,.027,.094)*bell(.8+p.x+.5*sin(.49*t));

  float a=q.x*.92+q.y*.39;
  float b=q.y*.92-q.x*.39;
  float d=b+.25+.155*sin(3.25*a+t*.63)+.095*sin(4.*a-t*.76)+.07*a*a;
  float f=d+.16*cos(a*3.2+t*.61);
  c+=vec3(.09,.025,.22)*bell((f+.085)*5.);
  c+=vec3(.09,.25,.83)*bell((f+.04)*10.);
  c+=vec3(.04,.37,.66)*bell((f-.02)*28.);
  c+=vec3(.33,.76,.9)*bell((f-.036)*158.);
  c+=vec3(.38,.39,.67)*bell((f-.045)*480.);
  float z=sin(d*291.+2.2*sin(3.5*a+t)+.6*sin(6.*a-t));
  c+=vec3(.098,.13,.23)*bell((f+.02)*12.)*pow(.5+.5*z,3.);

  float k=q.x+.3*cos(3.2*q.y-.6*t)+.22*q.y;
  float h=q.y-.8*sin(1.5*k+.58*sin(t*.6))+.05*sin(k*7.5-t*.9);
  float rim=h+.25+.1*sin(t*.35);
  float fade=1.-smoothstep(-.13,.7,q.x-.7*sweep-.15*tall);
  vec3 tint=mix(vec3(.08,.4,1.),vec3(1.,.39,.53),smoothstep(-.52,.26,q.y+.15*cos(t*.9+a)));
  c+=fade*tint*(.5*bell((rim-.03)*4.)+.62*bell((rim-.02)*15.));
  c+=fade*vec3(.88,.83,.95)*(.95*bell(rim*65.)+.55*bell((rim+.025)*190.));
  c*=1.-fade*.82*smoothstep(.01,.10,-rim)*bell((rim+.1)*4.);
  c+=fade*vec3(.035,.085,.44)*bell((rim+.14)*9.);
  c+=fade*vec3(.17,.27,.64)*bell((rim+.15)*9.)*pow(.5+.5*cos(274.*rim+.4*cos(20.*k)),5.);

  float arc=length((q-vec2(.04+.1*cos(.8*t),-.83-.13*sin(.31*t)))*vec2(.78,1.))-.515;
  vec3 under=vec3(.012,.022,.14)+vec3(.035,.13,.72)*bell((arc+.025)*7.)+vec3(.14,.44,.8)*bell(arc*25.);
  under+=vec3(.54,.15,.52)*bell((arc+.09)*13.)*smoothstep(-.5,.5,q.x);
  c=mix(c,under,1.-smoothstep(-.003,.003,arc));
  c+=mix(vec3(.18,.64,.97),vec3(1.,.62,.45),smoothstep(-.22,.38,q.x))*
    (.76*bell(arc*90.)+.43*bell((arc-.014)*285.)+.18*bell((arc-.033)*152.));
  c+=vec3(.095,.135,.49)*bell((arc-.026)*10.);
  float upper=q.y+.21*q.x+.22*cos(3.*q.x+.38*t)-.67+.12*tall;
  c+=vec3(.21,.22,.64)*bell(upper*6.);
  c+=vec3(.23,.53,.92)*bell((upper-.013)*18.);
  c+=vec3(.42,.58,.94)*bell((upper+.025)*67.);
  // Taper the reflected ribbons under the title.
  float mask=1.-smoothstep(3.18,4.35,t);
  c*=1.-.83*mask*smoothstep(-.26,.22,mix(p.x,-p.y,tall));
  float caption=smoothstep(8.32,9.04,t)*(1.-smoothstep(10.84,11.43,t));
  float textArea=bell(pow(abs(p.x)*1.93,2.))*bell((p.y-mix(.272,.365,tall))*7.3);
  c/=1.+3.2*textArea*caption;
  if(ink>0.){
    float edge=pow(smoothstep(.02,1.,length(p)),2.);
    c=mix(vec3(.02,.028,.077),c,ink*(.052+.43*edge));
  }
  if(day>0.) c=mix(c,paper(p,t-28.),day);
  return c;
}

vec3 reflectors(vec3 v) {
  float y=v.y-.19*v.x;
  float u=v.x+.18*v.y;
  vec3 c=vec3(.008,.018,.08)+vec3(.04,.11,.28)*max(0.,v.y);
  float strip=smoothstep(.68,.81,y)*smoothstep(.09,.22,-u)*(1.-smoothstep(.49,.68,v.z));
  c+=vec3(.84,.93,1.)*1.48*strip;
  c+=vec3(.87,.95,1.)*1.75*bell((y-.82)*29.)*smoothstep(.13,.3,-u);
  c+=vec3(.63,.79,1.)*1.6*bell((u+.79)*12.)*smoothstep(-.35,.42,y);
  c+=vec3(1.,.93,.89)*2.6*bell((y+.78)*23.)*smoothstep(-.12,.34,u);
  c+=vec3(.22,.55,1.)*1.35*bell((v.x-.92)*24.);
  c+=vec3(.67,.33,.97)*bell((v.x+.62)*25.)*bell((y-.3)*3.);
  c+=vec3(.35,.7,1.)*bell((v.z+.88)*12.);
  return c;
}

// Closed form front and back intersections of a dielectric sphere.
// Refract both interfaces, then trace the first internal reflection.
vec3 throughGlass(vec3 hit, float eta, vec2 centre, float radius) {
  vec3 inside=refract(vec3(0.,0.,-1.),hit,1./eta);
  vec3 back=hit-2.*dot(hit,inside)*inside;
  vec3 outgoing=refract(inside,-back,eta);
  vec2 samplePos=centre+radius*(back.xy+outgoing.xy*(1.58+back.z)/max(.27,-outgoing.z));
  vec3 scene=studio(samplePos);
  vec3 bounce=reflect(inside,back);
  vec3 other=back-2.*dot(back,bounce)*bounce;
  vec3 exitRay=refract(bounce,-other,eta);
  float f=.065+.935*pow(1.-clamp(-dot(hit,inside),0.,1.),5.);
  return mix(scene,reflectors(outgoing),smoothstep(-.42,.08,outgoing.z))*(1.-f)
        +reflectors(exitRay)*(.08+.24*f);
}

vec3 lens(vec3 base, vec2 p, vec2 centre, float radius, float warp){
  if(radius<.001)return base;
  vec2 dir=(p-centre)/radius;
  dir*=vec2(1.+warp,1.-warp);
  dir.y+=.04*warp*dir.x;
  float l=length(dir);
  float aa=1.05/(radius*min(pixels.x,pixels.y));
  if(l>1.+aa)return base;
  vec3 n=normalize(vec3(dir,sqrt(max(.00001,1.-l*l))));
  float F=.042+.958*pow(1.-n.z,5.);
  vec3 reflection=reflectors(reflect(vec3(0.,0.,-1.),n));
  vec3 a=throughGlass(n,1.435,centre,radius);
  vec3 b=throughGlass(n,1.455,centre,radius);
  vec3 c=throughGlass(n,1.48,centre,radius);
  vec3 transmit=vec3(a.r,b.g,c.b);
  vec3 color=mix(transmit,reflection,F);
  color+=reflection*(.225+.21*pow(l,3.));
  color+=vec3(.32,.74,1.)*bell((l-.974)*100.)*(.18+.75*sq(dir.x-dir.y));
  color+=vec3(1.,.73,.74)*bell((l-.943)*225.)*max(0.,-dir.y)*.56;
  color+=vec3(.35,.4,.8)*pow(l,4.)*.16;
  return mix(base,color,1.-smoothstep(1.-aa,1.+aa,l));
}

void main(){
  vec2 p=(gl_FragCoord.xy-.5*pixels)/min(pixels.x,pixels.y);
  vec3 c=studio(p);
  float t=time;
  if(orb.z>0.){
    float fall=exp(-2.4*t)*sin(11.*t);
    vec2 o=orb.xy;
    float r=orb.z;
    c=lens(c,p,o+vec2(-1.16-.08*cos(t),.61+.16*sin(1.7*t))*r,r*.155*swarm,.018*sin(6.*t));
    c=lens(c,p,o+vec2(-.68-.13*sin(t),1.08+.25*sin(.86*t))*r,r*.063*swarm,0.);
    c=lens(c,p,o+vec2(.54+.28*sin(.68*t),-1.17-.17*cos(1.4*t))*r,r*.2*swarm,.012*cos(5.*t));
    c=lens(c,p,o+vec2(.91+.2*sin(.76*t),-.88+.11*sin(2.6*t))*r,r*.065*swarm,0.);
    c=mix(lens(c,p,o,r,.094*fall+.012*sin(3.*t)),c,smoothstep(3.78,4.055,t));
  }
  c+=vec3((hash(gl_FragCoord.xy)-.5)*.009);
  pixel=vec4(c,1.);
}
