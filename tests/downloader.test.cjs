/**
 * @fileoverview Zero-dependency contract tests for the page-world downloader.
 * Run with: node --test tests/downloader.test.cjs
 * Uses synthetic Telegram manager proxies and DOM events; does not require login.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'js/telegram-contextScript.js'), 'utf8');

/** @param {Object} opts @returns {Object} */
function harness(opts = {}) {
  const handlers = new Map();
  const saved = [];
  const refs = new Map();
  let reference = 0;
  let clicks = 0;
  const location = {origin: 'https://web.telegram.org'};
  const base = {
    style: {},
    setAttribute(name, value) { this[name] = value; },
    getAttribute(name) { return this[name] || null; },
    appendChild() {},
    remove() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    classList: {contains() { return false; }}
  };
  const document = {
    documentElement: Object.create(base),
    body: Object.create(base),
    querySelector: selector => opts.querySelector?.(selector) || null,
    createElement: tag => {
      if (tag !== 'a') return Object.create(base);
      const anchor = Object.assign(Object.create(base), {
        click() {saved.push({name: this.download, blob: refs.get(this.href)});}
      });
      return anchor;
    },
    addEventListener(type, handler) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(handler);
    },
    dispatchEvent(event) {
      for (const handler of handlers.get(event.type) || []) handler(event);
      return true;
    }
  };
  const timers = [];
  const url = class extends URL {};
  url.createObjectURL = blob => {
    const ref = `blob:https://web.telegram.org/generated-${++reference}`;
    refs.set(ref, blob);
    return ref;
  };
  url.revokeObjectURL = ref => refs.delete(ref);
  const window = {
    location,
    rootScope: {managers: opts.managers || {}},
    setTimeout: fn => {timers.push(fn); return timers.length;},
  };
  const context = vm.createContext({
    window, document, URL: url, Response, Blob, CustomEvent, AbortController,
    MouseEvent: class {constructor(type) {this.type = type;}},
    console: {warn() {}, error() {}},
    fetch: opts.fetch || (async () => {throw Error('Unexpected fetch');}),
    getComputedStyle: () => ({display: 'block'}),
    setTimeout: (fn) => {timers.push(fn); return timers.length;}
  });
  vm.runInContext(source, context);
  /** @param {Object} media @returns {Promise<boolean>} */
  function request(media) {
    return new Promise(resolve => {
      const id = media.request_id;
      document.addEventListener('tvd_download_done', e => {
        if (e.detail.request_id === id) resolve(e.detail.ok);
      });
      document.dispatchEvent(new CustomEvent('tvd_media_download', {
        detail: {type: 'single', media}
      }));
    });
  }
  return {request, saved, document, window, refs, timers, get clicks() {return clicks;}};
}

function documentData(id, name = 'original.mp4') {
  return {id, dc_id: 2, access_hash: 'access', file_reference: 'reference',
    size: 4, mime_type: 'video/mp4', file_name: name,
    attributes: [{_: 'documentAttributeVideo', w: 1920, h: 1080}]};
}

function rangeResponse(data, from = 0, total = data.length, mime = 'video/mp4') {
  const bytes = data.slice(from, Math.min(from + 1024 * 1024, data.length));
  return new Response(bytes, {status: 206, headers: {
    'Content-Range': `bytes ${from}-${from + bytes.length - 1}/${total}`,
    'Content-Type': mime
  }});
}

test('grouped files use the primary attachment bytes, original names and each raw Web K ID', async () => {
  const files = [
    ['scan.part.bmp', 'image/bmp', [66, 77, 0, 1]],
    ['manual.pdf', 'application/pdf', [37, 80, 68, 70]],
    ['bundle.zip', 'application/zip', [80, 75, 3, 4]],
  ];
  const lookups = [];
  const sources = [];
  const app = harness({
    managers: {appMessagesManager: {getMessageByPeer: async (pid, mid) => {
      lookups.push([pid, mid]);
      const index = mid - 4295071626;
      const [name, mime] = files[index];
      const doc = {...documentData(String(500 + index), ''), mime_type: mime,
        attributes: [{_: 'documentAttributeFilename', file_name: name}]};
      return {grouped_id: '45', media: {document: doc}};
    }}},
    fetch: async url => {
      const descriptor = JSON.parse(decodeURIComponent(url.split('/').at(-1)));
      sources.push(descriptor.location.id);
      const [, mime, bytes] = files[Number(descriptor.location.id) - 500];
      return rangeResponse(Uint8Array.from(bytes), 0, bytes.length, mime);
    }
  });
  for (const [index, [name, , bytes]] of files.entries()) {
    assert.equal(await app.request({type: 'document', request_id: 'file-' + index,
      pid: '-45', mid: String(4295071626 + index)}), true);
    const suffix = '.p.2h.m.' + (104330 + index) + '.g.2i';
    assert.equal(app.saved[index].name, name.replace(/\.[^.]+$/, suffix + '$&'));
    assert.deepEqual([...new Uint8Array(await app.saved[index].blob.arrayBuffer())], bytes);
  }
  assert.deepEqual(lookups, [[-45, 4295071626], [-45, 4295071627], [-45, 4295071628]]);
  assert.deepEqual(sources, ['500', '501', '502']);
});

