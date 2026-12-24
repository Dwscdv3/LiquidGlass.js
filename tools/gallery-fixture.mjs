// A self-contained, synthetic data set for local tests. No application server,
// real accounts, production images or third-party network calls are involved.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { landscape } from '../demo/landscape.js';
export function galleryFixture(narrow = false, art = landscape, book) {
  const labels = [
    '云海之上',
    '盛夏列车',
    '蓝调时刻',
    '冬日来信',
    '南风吹过',
    '晓色',
    '流光',
    '潮汐之间',
    '晚星',
    '薄荷色的岛',
    '栖鸟',
    '四月平原',
    '山海来信',
    '白露',
    '夏日终曲',
    '落日之后',
  ];
  const names = [
    '远野',
    '白川遥',
    '青柠海',
    '小澄',
    '蓝屿',
    '林清和',
    '光年',
    '橙夏',
    '杉原',
    '四月风',
    '眠月',
    '晚川',
    '花信',
    '望舒',
    '游云',
    '青木',
  ];
  const subjects = ['山野', '沿海', '暮色', '水彩', '晴空', '风景', '远行', '星空'];
  const authors = names.map((name, i) => ({
    author_id: String(3001 + i),
    name,
    count: 10,
    works: 10,
    score: 5 - (i % 6),
    followed: i % 3 !== 2,
    last_sync: 1700000000,
  }));
  const tags = subjects.map((tag) => ({ tag, count: 20, own: 20 }));
  const items = Array.from({ length: 160 }, (_, i) => ({
    pid: String(10000 + i),
    bid: String(90001 + i),
    type: 'illust',
    source: i % 7 === 4 ? 'illustPrivate' : 'illustPublic',
    title: labels[i % 16] + (i >= 16 ? '  ' + String(Math.floor(i / 16) + 1).padStart(2, '0') : ''),
    author: names[i % 16],
    author_id: authors[i % 16].author_id,
    status: 'ok',
    pages: 1,
    localPages: [0],
    hasImage: true,
    width: 720,
    height: 960,
    tags: ['风景', subjects[(i + 2) % 8]],
    bookmark_tags: [subjects[i % 8], 8 + (i % 3) + '/10'],
  }));
  if (book) {
    Object.assign(items[0], { pages: 5, localPages: [0, 1, 2, 3, 4] });
    items.unshift({
      ...items[5],
      pid: book.pid,
      bid: '90000',
      type: 'novel',
      source: 'novelPublic',
      title: book.title,
      pages: book.pages,
      hasImage: false,
      hasCover: true,
      localNovel: true,
      localPages: [],
      tags: ['短篇', '渡口'],
      bookmark_tags: ['远行', '9/10'],
    });
  }
  const sources = ['illustPublic', 'illustPrivate', 'novelPublic', 'novelPrivate'].map((key, i) => {
    const count = items.filter((r) => r.source === key).length;
    return {
      key,
      count,
      label: ['公开插画', '私密插画', '公开小说', '私密小说'][i],
      total: count,
      done: count,
      missing: 0,
      pages: { total: count, done: count, missing: 0 },
    };
  });
  const queue = {
    pending: 0,
    active: 0,
    workers: [],
    recent: [],
    failed: 0,
    done: 0,
    waiting: [],
    ghosts: [],
    paused: false,
  };
  const settings = {
    leftOpen: !narrow,
    rightOpen: false,
    autoDownload: false,
    cardWidth: 210,
    authorSort: 'count',
    ratio: '3:4',
    showOwnTags: true,
    showTags: true,
    showRating: false,
    overlayInfo: false,
    filterSources: ['public'],
    filterTypes: ['illust'],
  };
  const stats = { sources, queue, artists: { followed: 10 }, pool: null };
  const accounts = [
    { uid: '1001', name: '晴日' },
    { uid: '1002', name: '夜航' },
  ];
  function data(url, method = 'GET', body) {
    const { pathname, searchParams: q } = new URL(url, 'http://gallery.test');
    const api = pathname.replace(/^\/api\//, '');
    if (book && api === 'novel/' + book.pid && method === 'GET') return book;
    if (book && api === 'novel-reading/' + book.pid && method === 'POST') {
      const patch = JSON.parse(body);
      if (patch.op === 'progress' && patch.uid === book.reading.uid) {
        Object.assign(book.reading, { position: patch.position, percent: patch.percent });
        return book.reading;
      }
      throw Error('Only temporary reading progress is supported');
    }
    if (api.startsWith('series/')) return { entries: [] };
    if (method !== 'GET') {
      if (api === 'settings' && body) Object.assign(settings, JSON.parse(body).settings ?? {});
      return { ok: true };
    }
    switch (api) {
      case 'settings':
        return { settings };
      case 'accounts':
        return { current: '1001', accounts };
      case 'state':
        return { ...stats, account: { uid: accounts[0].uid, name: accounts[0].name } };
      case 'stats':
        return stats;
      case 'queue':
        return queue;
      case 'artist-fetch/status':
        return { fetch: { running: false } };
      case 'tags':
        return { tags, groups: [] };
      case 'authors':
        return { authors };
      case 'thumb-config':
        return { version: 1 };
      case 'tag-usage':
        return { usage: {} };
      case 'pagescope':
        return {
          pages: { total: items.length, missing: 0, done: items.length },
          total: items.length,
          done: items.length,
          missing: 0,
          firstMissing: 0,
        };
      case 'records': {
        const offset = Number(q.get('offset') || 0),
          limit = Number(q.get('limit') || 160);
        let list = items.filter(
          (r) =>
            (!q.get('sources') || q.get('sources').includes(r.source)) &&
            (!q.get('author') || q.get('author') === r.author_id) &&
            (!q.get('types') || q.get('types').includes(r.type))
        );
        if (q.get('sort') === 'asc') list = list.reverse();
        const query = (q.get('q') || '').trim();
        if (query && !query.includes(':'))
          list = list.filter((r) =>
            [r.title, r.author, ...r.tags, ...r.bookmark_tags].join(' ').includes(query)
          );
        return { total: list.length, items: list.slice(offset, offset + limit) };
      }
      default:
        return {
          ok: true,
          idle: true,
          artists: [],
          items: [],
          groups: [],
          tags: [],
          sources: [],
          usage: {},
          files: [],
          description: '',
          running: false,
        };
    }
  }

  return { data, art };
}

export const galleryOrigin = 'http://gallery.test';
export const galleryWeb = '.worktrees/PERView/web';
const types = { html: 'text/html', css: 'text/css', js: 'application/javascript', svg: 'image/svg+xml' };

// Real gallery responses are already raster images. Encode the synthetic
// artwork once outside the trace, keeping the usual URLs for each record.
export async function galleryJpegs(browser, width = 384, height = 512) {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  try {
    const { art } = galleryFixture();
    const sources = Array.from({ length: 16 }, (_, k) => art('/api/thumb/' + (10000 + k)));
    const jpeg = await page.evaluate(
      async ({ sources, width, height }) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        const results = [];
        for (const svg of sources) {
          const img = new Image();
          img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
          await img.decode();
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          results.push(canvas.toDataURL('image/jpeg', 0.88).split(',')[1]);
        }
        return results;
      },
      { sources, width, height }
    );
    return jpeg.map((s) => Buffer.from(s, 'base64'));
  } finally {
    await page.close();
  }
}

