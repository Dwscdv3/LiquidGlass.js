/** DOM components and optical surfaces. Load liquid-glass.css for the UI kit. */
export as namespace LiquidGlassJS;

export type Appearance = 'light' | 'dark';
export type Theme = Appearance | 'auto';
export type SurfaceTheme = Theme | 'inherit';
export interface PrewarmOptions {
  /** Defaults to both surfaces. */
  surfaces?: readonly ('menu' | 'sheet')[];
  /** Defaults to document.body. For a modal loader pass the open dialog. */
  container?: HTMLElement;
  theme?: SurfaceTheme;
  signal?: AbortSignal;
}
/** Opt in during loading. True means the poses ran, not that the GPU is idle. */
export function prewarmGlass(options?: PrewarmOptions): Promise<boolean>;
export type Lens = 'auto' | 'css' | 'svg' | 'external';
export type Light = 'auto' | 'sdr' | 'avif' | 'gpu' | 'css';
export type Detent = 'medium' | 'large';
export type DialogKind =
  | 'sheet'
  | 'alert'
  | 'actions'
  | 'confirmation'
  | 'activity'
  | 'window'
  | 'panel';
export interface GlassOptions {
  lens?: Lens;
  light?: Light;
  variant?: 'clear' | 'regular';
  theme?: SurfaceTheme;
  refraction?: number;
  bezel?: number;
  blur?: number;
  saturation?: number;
  shine?: number;
  peak?: number;
  interactive?: boolean;
  /** Local illumination, with opt-in saturated blue glyph boost. */
  pressStyle?: 'auto' | 'standard' | 'symbol' | 'accent';
  /** Infer contrast from underlying DOM when variant is regular. */
  adaptive?: boolean;
  motionStrength?: number;
  cornerSmoothing?: number;
}
export interface GlassState {
  lens: Exclude<Lens, 'auto'>;
  light: Exclude<Light, 'auto'>;
  hdr: boolean;
  reason: string;
  theme: Appearance;
  appearance?: Appearance;
  busy?: boolean;
}
export interface ButtonOptions extends GlassOptions {
  styled?: boolean;
}
export interface GroupOptions {
  saturation?: number;
  spacing?: number;
  refraction?: number;
  bezel?: number;
  blur?: number;
  peak?: number;
  theme?: SurfaceTheme;
  cornerSmoothing?: number;
}
export interface ConnectionOptions extends GroupOptions {
  selector?: string;
  orientation?: 'auto' | 'horizontal' | 'vertical';
  /** Only form necks directly adjacent to a moving face. */
  contactOnly?: boolean;
}
export interface TabOptions {
  selected?: number;
  peak?: number;
  activateOnSelect?: boolean;
  glass?: boolean | GlassOptions;
}
export interface TabBarOptions extends Pick<TabOptions, 'selected' | 'activateOnSelect'> {
  scrollTarget?: Element;
  distance?: number;
  compact?: boolean;
}
export interface GradientOptions {
  /** Maximum blur radius in CSS pixels. Zero removes the blur passes. */
  blur?: number;
  /** Black overlay opacity at the edge, from 0 to 1. */
  dim?: number;
}
export type HeaderEdge = boolean | (GradientOptions & { distance?: number });
export interface EdgeOptions extends GradientOptions {
  scrollTarget?: Element;
  side?: 'top' | 'bottom';
  style?: 'soft' | 'hard' | 'gradient';
  distance?: number;
  adaptive?: boolean;
}
export interface PhotoOptions {
  maxZoom?: number;
  labels?: Partial<Record<'viewer' | 'previous' | 'next' | 'close' | 'zoom', string>>;
}
export interface MenuAction {
  value: string;
  item: HTMLElement;
  trigger: HTMLElement;
}
export interface PanelLightOptions {
  /** Stationary contact radius in CSS pixels, default 80. */
  highlightRadius?: number;
  /** Diffuse radius after a drag starts, in CSS pixels, default 128. */
  dragHighlightRadius?: number;
  /** Additional static text and icon labels that share local HDR lighting. */
  highlightLabels?: string;
}
export interface MenuOptions extends PanelLightOptions {
  mode?: 'menu' | 'popover';
  activation?: 'click' | 'context' | 'manual';
  /** Auto uses the phone trajectory for compact buttons with a downward menu. */
  transition?: 'auto' | 'pull-down' | 'standard' | 'callout';
  /** CSS pixels, or 'auto' to fit the visible content within the viewport. */
  width?: number | 'auto';
  radius?: number;
  /** 'prefer-start' grows a menu to the right unless it needs the space on the left. */
  align?: 'start' | 'end' | 'center' | 'auto' | 'prefer-start';
  side?: 'top' | 'bottom' | 'auto';
  margin?: number;
  glass?: GlassOptions | false;
  theme?: SurfaceTheme | (() => SurfaceTheme);
  container?: HTMLElement;
  speed?: number;
  cornerSmoothing?: number;
  /** An independently authored preview for a context menu. */
  preview?: HTMLElement;
  /** Center both surfaces on their shared axis and expand from the original item. */
  previewAlign?: 'auto' | 'center';
  /** Maximum preview width in CSS pixels, subject to space available beside the menu. Default 480. */
  previewMaxWidth?: number;
  /** Maximum preview height in CSS pixels, subject to space available above the menu. Default 490. */
  previewMaxHeight?: number;
  /** Delegate a context menu to matching descendants of the trigger. */
  contextTarget?: string;
  /** A subset of delegated sources that also open on primary button hold. */
  holdTarget?: string;
  /** Keep the parent visible in a separate lens. Default is in-place navigation. */
  submenu?: 'page' | 'cascade';
  tracking?: boolean;
  /** 'trigger' only slides from a held button, never from an already visible command. */
  slideToSelect?: boolean | 'trigger';
  holdDelay?: number;
  onSelect?: (detail: MenuAction) => boolean | void;
}
export interface MenuOpenOptions {
  source?: HTMLElement;
  keyboard?: boolean;
  last?: boolean;
  point?: { x: number; y: number } | null;
}
export interface MenuCloseOptions {
  restore?: boolean;
  immediate?: boolean;
}
export type PickerOptions = Omit<MenuOptions, 'onSelect'>;
export interface CalendarOptions extends PickerOptions {
  locale?: string;
  firstDay?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
}
export interface DialogOptions extends PanelLightOptions {
  edge?: HeaderEdge;
  kind?: DialogKind;
  theme?: SurfaceTheme;
  dismissible?: boolean;
  modal?: boolean;
  detent?: Detent;
  transition?: 'slide' | 'zoom';
}
export interface ScrollOptions {
  header?: HTMLElement;
  edge?: HeaderEdge;
}
export interface ListOptions extends ScrollOptions {
  selected?: number;
  columns?: number | ((host: HTMLElement) => number);
  multiple?: boolean;
}
export interface SelectionOptions {
  silent?: boolean;
}
export const defaults: Readonly<Required<GlassOptions>>;
export const buttonMaterial: Readonly<
  Required<
    Pick<GlassOptions, 'variant' | 'bezel' | 'blur' | 'refraction' | 'saturation' | 'shine' | 'peak'>
  >