test('unavailable or truncated grouped files never fall back to thumbnails, viewers or alternatives', async () => {
  const original = documentData('10', 'original.bmp');
  const other = documentData('11', 'preview.mp4');
  const sources = [];
  const selectors = [];
  const app = harness({
    managers: {appMessagesManager: {getMessageByPeer: async (_, mid) => {
      if (mid === 1) return null;
      if (mid === 2) return {media: {webpage: {document: other}}};
      return {media: {document: original, alt_documents: [other]}};
    }}},
    querySelector: selector => { selectors.push(selector); return null; },
    fetch: async url => {
      sources.push(url);
      if (sources.length === 1) return new Response(null, {status: 403});
      return new Response(Uint8Array.of(1, 2, 3));
    }
  });
  for (const mid of ['1', '2', '3', '4']) {
    assert.equal(await app.request({request_id: 'fail-' + mid, type: 'document', mid, pid: '-45',
      media_url: 'blob:https://web.telegram.org/thumbnail', fallback_selector: '.preview'}), false);
  }
  assert.deepEqual(sources.map(url => JSON.parse(decodeURIComponent(url.split('/').at(-1))).location.id),
    ['10', '10']);
  assert.deepEqual(selectors, []);
  assert.deepEqual(app.saved, []);
});

test('requests the largest Telegram photo variant without opening viewer', async () => {
  const photo = {_: 'photo', id: 20, sizes: [
    {_: 'photoSize', type: 'y', w: 1280, h: 853, size: 350000},
    {_: 'photoSize', type: 'w', w: 2560, h: 1706, size: 1000000}
  ]};
  let requestedSize;
  const managers = {
    appMessagesManager: {getMessageByPeer: async () => ({id: 123, media: {photo}})},
    apiFileManager: {downloadMediaURL: async ({thumb}) => {
      requestedSize = thumb;
      return 'blob:https://web.telegram.org/full';
    }}
  };
  const app = harness({managers, fetch: async () => new Response(new Uint8Array([1,2,3]), {
    headers: {'Content-Type': 'image/jpeg', 'Content-Length': '3'}
  })});
  const ok = await app.request({request_id: 'photo', type: 'image', pid: '-45', mid: '123'});
  assert.equal(ok, true);
  assert.equal(requestedSize.w, 2560);
  assert.equal(app.saved.length, 1);
  assert.equal(app.saved[0].name, 'photo.p.2h.m.123.jpg');
  assert.deepEqual([...new Uint8Array(await app.saved[0].blob.arrayBuffer())], [1,2,3]);
});

test('prefers original uploaded video even when alternatives have equal resolution', async () => {
  const primary = documentData('original');
  const alt = {...documentData('transcoded', 'alternative.mp4'), size: 2};
  const fetched = [];
  const managers = {appMessagesManager: {getMessageByPeer: async () => ({
    id: 12, media: {document: primary, alt_documents: [alt]}
  })}};
  const app = harness({managers, fetch: async url => {
    const id = JSON.parse(decodeURIComponent(String(url).split('/').at(-1))).location.id;
    fetched.push(id);
    return rangeResponse(Uint8Array.of(9,8,7,6));
  }});
  const ok = await app.request({request_id: 'video', type: 'video', pid: '-45', mid: '12'});
  assert.equal(ok, true);
  assert.deepEqual(fetched, ['original']);
  assert.equal(app.saved[0].name, 'original.p.2h.m.12.mp4');
});

