// Themes are scoped. Only the demo chooses to persist a user's preference.
const modes = ['auto', 'light', 'dark'];
let system;
const roots = new Map();
const subscriptions = new Set();
function systemDark() {
  return (system ??= matchMedia('(prefers-color-scheme: dark)'));
}
export function setTheme(host, mode = 'auto') {
  if (!modes.includes(mode)) throw RangeError('Theme must be auto, light or dark');
  host.setAttribute('data-lg-theme', mode);
  update();
}
export function resolveTheme(host, mode = 'inherit') {
  if (mode === 'inherit') {
    let parent = host?.closest('[data-lg-theme]');
    for (
      let shadow = host?.getRootNode?.()?.host;
      !parent && shadow;
      shadow = shadow.getRootNode()?.host
    )
      parent = shadow.closest('[data-lg-theme]');
    const choice = parent?.dataset.lgTheme;
    mode = modes.includes(choice) ? choice : 'auto';
  }
  return mode === 'auto' ? (systemDark().matches ? 'dark' : 'light') : mode;
}
function update() {
  for (const sync of subscriptions) sync();
}
// A single attribute observer for all live glass surfaces. In particular, a
// popover rendered outside the initiating subtree keeps its original theme.
export function watchTheme(host, mode, signal, apply) {
  let last;
  function sync() {
    const next = resolveTheme(host, typeof mode === 'function' ? mode() : mode);
    if (next !== last) {
      last = next;
      apply(next);
    }
  }
  if (!subscriptions.size) systemDark().addEventListener('change', update);
  const watched = [document];
  for (let root = host.getRootNode(); root?.host; root = root.host.getRootNode()) watched.push(root);
  for (const root of watched) {
    if (!roots.has(root)) {
      const observer = new MutationObserver(update);
      observer.observe(root, { attributes: true, subtree: true, attributeFilter: ['data-lg-theme'] });
      roots.set(root, { observer, users: 0 });
    }
    roots.get(root).users++;
  }
  subscriptions.add(sync);
  signal.addEventListener(
    'abort',
    () => {
      subscriptions.delete(sync);
      for (const root of watched) {
        const record = roots.get(root);
        if (!--record.users) {
          record.observer.disconnect();
          roots.delete(root);
        }
      }
      if (!subscriptions.size) systemDark().removeEventListener('change', update);
    },
    { once: true }
  );
  sync();
  return sync;
}