>;
export function cornerGeometry(
  width: number,
  height: number,
  radius: number,
  smoothing?: number
): { span: number; power: number };
export function setTheme(host: HTMLElement, mode?: Theme): void;
export function resolveTheme(host: HTMLElement, mode?: SurfaceTheme): Appearance;
export function glassFor(host: HTMLElement): LiquidGlass | undefined;

declare abstract class Component<E extends HTMLElement = HTMLElement> {
  readonly host: E;
  destroy(): void;
}
declare abstract class FormControl<E extends HTMLElement = HTMLInputElement> extends Component<E> {
  constructor(input: E);
  refresh(): void;
}
export class LiquidGlass extends Component {
  constructor(host: HTMLElement, options?: GlassOptions);
  readonly root: HTMLSpanElement;
  readonly external: HTMLSpanElement;
  readonly options: Readonly<Required<GlassOptions>>;
  readonly state: Readonly<GlassState>;
  set(changes: GlassOptions): this;
  refresh(): void;
}
export class GlassButton extends Component {
  constructor(host: HTMLElement, options?: ButtonOptions);
  readonly glass: LiquidGlass;
  refresh(): void;
}
export interface ConnectedGroup extends Component {
  readonly items: HTMLElement[];
  refresh(): void;
}
export class GlassGroup extends Component {
  /** Share the glass of already mounted, aligned controls. */
  static connect(host: HTMLElement, options?: ConnectionOptions): ConnectedGroup;
  constructor(host: HTMLElement, options?: GroupOptions);
  spacing: number;
  readonly items: HTMLElement[];
  refresh(): void;
}
export class GlassTabs extends Component {
  constructor(host: HTMLElement, options?: TabOptions);
  readonly buttons: HTMLButtonElement[];
  readonly selected: number;
  select(index: number, options?: SelectionOptions): void;
  refresh(): void;
}
export class GlassSegment extends GlassTabs {}
export class GlassTabBar extends Component {
  constructor(host: HTMLElement, options?: TabBarOptions);
  readonly selected: number;
  readonly searching: boolean;
  readonly compact: boolean;
  select(index: number, options?: SelectionOptions): void;
  search(open: boolean): void;
  setCompact(compact: boolean): void;
  refresh(): void;
}
export class GlassScroll extends Component {
  constructor(host: HTMLElement, options?: ScrollOptions);
  readonly edge?: GlassScrollEdge;
  refresh(): void;
}
export class GlassScrollEdge extends Component {
  constructor(host: HTMLElement, options?: EdgeOptions);
  setGradient(options?: GradientOptions): void;
  readonly progress: number;
  refresh(): void;
}
export class GlassMenu extends Component {
  constructor(trigger: HTMLElement, panel: HTMLElement, options?: MenuOptions);
  readonly panel: HTMLElement;
  readonly opened: boolean;
  readonly visible?: boolean;
  open(options?: MenuOpenOptions): void;
  close(options?: MenuCloseOptions): void;
  toggle(options?: MenuOpenOptions & MenuCloseOptions): void;
  setAnchorHeld(held: boolean): void;
  refresh(): void;
}
export class GlassSlider extends FormControl {}
export class GlassSwitch extends FormControl {}
export class GlassStepper extends FormControl {}
export class GlassPicker extends FormControl<HTMLSelectElement> {
  constructor(input: HTMLSelectElement, options?: PickerOptions);
  readonly menu: GlassMenu;
  readonly button: HTMLButtonElement;
}
export interface ColorWellOptions extends PickerOptions {
  edge?: HeaderEdge;
  opacity?: HTMLInputElement;
  eyedropper?: boolean;
}
export class GlassColorWell extends FormControl {
  constructor(input: HTMLInputElement, options?: ColorWellOptions);
  readonly edge?: GlassScrollEdge;
  readonly button: HTMLButtonElement;
  readonly menu: GlassMenu;
}
export class GlassCalendar extends FormControl {
  constructor(input: HTMLInputElement, options?: CalendarOptions);
  readonly menu: GlassMenu;
  readonly button: HTMLButtonElement;
}
export interface CaretOptions {
  /** Add a clear button to a single-line text field. */
  clear?: boolean;
}
export class GlassCaret extends FormControl<HTMLInputElement | HTMLTextAreaElement> {
  constructor(field: HTMLInputElement | HTMLTextAreaElement, options?: CaretOptions);
  readonly clear?: HTMLButtonElement;
}
export interface SearchOptions extends GlassOptions {
  caret?: boolean;
  tokens?: boolean;
}
export class GlassSearch extends FormControl {
  constructor(input: HTMLInputElement, options?: SearchOptions);
  readonly caret?: GlassCaret;
  readonly glass: LiquidGlass;
  readonly tokens: string[] | null;
  setTokens(values: Iterable<string>): void;
}
export class GlassWheel extends FormControl<HTMLSelectElement> {
  constructor(input: HTMLSelectElement, options?: { rowHeight?: number });
  choose(index: number): void;
}
export interface PanelOptions {
  /** Nominal corner radius in CSS pixels, before extending the shoulders. */
  radius?: number;
  /** Displacement in CSS pixels. Zero retains the CSS frost and rim without a lens. Default 18. */
  refraction?: number;
  theme?: SurfaceTheme;
}
export class GlassPanel extends Component {
  constructor(host: HTMLElement, options?: PanelOptions);
  refresh(): void;
}
export class GlassDialog extends Component<HTMLDialogElement> {
  constructor(dialog: HTMLDialogElement, options?: DialogOptions);
  readonly edge?: GlassScrollEdge;
  readonly opened?: boolean;
  show(source?: Element | null): void;
  close(value?: string, immediate?: boolean): void;
  detent(value: Detent): void;
}
export class GlassList extends Component {
  readonly edge?: GlassScrollEdge;
  constructor(host: HTMLElement, options?: ListOptions);
  readonly selected: number;
  readonly values: Set<number>;
  select(index: number): void;
}
export interface SidebarOptions {
  open?: boolean;
  mode?: 'split' | 'push';
}
export class GlassSidebar extends Component {
  constructor(host: HTMLElement, options?: SidebarOptions);
  readonly opened: boolean;
  show(open: boolean, options?: { immediate?: boolean }): void;
  toggle(): void;
  refresh(): void;
}
export interface ToolbarOptions {
  initial?: string;
  spacing?: number;
  speed?: number;
  theme?: GlassOptions['theme'];
}
export class GlassToolbar extends Component {
  constructor(host: HTMLElement, options?: ToolbarOptions);
  readonly value: string;
  show(name: string, options?: { immediate?: boolean }): void;
  pull(name: string, fraction: number): void;
  cancelPull(): void;
  refresh(): void;
}
export class GlassNavigation extends Component {
  readonly toolbar?: GlassToolbar;
  readonly edge?: GlassScrollEdge;
  constructor(host: HTMLElement, options?: { initial?: string; swipe?: boolean; edge?: HeaderEdge });
  readonly depth: number;
  readonly current?: HTMLElement;
  push(name: string): void;
  pop(): void;
}
export interface EditOptions extends PickerOptions {
  caret?: boolean;
}
export class GlassEditMenu extends Component<HTMLInputElement | HTMLTextAreaElement> {
  constructor(input: HTMLInputElement | HTMLTextAreaElement, options?: EditOptions);
  readonly caret?: GlassCaret;
  readonly menu: GlassMenu;
  show(x?: number, y?: number): void;
}
export class GlassCollapse extends Component {
  readonly edge?: GlassScrollEdge;
  constructor(host: HTMLElement, options?: { bar?: HTMLElement; distance?: number; edge?: HeaderEdge });
  set(compact: boolean): void;
}
export interface PhotoRect {
  x: number;
  y: number;
  width: number;
  height: number;
  radius?: number;
  shape?: string;
}
export interface PhotoTransition {
  readonly frame: HTMLCanvasElement;
  readonly finished: Promise<boolean>;
  cancel(): void;
}
/** Hand one decoded frame to a live DOM target. No remote requests or pixel readback. */
export function transitionPhoto(
  image: HTMLImageElement | HTMLCanvasElement,
  target: HTMLElement,
  options?: {
    from?: Element | PhotoRect;
    bounds?: Element | PhotoRect;
    container?: HTMLElement;
    closing?: boolean;
    shade?: boolean;
  }
): PhotoTransition | null;
export class GlassPhotoViewer extends Component {
  constructor(host: HTMLElement, options?: PhotoOptions);
  readonly dialog: HTMLDialogElement;
  readonly opened?: boolean;
  readonly selected?: number;
  open(source?: number | HTMLElement, preview?: HTMLElement | null): void;
  close(immediate?: boolean): void;
  select(index: number): void;
  zoomTo(zoom: number, x?: number, y?: number, animate?: boolean): void;
  toggleZoom(x?: number, y?: number): void;
  refresh(): void;
}