// Intercept the entire page, including the UI and media requests. There is
// no fallback to a running application or to external network resources.
export async function routeGallery(
  page,
  fixture,
  errors,
  readAsset = (name) => readFile(join(galleryWeb, name))
) {
  const media = [];
  const paths = new Map();
  await page.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    // Sidebar avatar HEAD/GET jobs continue independently after the grid renders.
    if (!['GET', 'HEAD'].includes(req.method()) || /^\/api\/(thumb|full|media)\/\d+/.test(path))
      media.push([req.method(), path]);
    if (url.origin !== galleryOrigin) {
      errors.push('external ' + url.origin);
      return route.abort();
    }
    if (/^\/api\/(avatar|thumb|full)\/\d+/.test(path))
      return route.fulfill({ contentType: types.svg, body: fixture.art(path) });
    if (path.startsWith('/api/')) {
      paths.set(path, (paths.get(path) || 0) + 1);
      return route.fulfill({ json: fixture.data(url.href, req.method(), req.postData()) });
    }
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (!/^[\w.-]+\.(js|html|css|svg)$/.test(name)) return route.abort();
    return route.fulfill({
      contentType: types[name.split('.').at(-1)] + ';charset=utf-8',
      body: await readAsset(name),
    });
  });
  return { media, paths };
}