test('tries the alternate document if fetching the original actually fails', async () => {
  const primary = documentData('original');
  const alt = documentData('transcoded', 'alternative.mp4');
  const fetched = [];
  const managers = {appMessagesManager: {getMessageByPeer: async () => ({
    media: {document: primary, alt_documents: [alt]}
  })}};
  const app = harness({managers, fetch: async url => {
    const id = JSON.parse(decodeURIComponent(String(url).split('/').at(-1))).location.id;
    fetched.push(id);
    if (id === 'original') return new Response('Forbidden', {status: 403});
    return rangeResponse(Uint8Array.of(4,5,6,7));
  }});
  assert.equal(await app.request({request_id:'retry', type:'video', pid:'-45', mid:'12'}), true);
  assert.deepEqual(fetched, ['original', 'transcoded']);
  assert.equal(app.saved[0].name, 'alternative.p.2h.m.12.mp4');
});

test('reassembles every verified byte-range segment, in order', async () => {
  const bytes = new Uint8Array(2 * 1024 * 1024 + 17);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  const offsets = [];
  const app = harness({fetch: async (_, config) => {
    const start = Number(config.headers.Range.match(/bytes=(\d+)-/)[1]);
    offsets.push(start);
    return rangeResponse(bytes, start, bytes.length);
  }});
  const request = {request_id:'ranges', type:'video', media_url:'https://web.telegram.org/k/stream/test'};
  assert.equal(await app.request(request), true);
  assert.deepEqual(offsets, [0, 1024 * 1024, 2 * 1024 * 1024]);
  const result = new Uint8Array(await app.saved[0].blob.arrayBuffer());
  assert.deepEqual(result, bytes);
});

test('rejects a truncated HTTP 206 response instead of saving corrupt data', async () => {
  const app = harness({fetch: async () => new Response(Uint8Array.of(1,2), {
    status:206, headers: {'Content-Range':'bytes 0-3/4','Content-Type':'video/mp4'}
  })});
  assert.equal(await app.request({request_id:'bad', type:'video',
    media_url:'https://web.telegram.org/k/stream/test'}), false);
  assert.equal(app.saved.length, 0);
});

test('does not fetch an arbitrary external URL supplied through the event', async () => {
  let called = false;
  const app = harness({fetch: async () => {called = true; throw Error('Must not fetch');}});
  assert.equal(await app.request({request_id:'external', type:'video',
    media_url:'https://example.org/bad.mp4'}), false);
  assert.equal(called, false);
});

/** Independently encode a signed 64-bit integer with ZigZag + lowercase Base36. */
function referenceId(value) {
  const integer = BigInt(value);
  const zigzag = integer < 0n ? (-integer * 2n - 1n) : (integer * 2n);
  return zigzag.toString(36);
}

/** Decode Base36 without passing large values through JavaScript Number. */
function decodeReferenceId(encoded) {
  assert.match(encoded, /^[0-9a-z]+$/);
  let value = 0n;
  for (const digit of encoded) value = value * 36n + BigInt(parseInt(digit, 36));
  return (value & 1n) === 0n ? value / 2n : -(value + 1n) / 2n;
}

test('ZigZag Base36 is canonical, variable-length, lowercase, and reversible', () => {
  const values = [
    '-9223372036854775808', '-123456789012345', '-45', '-1',
    '0', '1', '45', '123456789012345', '9223372036854775807'
  ];
  const representations = values.map(value => referenceId(value));
  assert.equal(new Set(representations).size, values.length);
  for (const value of values) assert.equal(decodeReferenceId(referenceId(value)), BigInt(value));
  assert.equal(referenceId('-45'), '2h');
  assert.equal(referenceId('45'), '2i');
  assert.equal(referenceId('-1'), '1');
  assert.equal(referenceId('0'), '0');
  assert.equal(referenceId('1'), '2');
  assert.equal(referenceId('-9223372036854775808').length, 13);
  assert.equal(referenceId('9223372036854775807').length, 13);
  assert.equal(referenceId('-45').length, 2, 'small negative IDs must not use sign-extension padding');
});

/** A 200 response is sufficient for exercising the filename save path. */
function smallVideoResponse(mime = 'video/mp4') {
  return new Response(Uint8Array.of(1, 2, 3), {
    headers: {'Content-Type': mime, 'Content-Length': '3'}
  });
}