export type GlassControl =
  | LiquidGlass
  | GlassButton
  | GlassGroup
  | ConnectedGroup
  | GlassToolbar
  | GlassPanel
  | GlassSidebar
  | GlassTabs
  | GlassSegment
  | GlassTabBar
  | GlassScroll
  | GlassScrollEdge
  | GlassMenu
  | GlassSlider
  | GlassSwitch
  | GlassStepper
  | GlassPicker
  | GlassCalendar
  | GlassColorWell
  | GlassSearch
  | GlassCaret
  | GlassWheel
  | GlassDialog
  | GlassList
  | GlassNavigation
  | GlassEditMenu
  | GlassCollapse
  | GlassPhotoViewer;
export interface ControlOptions {
  glass: GlassOptions;
  button: ButtonOptions;
  group: ConnectionOptions;
  tabs: TabOptions;
  tabbar: TabBarOptions;
  scroll: ScrollOptions;
  edge: EdgeOptions;
  segment: TabOptions;
  photos: PhotoOptions;
  menu: MenuOptions;
  context: MenuOptions;
  popover: MenuOptions;
  switch: Record<string, never>;
  slider: Record<string, never>;
  stepper: Record<string, never>;
  picker: PickerOptions;
  date: CalendarOptions;
  color: ColorWellOptions;
  caret: CaretOptions;
  search: SearchOptions;
  tokens: SearchOptions;
  wheel: { rowHeight?: number };
  list: ListOptions;
  navigation: { initial?: string; swipe?: boolean; edge?: HeaderEdge };
  toolbar: ToolbarOptions;
  sidebar: SidebarOptions;
  collapse: { bar?: HTMLElement; distance?: number; edge?: HeaderEdge };
  edit: EditOptions;
}
type OptionsByControl = ControlOptions &
  Record<Exclude<DialogKind, 'panel'>, DialogOptions> & {
    panel: PanelOptions | DialogOptions;
  };
