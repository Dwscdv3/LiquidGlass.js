import { requestDevice } from '../src/gpu.js';
import { contourWGSL } from '../src/contour.js';

function parameters(surface, glass) {
  const a = surface.getBoundingClientRect(),
    b = glass.host.getBoundingClientRect();
  const { refraction, bezel, blur, saturation } = glass.options;
  const m = glass.face ?? [1, 0, 0, 1, 0, 0];
  return new Float32Array([
    a.width,
    a.height,
    b.left - a.left + m[4],
    b.top - a.top + m[5],
    b.width,
    b.height,
    (glass.size[2] * b.width) / glass.size[0],
    refraction * (glass.refractionGain ?? 1),
    bezel,
    blur,
    saturation,
    glass.contour.power,
    m[0],
    m[1],
    m[2],
    m[3],
  ]);
}

const wgsl = `
${contourWGSL}
struct Params { screen:vec2f, origin:vec2f, size:vec2f, r:f32, thickness:f32, bezel:f32, blur:f32, saturation:f32, power:f32, basis:vec4f }
@group(0) @binding(0) var<uniform> p:Params;
@group(0) @binding(1) var tex:texture_2d<f32>;
@group(0) @binding(2) var smp:sampler;
struct V { @builtin(position) pos:vec4f, @location(0) uv:vec2f }
@vertex fn vert(@builtin(vertex_index) i:u32) -> V {
  let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return V(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0,1),uv);
}
fn sampleColor(pt:vec2f)->vec3f {return textureSampleLevel(tex,smp,pt/p.screen,0.).rgb;}
@fragment fn frag(v:V) -> @location(0) vec4f {
  let pt=v.uv*p.screen;
  let m=p.basis;
  let inverse=mat2x2f(m.w,-m.y,-m.z,m.x);
  let local=inverse*(pt-p.origin-.5*p.size)/(m.x*m.w-m.y*m.z);
  let field=contour(local,p.size,p.r,p.power);
  let d=field.z;
  if(d<0.) {return vec4f(sampleColor(pt),1);}
  let normal=field.xy;
  let t=clamp(d/p.bezel,0.,1.);
  let s=pow(1.-t*t,1.5);
  let off=(.78+.22*sqrt(1.-s*s))*tan(asin(s)-asin(s/1.5));
  let src=pt-mat2x2f(m.xy,m.zw)*normal*off*p.thickness;
  var c=sampleColor(src);
  if(p.blur>.01) {
    for(var i=1;i<=32;i++) {
      let a=2.399963*f32(i);
      let len=sqrt(-2.*log(1.-f32(i)/33.))*p.blur;
      c+=sampleColor(src+vec2f(cos(a),sin(a))*len);
    }
    c/=33.;
  }
  let g=dot(c,vec3f(.2126,.7152,.0722));
  return vec4f(mix(vec3f(g),c,p.saturation),1);
}`;

export async function gpuBackdrop(surface, glass, html, failed) {
  const device = await requestDevice();
  const canvas = document.createElement('canvas');
  if (html && (!('content' in canvas) || !device.queue.drawElementImageToTexture))
    throw Error('此浏览器不支持 HTML-in-Canvas');
  if (html) canvas.setAttribute('content', 'drawable');
  const ctx = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'opaque' });
  const module = device.createShaderModule({ code: wgsl });
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'vert' },
    fragment: { module, entryPoint: 'frag', targets: [{ format }] },
  });
  const uniform = device.createBuffer({
    size: 64,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  let texture,
    group,
    dead = false,
    mounted = false,
    timer;
  canvas.className = 'scene-canvas';
  function allocate(width, height) {
    if (texture?.width === width && texture.height === height) return;
    texture?.destroy();
    texture = device.createTexture({
      size: [width, height],
      format: 'rgba8unorm',
      usage:
        GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: texture.createView() },
        { binding: 2, resource: sampler },
      ],
    });
  }
  function draw() {
    if (dead || !texture || !surface.clientWidth) return;
    device.queue.writeBuffer(uniform, 0, parameters(surface, glass));
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: ctx.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: [0, 0, 0, 1],
        },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  function paint() {
    if (dead || !canvas.clientWidth) return;
    try {
      // Chrome 159 exposes the backing-store size on the canvas, while
      // earlier HTML-in-Canvas builds exposed dimensions on the snapshot.
      const image = canvas.getElementImageDefaultSize?.(surface) ?? canvas.captureElementImage(surface);
      const width = Math.ceil(image.width),
        height = Math.ceil(image.height);
      image.close?.();
      if (!width || !height) return;
      allocate(width, height);
      device.queue.drawElementImageToTexture({ source: surface }, { texture, size: { width, height } });
      canvas.updateElementGeometry(surface, {
        canvasTransform: new DOMMatrix(),
        preserveHitTestOrder: true,
      });
      draw();
      clearTimeout(timer);
      if (!canvas.dataset.painted) canvas.dataset.painted = 'true';
    } catch (e) {
      failed(e);
    }
  }
  function update() {
    if (dead || !canvas.clientWidth) return;
    const ratio = Math.min(2, devicePixelRatio);
    const width = Math.round(canvas.clientWidth * ratio),
      height = Math.round(canvas.clientHeight * ratio);
    if (width !== canvas.width || height !== canvas.height) {
      canvas.width = width;
      canvas.height = height;
    }
    if (html) {
      canvas.requestPaint();
      return;
    }
    const source = surface.querySelector('.art');
    allocate(source.width, source.height);
    device.queue.copyExternalImageToTexture({ source }, { texture }, [source.width, source.height]);
    draw();
    canvas.dataset.painted = 'true';
  }
  device.lost.then(() => {
    if (!dead) failed(Error('WebGPU 设备已断开'));
  });
  return {
    mount() {
      mounted = true;
      if (html) {
        surface.replaceWith(canvas);
        surface.setAttribute('drawable', '');
        canvas.append(surface);
        canvas.onpaint = paint;
        timer = setTimeout(() => failed(Error('HTML-in-Canvas 绘制超时')), 3000);
      } else {
        surface.after(canvas);
        canvas.style.pointerEvents = 'none';
      }
      update();
    },
    draw,
    update,
    dispose() {
      dead = true;
      clearTimeout(timer);
      if (html && mounted) {
        canvas.onpaint = null;
        surface.removeAttribute('drawable');
        canvas.replaceWith(surface);
      }
      texture?.destroy();
      uniform.destroy();
      ctx.unconfigure();
      canvas.remove();
    },
  };
}

