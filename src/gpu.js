// Shared across lenses, with a single device request even when several mount at once.
let pending;
export function requestDevice() {
  if (!pending)
    pending = (async () => {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) throw Error('无可用 WebGPU 适配器');
      const device = await adapter.requestDevice();
      device.lost.then(() => {
        pending = null;
      });
      return device;
    })().catch((e) => {
      pending = null;
      throw e;
    });
  return pending;
}

export function configureGPU(
  canvas,
  device,
  { extended = true, opaque = false, readable = false, colorSpace = 'srgb-linear' } = {}
) {
  const context = canvas.getContext('webgpu');
  if (!context) throw Error('WebGPU 上下文不可用');
  context.configure({
    device,
    colorSpace,
    format: 'rgba16float',
    alphaMode: opaque ? 'opaque' : 'premultiplied',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | (readable ? GPUTextureUsage.COPY_SRC : 0),
    toneMapping: { mode: extended ? 'extended' : 'standard' },
  });
  return context;
}

export function clearGPU(device, ctx, level, alpha = 1, read = false) {
  const texture = ctx.getCurrentTexture();
  const encoder = device.createCommandEncoder();
  const c = level * alpha;
  encoder
    .beginRenderPass({
      colorAttachments: [
        {
          view: texture.createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: [c, c, c, alpha],
        },
      ],
    })
    .end();
  let buf;
  if (read) {
    buf = device.createBuffer({ size: 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    encoder.copyTextureToBuffer({ texture }, { buffer: buf }, [1, 1, 1]);
  }
  device.queue.submit([encoder.finish()]);
  return buf;
}

export async function readFirstChannel(buffer) {
  await buffer.mapAsync(GPUMapMode.READ);
  try {
    const bits = new Uint16Array(buffer.getMappedRange())[0];
    // Our tests write only positive, normal float16 values or zero.
    return bits ? (1 + (bits & 1023) / 1024) * 2 ** ((bits >> 10) - 15) : 0;
  } finally {
    buffer.unmap();
    buffer.destroy();
  }
}
