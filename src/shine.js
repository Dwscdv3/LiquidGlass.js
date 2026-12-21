import { requestDevice, configureGPU } from './gpu.js';
import { contourWGSL } from './contour.js';

const program = `
${contourWGSL}
struct Params { size:vec2f, radius:f32, strength:f32, focus:vec2f, peak:f32, energy:f32, power:f32, dark:f32, rimScale:f32, rimAA:f32 }
@group(0) @binding(0) var<uniform> p: Params;
struct Vertex { @builtin(position) position:vec4f, @location(0) uv:vec2f }
@vertex fn vertex(@builtin(vertex_index) i:u32) -> Vertex {
  let uv = vec2f(f32((i<<1u)&2u), f32(i&2u));
  return Vertex(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0,1),uv);
}
@fragment fn fragment(v:Vertex) -> @location(0) vec4f {
  let pos = (v.uv-.5)*p.size;
  let field=contour(pos,p.size,p.radius,p.power);
  let d=field.z/p.rimScale;
  if (d>15. || field.z<-.5) { return vec4f(0); }
  let normal=field.xy;
  if (p.dark > 0.) {
    let facing = min(1.,abs(normal.x+normal.y)*.70710678);
    let s = max(vec2f(0.),vec2f(d)-p.rimAA*vec2f(.81,.09)/p.rimScale);
    let t = (s-.31)/select(vec2f(.625),vec2f(.39),s<vec2f(.31));
    let alpha = (.007+.185*facing)*dot(exp(-t*t),vec2f(.5))*p.strength;
    return vec4f(vec3f(alpha),alpha);
  }
  let l = normalize(vec2f(-.54,-.842)+(p.focus-.5)*p.energy*.85);
  let facing = dot(normal,l);
  let light = pow(abs(facing),2.6)*select(.82,1.,facing>0.);
  let u = (d-.87)/(.50+.65*light);
  let rim = (.17+.74*light)*exp(-u*u) + (.045+.15*light)*exp(-max(0.,d)*.43);
  let glint = p.energy*exp(-length((v.uv-p.focus)*p.size)/48.)*exp(-abs(d-1.)*.6);
  let alpha = clamp((rim+.85*glint)*p.strength,0.,1.);
  return vec4f(vec3f(p.peak*alpha),alpha);
}`;
const pipelines = new WeakMap();

export async function gpuShine(canvas, onLost) {
  const device = await requestDevice();
  const ctx = configureGPU(canvas, device);
  if (ctx.getConfiguration && ctx.getConfiguration()?.colorSpace !== 'srgb-linear') {
    ctx.unconfigure();
    throw Error('缺少线性 WebGPU 画布');
  }
  if (!pipelines.has(device)) {
    const module = device.createShaderModule({ code: program });
    pipelines.set(
      device,
      device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module, entryPoint: 'vertex' },
        fragment: { module, entryPoint: 'fragment', targets: [{ format: 'rgba16float' }] },
      })
    );
  }
  const pipeline = await pipelines.get(device);
  const buffer = device.createBuffer({
    size: 48,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer } }],
  });
  let lost = onLost;
  device.lost.then(() => lost?.());
  return {
    paint(
      w,
      h,
      r,
      strength,
      x,
      y,
      peak,
      energy,
      power = 2,
      dark = false,
      { rimScale = 1, rimAA = 0 } = {}
    ) {
      const ratio = Math.min(
        2,
        devicePixelRatio,
        Math.sqrt(2000000 / (w * h)),
        device.limits.maxTextureDimension2D / Math.max(w, h)
      );
      const width = Math.max(1, Math.round(w * ratio)),
        height = Math.max(1, Math.round(h * ratio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      device.queue.writeBuffer(
        buffer,
        0,
        new Float32Array([w, h, r, strength, x, y, peak, energy, power, +dark, rimScale, rimAA])
      );
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: ctx.getCurrentTexture().createView(),
            loadOp: 'clear',
            clearValue: [0, 0, 0, 0],
            storeOp: 'store',
          },
        ],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },
    dispose() {
      lost = null;
      buffer.destroy();
      ctx.unconfigure();
    },
  };
}
