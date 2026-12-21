import { Enhancement, element, action } from './dom.js';
import { wrap, updateInput } from './controls.js';
import { GlassMenu } from './menu.js';

const day = 86400000;
export function isoDate(value) {
  return value.toISOString().slice(0, 10);
}
export function nextMonth(date, step) {
  const result = new Date(date);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + step);
  const last = new Date(result);
  last.setUTCMonth(result.getUTCMonth() + 1, 0);
  result.setUTCDate(Math.min(last.getUTCDate(), date.getUTCDate()));
  return result;
}
export function monthGrid(date, firstDay = 1) {
  const first = new Date(date);
  first.setUTCDate(1);
  const start = +first - ((first.getUTCDay() + 7 - firstDay) % 7) * day;
  return Array.from({ length: 42 }, (_, i) => new Date(start + day * i));
}

function today() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

// Keep a real date input for form submission, constraints, and reset. Dates
// in valueAsDate use UTC throughout, including in non-UTC browser time zones.
export class GlassCalendar extends Enhancement {
  constructor(
    input,
    { locale = document.documentElement.lang || 'zh-CN', firstDay = 1, ...options } = {}
  ) {
    super(input);
    if (!input.matches('input[type="date"]')) throw TypeError('Use a date input');
    this.titleFormat = new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'long',
    });
    this.dayFormat = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'long' });
    this.firstDay = firstDay;
    this.shell = wrap(this, 'lg-picker lg-calendar-trigger');
    this.attr(input, 'hidden', '');
    this.button = action('', 'lg-picker-button');
    this.label = element('span');
    this.label.dataset.glassContent = '';
    this.button.append(this.label);
    const panel = (this.panel = element('div', 'lg-calendar'));
    panel.hidden = true;
    panel.setAttribute('aria-label', input.getAttribute('aria-label') || '选取日期');
    this.shell.append(this.button, panel);
    const header = element('div', 'lg-calendar-heading');
    this.title = element('strong');
    this.title.setAttribute('aria-live', 'polite');
    header.append(this.title);
    for (const [step, label] of [
      [-1, '上个月'],
      [1, '下个月'],
    ]) {
      const b = action(step === -1 ? '‹' : '›');
      b.setAttribute('aria-label', label);
      this.on(b, 'click', () => this.go(nextMonth(this.date, step), false));
      header.append(b);
    }
    const week = element('div', 'lg-week');
    const format = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'narrow' });
    for (let i = 0; i < 7; i++)
      week.append(element('span', '', format.format(new Date(Date.UTC(2025, 5, 1 + firstDay + i)))));
    this.days = element('div', 'lg-days');
    this.days.setAttribute('role', 'group');
    const footer = element('div', 'lg-calendar-heading');
    const reset = action('清除'),
      now = action('今天');
    this.resetButton = reset;
    this.todayButton = now;
    this.on(reset, 'click', () => this.choose(''));
    this.on(now, 'click', () => this.choose(isoDate(today())));
    footer.append(reset, now);
    panel.append(header, week, this.days, footer);
    this.menu = new GlassMenu(
      this.button,
      panel,
      { ...options, mode: 'popover' },
      { width: 348, reveal: true }
    );
    this.on(this.button, 'glassbeforeopen', () => this.refresh());
    this.on(this.days, 'click', (e) => {
      const button = e.target.closest('button');
      if (button) this.choose(button.dataset.date);
    });
    this.on(this.days, 'keydown', (e) => {
      const offset = (this.date.getUTCDay() + 7 - this.firstDay) % 7;
      const n = {
        ArrowRight: 1,
        ArrowLeft: -1,
        ArrowDown: 7,
        ArrowUp: -7,
        Home: -offset,
        End: 6 - offset,
      }[e.key];
      if (n !== undefined) {
        e.preventDefault();
        this.go(new Date(+this.date + n * day));
      }
      if (e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault();
        this.go(nextMonth(this.date, (e.key === 'PageDown' ? 1 : -1) * (e.shiftKey ? 12 : 1)));
      }
    });
    this.on(input, 'change', () => this.refresh());
    this.on(input, 'invalid', (e) => {
      e.preventDefault();
      this.button.focus();
    });
    this.observer = new MutationObserver(() => this.refresh());
    this.observer.observe(input, {
      attributes: true,
      attributeFilter: ['min', 'max', 'value', 'step', 'required', 'readonly', 'disabled'],
    });
    this.refresh();
  }
  allowed(value) {
    const { min, max, step, defaultValue } = this.host;
    if (value < '0001-01-01' || value > '9999-12-31' || (min && value < min) || (max && value > max))
      return false;
    if (!step || step === 'any' || Number(step) <= 1) return true;
    const d = (Date.parse(value) - Date.parse(min || defaultValue || '1970-01-01')) / day;
    return d % Number(step) === 0;
  }
  choose(value) {
    const input = this.host;
    if (
      input.disabled ||
      input.readOnly ||
      (value && !this.allowed(value)) ||
      (!value && input.required)
    )
      return;
    if (input.value !== value) {
      input.value = value;
      updateInput(input);
    }
    this.menu.close();
  }
  go(date, focus = true) {
    const input = this.host;
    if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return;
    if (input.min && isoDate(date) < input.min) date = new Date(input.min);
    if (input.max && isoDate(date) > input.max) date = new Date(input.max);
    if (!this.allowed(isoDate(date))) {
      const step = date < this.date ? -1 : 1;
      const dist = Number(input.step) || 1;
      const base = Date.parse(input.min || input.defaultValue || '1970-01-01');
      const n = (+date - base) / (dist * day);
      date = new Date(base + (step < 0 ? Math.floor(n) : Math.ceil(n)) * dist * day);
      if (!this.allowed(isoDate(date))) return;
    }
    this.date = date;
    this.title.textContent = this.titleFormat.format(date);
    this.days.setAttribute('aria-label', this.title.textContent);
    const now = isoDate(today()),
      buttons = monthGrid(date, this.firstDay).map((stamp) => {
        const value = isoDate(stamp),
          item = action(String(stamp.getUTCDate()));
        item.dataset.date = value;
        item.tabIndex = +stamp === +date ? 0 : -1;
        if (item.tabIndex === 0) item.setAttribute('data-lg-autofocus', '');
        item.disabled = !this.allowed(value);
        item.toggleAttribute('data-outside', stamp.getUTCMonth() !== date.getUTCMonth());
        item.setAttribute('aria-label', this.dayFormat.format(stamp));
        if (value === now) item.setAttribute('aria-current', 'date');
        item.setAttribute('aria-pressed', String(value === input.value));
        return item;
      });
    this.days.replaceChildren(...buttons);
    if (focus) buttons.find((b) => b.tabIndex === 0)?.focus({ preventScroll: true });
  }
  refresh() {
    const input = this.host;
    this.button.disabled = input.disabled || input.readOnly;
    this.resetButton.hidden = input.required;
    this.todayButton.disabled = !this.allowed(isoDate(today()));
    this.label.textContent = input.valueAsDate ? this.dayFormat.format(input.valueAsDate) : '选取日期';
    this.go(input.valueAsDate || today(), false);
  }
  destroy() {
    this.observer.disconnect();
    this.menu.destroy();
    super.destroy();
  }
}
