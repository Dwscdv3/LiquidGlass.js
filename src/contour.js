// The API radius is the nominal circular radius. Extend each shoulder by a
// fraction of it, raising the superellipse power so its 45° intercept stays
// put. This is a fit, not Apple's implementation. A fully round end has no
// free shoulder, so the same calculation naturally preserves a capsule.
export function cornerGeometry(width, height, radius, smoothing = 0.55) {
  const limit = Math.min(width, height) * 0.5;
  const r = Math.max(0, Math.min(limit, radius));
  const span = Math.min(limit, r * (1 + Math.max(0, Math.min(1, smoothing))));
  const power = span <= r ? 2 : -Math.LN2 / Math.log1p((-r * (1 - Math.SQRT1_2)) / span);
  return { span, power };
}
export function cssContour(width, height, radius, smoothing = 0.55) {
  return cornerGeometry(
    width,
    height,
    radius,
    CSS.supports('corner-shape', 'superellipse(1.5)') ? smoothing : 0
  );
}
export function applyContour(node, { span, power }) {
  node.style.borderRadius = span + 'px';
  node.style.cornerShape = power === 2 ? 'round' : 'superellipse(' + Math.log2(power) + ')';
}
export function radiusOf(host, width, height) {
  const raw = getComputedStyle(host).borderTopLeftRadius.split(' ')[0];
  return Math.min(
    Math.min(width, height) / 2,
    (parseFloat(raw) || 0) * (raw.endsWith('%') ? Math.min(width, height) / 100 : 1)
  );
}

// Keep the same boundary and normal in the SVG maps, the HDR rim shader and
// the two optional GPU demo backdrops. The Lp gradient converts implicit
// distance to a first-order distance in pixels along the surface normal.
export const contourWGSL = `
fn contour(pos:vec2f,size:vec2f,r:f32,n:f32)->vec3f{
  let q=abs(pos)-.5*size+r;
  let edge=max(q,vec2f(0));
  let axis=select(vec2f(0,1),vec2f(1,0),q.x>q.y);
  if(min(q.x,q.y)<=0.){return vec3f(sign(pos)*axis,r-max(q.x,q.y));}
  let len=pow(dot(pow(edge,vec2f(n)),vec2f(1)),1./n);
  let g=pow(edge/max(len,.0001),vec2f(n-1.));
  return vec3f(sign(pos)*g,r-len)/max(length(g),.0001);
}
`;
