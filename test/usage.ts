import {
  GlassButton,
  GlassCaret,
  buttonMaterial,
  GlassGroup,
  GlassCalendar,
  GlassColorWell,
  GlassDialog,
  GlassPanel,
  GlassMenu,
  GlassSlider,
  GlassPhotoViewer,
  transitionPhoto,
  GlassTabBar,
  GlassToolbar,
  GlassSidebar,
  GlassNavigation,
  GlassScroll,
  GlassScrollEdge,
  GlassTabs,
  GlassSegment,
  LiquidGlass,
  enhance,
  controlFor,
  prewarmGlass,
  setTheme,
  type GlassOptions,
} from 'liquid-glass-dom-lab';
const button = document.createElement('button');
const input = document.createElement('input');
const view = document.createElement('section');
const panel = document.createElement('div');
const warmed: Promise<boolean> = prewarmGlass({
  surfaces: ['menu', 'sheet'] as const,
  container: view,
  theme: 'inherit',
  signal: new AbortController().signal,
});
// @ts-expect-error Only profiled surfaces have warm-up sequences.
prewarmGlass({ surfaces: ['unknown'] });
const options: GlassOptions = { theme: 'inherit', variant: 'regular', adaptive: true, peak: 2.4 };
const glass = new LiquidGlass(view, options).set({ cornerSmoothing: 0.55 });
glass.external.append(document.createElement('canvas'));
button.addEventListener('glassaction', (e) => e.detail.item.focus());
view.addEventListener('glasssearch', (e) => e.detail.value.normalize());
view.addEventListener('glassselect', (e) => e.detail.index.toFixed(0));
view.addEventListener('glassphoto', (e) => e.detail.source.focus());
view.addEventListener('glasstoolbar', (e) => e.detail.previous === e.detail.value);
const connected = GlassGroup.connect(view, {
  ...buttonMaterial,
  selector: '.toolbar button',
  orientation: 'auto',
  spacing: 9,
});
connected.items.at(0)?.focus();
connected.refresh();
connected.destroy();
const toolbar = new GlassToolbar(view, { initial: 'folders', spacing: 9, theme: 'auto' });
toolbar.show('notes', { immediate: true });
toolbar.pull('folders', 0.3);
toolbar.cancelPull();
new GlassNavigation(view).toolbar?.refresh();
new GlassScroll(view, { header: document.createElement('header'), edge: true }).edge?.setGradient({
  dim: 0.4,
});
const gradient = new GlassScrollEdge(view, {
  style: 'gradient',
  scrollTarget: view,
  distance: 36,
  blur: 12,
  dim: 0.16,
});
gradient.setGradient({ dim: 0 });
new GlassNavigation(view, { edge: true }).edge?.setGradient({ blur: 0 });
new GlassDialog(document.createElement('dialog'), { kind: 'sheet', edge: { dim: 0.2 } }).edge?.refresh();
const surface = new GlassPanel(document.createElement('aside'), {
  theme: 'dark',
  radius: 20,
  refraction: 0,
});
surface.refresh();
surface.destroy();
const viewer = new GlassPhotoViewer(view);
view.addEventListener('glasspreview', (e) => viewer.open(e.detail.source, e.detail.preview));
new GlassMenu(view, document.createElement('div'), {
  activation: 'context',
  contextTarget: '[data-lg-photo]',
  holdTarget: '[data-lg-photo][aria-haspopup=menu]',
  slideToSelect: false,
  preview: document.createElement('button'),
  previewAlign: 'center',
  previewMaxWidth: 640,
  previewMaxHeight: 680,
}).open({ source: button });
const transfer = transitionPhoto(document.createElement('img'), view, { bounds: view, closing: true });
transfer?.finished.then(Boolean);
transfer?.cancel();
new GlassColorWell(input, {
  opacity: document.createElement('input'),
  eyedropper: false,
  edge: true,
}).refresh();
const menu = new GlassMenu(button, panel, {
  tracking: true,
  slideToSelect: 'trigger',
  submenu: 'cascade',
  width: 'auto',
  align: 'prefer-start',
  transition: 'pull-down',
  glass: { ...options, pressStyle: 'symbol' },
  onSelect: (item) => item.value !== 'stay',
});
panel.addEventListener('glassbeforesubmenu', ({ detail }) => {
  detail.panel.setAttribute('aria-label', detail.item.textContent || '操作');
});
menu.open({ keyboard: true });
menu.setAnchorHeld(true);
menu.setAnchorHeld(false);
menu.close({ immediate: true });
new GlassButton(button, { styled: false });
new GlassSlider(input).refresh();
new GlassCaret(document.createElement('textarea')).refresh();
new GlassCaret(input, { clear: true }).clear?.focus();
new GlassCalendar(input, { firstDay: 1 }).refresh();
new GlassDialog(document.createElement('dialog'), { transition: 'zoom' }).show(button);
new GlassPhotoViewer(view).open(button);
new GlassTabBar(view, { scrollTarget: document.documentElement }).setCompact(true);
new GlassTabs(view, { glass: options }).select(0);
new GlassSegment(view, { activateOnSelect: true }).select(2, { silent: true });
new GlassSidebar(view, { mode: 'push' }).show(true, { immediate: true });
new GlassMenu(button, panel, { mode: 'popover', transition: 'callout' }).open();
const ui = enhance(view, {
  observe: true,
  group: { orientation: 'horizontal', contactOnly: true },
  search: { ...buttonMaterial, caret: true },
  edit: { caret: true },
  toolbar: { speed: 0.8 },
  panel: { theme: 'inherit', radius: 22 },
  sheet: { detent: 'medium' },
  menu: { onSelect: ({ item }) => item.focus() },
  byId: {
    launch: { width: 220, side: 'bottom' },
    toggle: { styled: false },
    main: { transition: 'slide' },
  },
});
ui.scan();
ui.refresh();
ui.unmount(panel);
const widget = controlFor(view);
if (widget instanceof GlassMenu) widget.close();
if (widget instanceof GlassPanel) widget.refresh();
enhance(view, { panel: { transition: 'zoom', modal: true } }).destroy();
setTheme(document.documentElement, 'dark');
// @ts-expect-error An author typo must not silently become an unchecked option.
glass.set({ cornerSmooth: 0.55 });
// @ts-expect-error Native calendar owns a date input, not a button.
new GlassCalendar(button);
// @ts-expect-error Only two supported detents.
new GlassDialog(document.createElement('dialog'), { detent: 'full' });
// @ts-expect-error Persistent panels do not own a modal lifecycle.
new GlassPanel(panel, { modal: true });
ui.destroy();
glass.destroy();