test('album videos use original basenames, normalized mids, and exact reversible IDs', async () => {
  const groupedId = '5555555555555';
  const seen = [];
  const managers = {appMessagesManager: {getMessageByPeer: async (pid, mid) => {
    seen.push([pid, mid]);
    return {grouped_id: groupedId, media: {document: documentData('clip', 'holiday.part1.mp4')}};
  }}};
  const app = harness({managers, fetch: async () => smallVideoResponse()});
  assert.equal(await app.request({request_id: 'album-1', pid: '-45', mid: '4295071626', type: 'video'}), true);
  assert.equal(await app.request({request_id: 'album-2', pid: '-45', mid: '4295071627', type: 'video'}), true);
  assert.deepEqual(seen, [[-45, 4295071626], [-45, 4295071627]],
    'Web K lookup must receive the original (not normalized) mid');
  const suffix = `.p.${referenceId(-45)}.m.`;
  const gidSuffix = `.g.${referenceId(groupedId)}.mp4`;
  assert.deepEqual(app.saved.map(item => item.name), [
    `holiday.part1${suffix}104330${gidSuffix}`,
    `holiday.part1${suffix}104331${gidSuffix}`,
  ]);
  assert.equal(decodeReferenceId(referenceId(groupedId)), BigInt(groupedId));
  assert.equal(decodeReferenceId(referenceId(-45)), -45n);
});

test('unnamed standalone videos and signed negative mids use readable prefixes', async () => {
  const managers = {appMessagesManager: {getMessageByPeer: async () => ({
    media: {document: documentData('video', '')}
  })}};
  const app = harness({managers, fetch: async () => smallVideoResponse('video/webm')});
  assert.equal(await app.request({request_id: 'negative', pid: '-45', mid: '-3', type: 'video'}), true);
  assert.equal(app.saved[0].name, `video.p.${referenceId(-45)}.m.-3.webm`);
});

test('album IDs remain exact at the signed 64-bit limit and unsafe numbers are omitted', async () => {
  let group = '9223372036854775807';
  const managers = {appMessagesManager: {getMessageByPeer: async () => ({
    grouped_id: group, media: {document: documentData('video', 'clip.mp4')}
  })}};
  const app = harness({managers, fetch: async () => smallVideoResponse()});
  assert.equal(await app.request({request_id: 'max-group', pid: '-45', mid: '101', type: 'video'}), true);
  assert.equal(app.saved[0].name,
    `clip.p.${referenceId(-45)}.m.101.g.${referenceId(group)}.mp4`);
  group = Number.MAX_SAFE_INTEGER + 2;
  assert.equal(await app.request({request_id: 'unsafe-group', pid: '-45', mid: '102', type: 'video'}), true);
  assert.equal(app.saved[1].name, `clip.p.${referenceId(-45)}.m.102.mp4`);
  group = '-9223372036854775808';
  assert.equal(await app.request({request_id: 'min-group', pid: '-45', mid: '103', type: 'video'}), true);
  assert.equal(app.saved[2].name,
    `clip.p.${referenceId(-45)}.m.103.g.${referenceId(group)}.mp4`);
  assert.equal(decodeReferenceId(referenceId(group)), BigInt(group));
});

test('a source without peer/message identity does not invent ID suffixes', async () => {
  const app = harness({fetch: async () => smallVideoResponse()});
  const ok = await app.request({
    request_id: 'dom-only', type: 'video', media_url: 'https://web.telegram.org/k/stream/test'
  });
  assert.equal(ok, true);
  assert.equal(app.saved[0].name, 'video.mp4');
});

test('DOM fallback retains the metadata basename but uses the fetched extension', async () => {
  const managers = {appMessagesManager: {getMessageByPeer: async () => ({
    media: {document: documentData('primary', 'holiday.original.avi')}
  })}};
  const app = harness({managers, fetch: async url => {
    if (String(url).includes('%7B')) return new Response('Forbidden', {status: 403});
    return smallVideoResponse('video/webm');
  }});
  const ok = await app.request({
    request_id: 'fallback-name', type: 'video', pid: '-45', mid: '123',
    media_url: 'https://web.telegram.org/k/stream/fallback'
  });
  assert.equal(ok, true);
  assert.equal(app.saved[0].name, `holiday.original.p.${referenceId(-45)}.m.123.webm`);
});
