import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GlassSlider, GlassSwitch } from '../src/controls.js';

test('tracks read a whole resize delivery before painting, including after remount', (t) => {
  const observers = [];
  const paints = [];
  let dirty = false;
  globalThis.ResizeObserver = class {
    targets = new Set();
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.targets.add(target);
    }
    unobserve(target) {
      assert(this.targets.delete(target));
    }
    deliver(targets = this.targets) {
      dirty = false;
      this.callback(Array.from(targets, (target) => ({ target })));
      return paints.splice(0);
    }
  };
  globalThis.getComputedStyle = (node) => {
    assert(!dirty, 'computed style read after a layout write');
    return node;
  };
  globalThis.devicePixelRatio = 1.5;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    delete globalThis.ResizeObserver;
    delete globalThis.getComputedStyle;
    delete globalThis.devicePixelRatio;
    delete globalThis.cancelAnimationFrame;
  });

  const doc = {};
  function mount(name, isSwitch = true, ownerDocument = doc) {
    const [w, h] = isSwitch ? [79.75, 55] : [71.5, 35.75];
    const control = Object.assign(Object.create((isSwitch ? GlassSwitch : GlassSlider).prototype), {
      isSwitch,
      host: { direction: isSwitch ? 'ltr' : 'rtl' },
      shell: {
        ownerDocument,
        clientWidth: isSwitch ? 88 : 222,
        width: isSwitch ? '88px' : '222.25px',
        getPropertyValue: () => '1.375',
        style: { setProperty: () => (dirty = true) },
      },
      thumb: {
        clientWidth: Math.round(w),
        clientHeight: Math.round(h),
        width: w + 'px',
        height: h + 'px',
        getPropertyValue() {
          assert(!dirty, 'live custom property read after a layout write');
          return isSwitch ? '' : '1';
        },
      },
      // An installed lens lets the real layout path run without a canvas.
      mapKey: [w, h, 1.375, 1.5].join('/'),
      rim: { style: {} },
      track: { style: {} },
      media: { matches: false },
      events: new AbortController(),
      undo: [],
      paint() {
        dirty = true;
        paints.push(name);
      },
    });
    control.observeSize();
    return control;
  }
  const first = mount('first'),
    slider = mount('slider', false),
    hidden = mount('hidden'),
    other = mount('other', true, {});
  hidden.shell.clientWidth = 0;
  assert.equal(observers.length, 2);
  const [batch, separate] = observers;
  assert.deepEqual(batch.deliver(), ['first', 'slider']);
  assert.equal(first.distance, 30.25);
  assert.equal(slider.distance, 172.75);
  assert.equal(slider.enclosedWidth, 71.5);
  assert.equal(slider.track.style.direction, 'rtl');
  assert.deepEqual(separate.deliver(), ['other']);

  // One new lens can fail while its siblings already have their maps.
  const applyLayout = first.applyLayout;
  first.applyLayout = () => {
    throw Error('lens unavailable');
  };
  assert.throws(() => batch.deliver(), /lens unavailable/);
  assert.deepEqual(paints.splice(0), ['slider']);
  first.applyLayout = applyLayout;

  const stale = [...batch.targets];
  first.destroy();
  first.destroy();
  assert(!batch.targets.has(first.shell));
  const replacement = mount('replacement');
  hidden.shell.clientWidth = 88;
  assert.deepEqual(batch.deliver(stale), ['slider', 'hidden']);
  assert.deepEqual(batch.deliver(), ['slider', 'hidden', 'replacement']);
  dirty = false;
  slider.host.direction = 'ltr';
  slider.layout();
  assert.equal(slider.track.style.direction, 'ltr');
  assert.deepEqual(paints, ['slider']);
  for (const control of [replacement, hidden, other, slider]) control.destroy();
  for (const observer of observers) assert.equal(observer.targets.size, 0);
});
