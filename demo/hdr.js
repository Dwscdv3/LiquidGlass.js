import { requestDevice, configureGPU, clearGPU, readFirstChannel } from '../src/gpu.js';

export { white4x } from '../src/white.js';

export function draw2D(canvas, level) {
  const opts = { colorSpace: 'srgb-linear', colorType: 'float16', toneMapping: { mode: 'extended' } };
  const ctx = canvas.getContext('2d', opts);
  const settings = ctx.getContextAttributes?.();
  const data = new Float16Array(canvas.width * canvas.height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = level;
    data[i + 3] = 1;
  }
  const fmt = { colorSpace: 'srgb-linear', pixelFormat: 'rgba-float16' };
  ctx.putImageData(new ImageData(data, canvas.width, canvas.height, fmt), 0, 0);
  return { mode: settings?.toneMapping?.mode, value: ctx.getImageData(0, 0, 1, 1, fmt).data[0] };
}

export async function drawGPU(canvas, level, opts = {}) {
  const device = await requestDevice();
  const ctx = configureGPU(canvas, device, { ...opts, readable: true });
  const value = await readFirstChannel(clearGPU(device, ctx, level, opts.alpha, true));
  const config = ctx.getConfiguration?.();
  return { mode: config?.toneMapping?.mode, space: config?.colorSpace, value };
}