export type EnhanceOptions = Partial<OptionsByControl> & {
  observe?: boolean;
  byId?: Record<string, OptionsByControl[keyof OptionsByControl]>;
};
export interface GlassUI {
  scan(container?: ParentNode): void;
  unmount(container?: ParentNode): void;
  get: typeof controlFor;
  refresh(): void;
  destroy(): void;
}
export function controlFor(host: Element): GlassControl | undefined;
export function enhance(root?: ParentNode, options?: EnhanceOptions): GlassUI;

export interface GlassEvents {
  glasschange: GlassState;
  glassaction: MenuAction;
  glassbeforesubmenu: { item: HTMLElement; panel: HTMLElement };
  glasspreview: { source: HTMLElement; preview: HTMLElement };
  glassselect: { index: number; indices?: number[]; item?: HTMLElement };
  glassbeforeopen: { source?: Element | null; panel?: HTMLElement; point?: MenuOpenOptions['point'] };
  glassbeforeclose: { value?: string; index?: number; panel?: HTMLElement };
  glassopen: { panel?: HTMLElement; source?: Element | null };
  glassclose: { panel?: HTMLElement; value?: string; index?: number; source?: HTMLElement };
  glassdetent: { value: Detent };
  glasssearch: { open: boolean; value: string };
  glasscollapse: { compact: boolean };
  glassphoto: { index: number; source: HTMLElement };
  glasscopy: { length: number };
  glasstokens: { values: string[] };
  glassnavigate: { scene: HTMLElement; depth: number };
  glasstoolbar: { previous: string; value: string };
  glasserror: { error: unknown };
}
type EventMap = { [K in keyof GlassEvents]: CustomEvent<GlassEvents[K]> };
declare global {
  interface HTMLElementEventMap extends EventMap {}
}