const vert = `#version 300 es
out vec2 uv;
void main() {
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*vec2(2,-2)+vec2(-1,1),0,1);
}`;
const frag = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D shot;
uniform vec4 scene,lens,material,basis;
vec3 sampleColor(vec2 pt){return texture(shot,pt/scene.xy).rgb;}
void main(){
  vec2 pos=(uv-.5)*lens.xy;
  vec2 q=abs(pos)-lens.xy*.5+lens.z;
  vec2 edge=max(q,vec2(0));
  float n=material.w;
  float len=pow(dot(pow(edge,vec2(n)),vec2(1)),1./n);
  vec2 g=pow(edge/max(len,.0001),vec2(n-1.));
  float d=(lens.z-len-min(max(q.x,q.y),0.))/(len>.0001?length(g):1.);
  vec2 normal=sign(pos)*(len>.0001?normalize(g):(q.x>q.y?vec2(1,0):vec2(0,1)));
  float t=clamp(d/material.x,0.,1.);
  float s=pow(1.-t*t,1.5);
  float offset=(.78+.22*sqrt(1.-s*s))*tan(asin(s)-asin(s/1.5));
  vec2 src=scene.zw+.5*lens.xy+mat2(basis.xy,basis.zw)*(pos-normal*offset*lens.w);
  vec3 c=sampleColor(src);
  if(material.y>.01) {
    for(int i=1;i<=32;i++) {
      float a=2.399963*float(i);
      float r=sqrt(-2.*log(1.-float(i)/33.))*material.y;
      c+=sampleColor(src+vec2(cos(a),sin(a))*r);
    }
    c/=33.;
  }
  color=vec4(mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,material.z),1.);
}`;

export function snapshotBackdrop(surface, glass, failed, report) {
  if (!window.html2canvas) throw Error('html2canvas 未加载，请先安装演示依赖');
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) throw Error('WebGL2 不可用');
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  const locations = ['scene', 'lens', 'material', 'basis'].map((k) => gl.getUniformLocation(program, k));
  let dead = false,
    ready = false,
    updating = false,
    pending = false;
  function draw() {
    if (!ready || dead || !surface.clientWidth) return;
    const data = parameters(surface, glass);
    const width = Math.round(glass.host.clientWidth * devicePixelRatio),
      height = Math.round(glass.host.clientHeight * devicePixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    locations.forEach((loc, i) => gl.uniform4fv(loc, data.subarray(i * 4, i * 4 + 4)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  async function update() {
    if (dead || !surface.clientWidth) return;
    if (updating) {
      pending = true;
      return;
    }
    updating = true;
    try {
      const start = performance.now();
      const source = await window.html2canvas(surface, {
        logging: false,
        scale: Math.min(devicePixelRatio, 2),
        backgroundColor: '#ffffff',
        allowTaint: false,
      });
      if (dead) return;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      ready = true;
      draw();
      canvas.dataset.painted = 'true';
      report(Math.round(performance.now() - start));
    } catch (e) {
      if (!dead) failed(e);
    } finally {
      updating = false;
      if (pending) {
        pending = false;
        update();
      }
    }
  }
  return {
    mount() {
      glass.external.append(canvas);
      update();
    },
    draw,
    update,
    dispose() {
      dead = true;
      gl.deleteTexture(tex);
      gl.deleteProgram(program);
      canvas.remove();
    },
  };
}
