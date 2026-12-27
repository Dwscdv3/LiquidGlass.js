import { contactStages } from './contact-reference.js';
import { opens, frameDuration, sampleMenu, sourceRect, menuRect } from './menu-reference.js';
import { MorphSurface } from '../src/morph.js';
import { paintPlanters } from './planters.js';
import { GlassButton, enhance } from '../src/liquid-glass.js';
import { watchTheme } from '../src/theme.js';

const clip =
  'https://devstreaming-cdn.apple.com/videos/wwdc/2025/219/4/476dabc8-f3bb-4190-8929-4ba7131c939d/downloads/wwdc2025-219_sd.mp4';
const notes = 'https://cdn.macstories.net/button_animate-1757837960705.mp4';
const tracks = {
  menu: {
    start: 305.08,
    end: 307.02,
    at: opens + 0.085,
    src: clip,
    source: 'WWDC25 · 219',
    title: '菜单开合',
    crop: [274, 116, 229, 259, 960],
    frameDuration,
    prompts: [
      [245, '打开中'],
      [570, '已展开'],
      [1570, '收回中'],
      [1860, '已还原'],
    ],
    note: '观察靠近按钮的一边如何抬起，再看文字何时停止缩放。',
  },
  release: {
    start: 233.84,
    end: 234.53,
    at: 234.068,
    src: clip,
    source: 'WWDC25 · 219',
    title: '拉伸回位',
    crop: [275, 90, 420, 330, 960],
    frameDuration,
    prompts: [
      [60, '拉住'],
      [160, '刚松开'],
      [260, '回弹'],
      [594, '已还原'],
    ],
    note: '从向右拉住的姿势开始。看外壳高度、横向偏移和亮度分别何时恢复。原片有额外的虚焦，网页保留清晰的图标。',
  },
  tap: {
    start: 0.68,
    end: 1.2,
    at: 0.85,
    src: notes,
    source: 'MacStories · 备忘录',
    title: '按压提亮',
    crop: [536, 72, 600, 360, 1320],
    frameDuration: 1 / 60,
    prompts: [
      [54, '静止'],
      [120, '触点亮起'],
      [237, '放大'],
      [420, '恢复中'],
    ],
    note: '右侧分享图标先亮起，胶囊随后放大并靠近更多按钮。录屏只用于比较时序，无法测量屏幕亮度。',
  },
};

