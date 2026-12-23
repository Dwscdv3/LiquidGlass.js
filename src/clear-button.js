import { action, disabled, updateInput } from './dom.js';
import { glyph } from './symbols.js';

export function refreshClear(button, field, hasTokens = false) {
  const empty = !field.value && !hasTokens;
  const locked = field.matches(':disabled') || field.readOnly;
  const hidden = empty || locked;
  if (button.hidden !== hidden) button.hidden = hidden;
  if (button.disabled !== locked) button.disabled = locked;
  if (field.dir) {
    const dir = field.matches(':dir(rtl)') ? 'rtl' : 'ltr';
    if (button.dir !== dir) button.dir = dir;
  }
}

export function bindClear(owner, field, clearTokens) {
  const button = action('', 'lg-clear');
  button.setAttribute('aria-label', '清除');
  // One opaque disc with a round-ended cutout. Even in a tinted field
  // the cross shows the actual background and needs no second colour.
  const mark = glyph(
    'M12 0a12 12 0 1 0 0 24 12 12 0 1 0 0-24Z' +
      'M12 10.3 8.35 6.65a1.2 1.2 0 0 0-1.7 1.7L10.3 12l-3.65 3.65a1.2 1.2 0 0 0 1.7 1.7L12 13.7l3.65 3.65a1.2 1.2 0 0 0 1.7-1.7L13.7 12l3.65-3.65a1.2 1.2 0 0 0-1.7-1.7Z'
  );
  mark.setAttribute('fill-rule', 'evenodd');
  button.append(mark);
  field.after(button);
  owner.undo.push(() => button.remove());
  // Clicking the clear affordance should not blur a live field or submit
  // its form. Leave ordinary Tab/Enter/Space activation intact.
  owner.on(button, 'mousedown', (e) => {
    if (e.button === 0) e.preventDefault();
  });
  owner.on(button, 'click', () => {
    if (disabled(field) || field.readOnly) return;
    const event = new InputEvent('beforeinput', {
      inputType: 'deleteContent',
      cancelable: true,
      bubbles: true,
    });
    if (!field.dispatchEvent(event)) return;
    field.value = '';
    clearTokens?.();
    updateInput(field);
    field.focus({ preventScroll: true });
  });
  // GlassSearch already refreshes on input and form reset, including
  // token-only values. Plain fields and tab searches have no such wrapper.
  if (!clearTokens) {
    const refresh = () => refreshClear(button, field);
    owner.on(field, 'input', refresh);
    if (field.form)
      owner.on(field.form, 'reset', () =>
        requestAnimationFrame(() => {
          if (!owner.dead) refresh();
        })
      );
    refresh();
  }
  return button;
}