// A deterministic scrubber for the *same* renderer as the live controls.
// External media is opt-in and stays entirely in an ordinary video element.
export function comparison(root, icon) {
  root.innerHTML = `
    <div class="compare-caption"><h2>逐帧对照</h2>
      <a href="https://developer.apple.com/videos/play/wwdc2025/219/?time=305" target="_blank" rel="noreferrer">Apple 原片 ↗</a>
      <button type="button" data-lg="button" id="stop-compare">收起</button>
    </div>
    <div data-lg="segment" class="compare-tabs" role="group" aria-label="选择对照动作">
      ${Object.entries(tracks)
        .map(
          ([name, track]) =>
            `<button type="button" data-track="${name}" aria-pressed="false">${track.title}</button>`
        )
        .join('')}
    </div>
    <div class="compare-tracks">
      <div class="compare-unit">
        <div class="compare-box">
          <div class="compare-frame compare-dom">
            <div class="demo-planters" aria-hidden="true">
              <div>青叶<canvas width="244" height="356"></canvas></div>
              <div>铃兰紫<canvas width="244" height="356"></canvas></div>
            </div>
            <button id="compare-source" tabindex="-1" aria-hidden="true">${icon('user')}</button>
            <div class="lg-menu-layer" inert>
              <div class="lg-menu">
                <button>${icon('clock')}最近查看</button><button>${icon('folders')}我的相册</button>
                <button>${icon('heart')}个人收藏</button><button>${icon('downloads')}离线下载</button>
              </div>
            </div>
          </div>
        </div>
        <span>网页渲染</span>
      </div>
      <div class="compare-unit">
        <div class="compare-box" id="compare-player">
          <video id="compare-video" muted playsinline preload="none" aria-label="Apple 的原始菜单演示"></video>
          <button type="button" data-lg="button" id="load-comparison" data-primary>联网对照 Apple 原片</button>
        </div>
        <span id="compare-source-name"></span>
      </div>
      <div class="compare-controls">
        <div><output id="compare-clock"></output><button type="button" data-lg="button" id="play-compare" data-primary>播放</button></div>
        <input type="range" data-lg="slider" id="compare-time" aria-label="菜单动效时间轴" min="0" max="1940" step="1">
        <div class="compare-prompts">
          <button type="button" data-lg="button" data-step="-1">上一帧</button>
          <button type="button" data-lg="button" data-step="1">下一帧</button>
        </div>
        <p id="compare-report"></p>
      </div>
    </div>`;
  const $ = (q) => root.querySelector(q);
  const source = $('#compare-source'),
    panel = $('.lg-menu'),
    layer = $('.lg-menu-layer');
  const video = $('#compare-video'),
    range = $('#compare-time'),
    load = $('#load-comparison');
  const play = $('#play-compare'),
    report = $('#compare-report'),
    box = $('.compare-box');
  const ui = enhance(root);
  const actions = $('.compare-prompts');
  const selector = ui.get($('.compare-tabs'));
  const timeline = ui.get(range);
  paintPlanters($('.demo-planters'));
  const surface = new MorphSurface(layer, panel);
  const opt = new GlassButton(source, {
    styled: false,
    interactive: false,
    refraction: 19,
    bezel: 11,
    blur: 2,
  });
  const lifetime = new AbortController();
  watchTheme(root, 'inherit', lifetime.signal, (theme) => {
    layer.dataset.theme = theme;
  });
  const scale = (rect) => Object.fromEntries(Object.entries(rect).map(([k, v]) => [k, (v * 255) / 229]));
  surface.configure(scale(sourceRect), scale(menuRect), source);
  const views = {
    menu: {
      stage: $('.compare-dom'),
      refresh: () => opt.refresh(),
      render(time) {
        sampleMenu(surface.motion, time);
        surface.draw();
      },
    },
    ...contactStages(box, icon),
  };
  let track,
    view,
    start,
    end,
    t = opens + 0.085,
    rate = 1,
    playing = false,
    remote = false,
    raf = 0,
    vfc = 0,
    prev = 0;
  function draw(s, seek = false) {
    t = Math.min(end, Math.max(start, s));
    // A same-frame seek need not generate another callback. Predict the
    // sample for the slider and confirm it with the actual decoded PTS.
    const interval = track.frameDuration;
    const requested = Math.floor((t + 0.0005) / interval) * interval;
    if (seek && remote && video.requestVideoFrameCallback) t = Math.max(start, Math.min(end, requested));
    view.render(t);
    $('#compare-clock').textContent = t.toFixed(3) + ' s';
    range.value = Math.round(1000 * (t - start));
    timeline.refresh();
    if (seek && remote) {
      // Seek inside a frame, away from a codec boundary, then correct to
      // its actual presentation timestamp even while paused.
      video.currentTime = Math.max(start, requested + interval / 4);
      if (video.requestVideoFrameCallback && !playing) syncFrame();
    }
  }
  function syncFrame() {
    if (vfc) video.cancelVideoFrameCallback(vfc);
    vfc = video.requestVideoFrameCallback((now, { mediaTime }) => {
      vfc = 0;
      if (!remote) return;
      // Chromium can deliver the only decoded frame of a paused seek
      // *before* 'seeked'. Accept it if it covers the requested time,
      // even while seeking is true. Ignore frames from a superseded seek.
      const delta = video.currentTime - mediaTime;
      const current = playing
        ? !video.seeking
        : delta >= -0.0005 && delta < track.frameDuration + 0.0005;
      const accepted = current && mediaTime >= start - track.frameDuration;
      if (accepted) {
        video.dataset.frameTime = String(mediaTime);
        draw(mediaTime);
        if (t >= end) {
          stop();
          return;
        }
      }
      if (playing || !accepted) syncFrame();
    });
  }
  const stop = () => {
    if (vfc) video.cancelVideoFrameCallback(vfc);
    vfc = 0;
    playing = false;
    cancelAnimationFrame(raf);
    video.pause();
    play.textContent = t >= end ? '重播' : '播放';
  };
  const seek = (time) => {
    stop();
    draw(time, true);
  };
  function tick(now) {
    if (!playing) return;
    if (remote) {
      if (!video.seeking && video.readyState >= 2 && video.currentTime >= start - 0.1)
        draw(video.currentTime);
    } else draw(t + Math.min(0.1, (now - prev) / 1000) * rate);
    prev = now;
    if (t >= end) {
      stop();
      return;
    }
    raf = requestAnimationFrame(tick);
  }
  function run() {
    if (t >= end - 0.005) draw(start, true);
    play.textContent = '暂停';
    playing = true;
    prev = performance.now();
    if (remote) {
      video.playbackRate = rate;
      video.play().catch((e) => {
        if (e.name !== 'AbortError') fail();
      });
    }
    cancelAnimationFrame(raf);
    if (remote && video.requestVideoFrameCallback) syncFrame();
    else raf = requestAnimationFrame(tick);
  }
  function release() {
    stop();
    remote = false;
    delete video.dataset.frameTime;
    video.removeAttribute('src');
    video.load();
    load.hidden = false;
  }
  function fail() {
    if (!remote) return;
    release();
    load.textContent = '重试连接';
    report.textContent = '暂时无法播放这段视频，左侧仍然可以离线逐帧查看。';
  }
  video.onerror = fail;
  load.onclick = () => {
    stop();
    load.hidden = true;
    remote = true;
    video.src = track.src + '#t=' + t;
    video.playbackRate = rate;
    video.onloadedmetadata = () => {
      if (remote) video.currentTime = t;
    };
    report.textContent = '两侧按原片帧时间同步。' + track.note;
    run();
  };
  play.onclick = () => (playing ? stop() : run());
  range.oninput = () => seek(start + Number(range.value) / 1000);
  for (const button of root.querySelectorAll('[data-step]')) {
    button.onclick = () => {
      const step = track.frameDuration;
      seek((Math.round(t / step) + Number(button.dataset.step)) * step);
    };
  }
  function resize() {
    if (box.clientWidth)
      for (const view of Object.values(views))
        view.stage.style.transform = 'scale(' + box.clientWidth / 255 + ')';
  }
  function setTrack(name) {
    if (!Object.hasOwn(tracks, name)) return;
    if (track) release();
    track = tracks[name];
    view = views[name];
    start = track.start;
    end = track.end;
    root.dataset.scene = name;
    selector.select(Object.keys(tracks).indexOf(name), { silent: true });
    for (const other of Object.values(views)) other.stage.hidden = other !== view;
    const [x, y, w, h, videoWidth] = track.crop;
    for (const b of root.querySelectorAll('.compare-box')) b.style.aspectRatio = w + '/' + h;
    video.style.width = (100 * videoWidth) / w + '%';
    video.style.left = (-100 * x) / w + '%';
    video.style.top = (-100 * y) / h + '%';
    video.setAttribute('aria-label', track.source + ' · ' + track.title);
    $('#compare-source-name').textContent = track.source;
    load.textContent = name === 'tap' ? '联网对照 MacStories 录屏' : '联网对照 Apple 原片';
    report.textContent = track.note + ' 点击原片后联网，上方倍速同时控制两侧播放。';
    range.max = Math.round(1000 * (end - start));
    range.setAttribute('aria-label', track.title + '时间轴');
    for (const old of actions.querySelectorAll('[data-frame]')) {
      ui.unmount(old);
      old.remove();
    }
    for (const [ms, title] of track.prompts) {
      const cue = document.createElement('button');
      cue.type = 'button';
      cue.dataset.lg = 'button';
      cue.dataset.frame = ms;
      cue.textContent = title;
      cue.onclick = () => seek(start + ms / 1000);
      actions.append(cue);
    }
    ui.scan(actions);
    resize();
    view.refresh();
    draw(track.at);
    play.textContent = '播放';
  }
  $('.compare-tabs').addEventListener('glassselect', ({ detail }) => {
    setTrack(selector.buttons[detail.index].dataset.track);
  });
  new ResizeObserver(resize).observe(box);
  setTrack('menu');
  function close() {
    release();
    root.hidden = true;
    document.querySelector('#compare-toggle').setAttribute('aria-expanded', 'false');
  }
  $('#stop-compare').onclick = () => {
    close();
    document.querySelector('#compare-toggle').focus({ preventScroll: true });
  };
  return {
    open() {
      root.hidden = false;
      resize();
      view.refresh();
      draw(t);
    },
    close,
    speed(n) {
      rate = n;
      video.playbackRate = n;
    },
  };
}
