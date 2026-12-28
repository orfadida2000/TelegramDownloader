/**
 * @fileoverview Isolated-world smoke tests for module load order and API wiring.
 * No browser or external dependencies required: node --test tests/content.test.cjs
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const base = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8'));

test('every manifest asset exists and content scripts are registered in order', () => {
  for (const script of manifest.content_scripts[0].js) {
    assert.equal(fs.existsSync(path.join(base, script)), true, `Missing ${script}`);
  }
  for (const css of manifest.content_scripts[0].css) {
    assert.equal(fs.existsSync(path.join(base, css)), true, `Missing ${css}`);
  }
  assert.equal(manifest.content_scripts[0].js.at(0), 'js/content/core.js');
  assert.equal(manifest.content_scripts[0].js.at(-1), 'js/content/main.js');
  assert.ok(manifest.web_accessible_resources[0].resources.includes('js/telegram-contextScript.js'));
});

test('all content modules load without their old Webpack/Vue runtime', () => {
  const attributes = new Map();
  const scripts = [];
  const element = {
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementsByClassName: () => [],
    getAttribute: key => attributes.get(key) || null,
    setAttribute: (key, value) => attributes.set(key, value),
    contains: () => false,
    appendChild: node => scripts.push(node),
    addEventListener() {},
    classList: {contains: () => false}
  };
  const context = vm.createContext({
    window: {
      setInterval() {}, setTimeout() {}, clearTimeout() {}
    },
    document: {
      body: element, head: element, documentElement: element,
      querySelector: () => null, querySelectorAll: () => [],
      getElementById: () => null,
      createElement: type => ({...element, style: {}, type})
    },
    navigator: {language: 'he-IL'},
    chrome: {runtime: {getURL: value => `chrome-extension://mock/${value}`}},
    MutationObserver: class {observe() {}},
    crypto: {randomUUID: () => 'mock-uuid'},
    console,
    setTimeout() {}, setInterval() {}, clearTimeout() {}
  });
  for (const filename of manifest.content_scripts[0].js) {
    const code = fs.readFileSync(path.join(base, filename), 'utf8');
    vm.runInContext(code, context, {filename});
  }
  const app = context.TelegramLocalDownloader;
  assert.equal(app.started, true);
  assert.equal(app.i18.t('dialog.butImg'), 'הורדת תמונה');
  assert.equal(typeof app.chat.initialButtonsDownload, 'function');
  assert.equal(typeof app.albums.handleAlbumItem, 'function');
  assert.equal(typeof app.downloads.triggerEvent, 'function');
  assert.equal(typeof app.sidebar.initialInfoButtonsDownload, 'function');
  assert.equal(scripts.length, 1, 'Exactly one page-world script should be injected');
  assert.equal(scripts[0].src, 'chrome-extension://mock/js/telegram-contextScript.js');
  // Re-run main; its namespace guard must suppress duplicate observers/scripts.
  vm.runInContext(fs.readFileSync(path.join(base, 'js/content/main.js'), 'utf8'), context);
  assert.equal(scripts.length, 1);
});

test('fallback locators are stable and do not replace Telegram message IDs', () => {
  const code = ['core.js', 'locales.js', 'utils.js']
    .map(name => fs.readFileSync(path.join(base, 'js/content', name), 'utf8'));
  const vmContext = vm.createContext({
    globalThis: {}, crypto: {randomUUID: () => 'stable-id'}, navigator: {language: 'en'}
  });
  for (const source of code) vm.runInContext(source, vmContext);
  const attrs = new Map([['data-mid', '5232']]);
  const node = {
    getAttribute: key => attrs.get(key) || null,
    setAttribute: (key, value) => attrs.set(key, value)
  };
  const mark = vmContext.globalThis.TelegramLocalDownloader.utils.markFallbackTarget;
  assert.equal(mark(node), '[data-tvd-fallback-id="stable-id"]');
  assert.equal(mark(node), '[data-tvd-fallback-id="stable-id"]');
  assert.equal(attrs.get('data-mid'), '5232');
});

/** Minimal DOM shared by the chat control and badge tests. */
function makeChatDom() {
  class MockElement {
    constructor(tag = 'div', className = '') {
      this.tag = tag;
      this.className = className;
      this.children = [];
      this.parentElement = null;
      this.listeners = new Map();
      this.attributes = new Map();
      this.checked = false;
      this.disabled = false;
      this.src = '';
    }
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    remove() {
      const siblings = this.parentElement.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentElement = null;
    }
    setAttribute(name, value) { this.attributes.set(name, value); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    matches(selector) {
      if (selector.includes(',')) return selector.split(',').some(s => this.matches(s.trim()));
      if (selector.includes(' > ')) {
        const [parent, child] = selector.split(' > ');
        return this.matches(child) && this.parentElement?.matches(parent);
      }
      if (selector.startsWith('.') && selector.slice(1).includes('.')) {
        return selector.slice(1).split('.').every(name => this.matches('.' + name));
      }
      const match = /^(\w+)?(?:\.([\w-]+))?$/.exec(selector);
      return Boolean(match && (!match[1] || this.tag === match[1]) &&
        (!match[2] || this.className.split(/\s+/).includes(match[2])));
    }
    querySelectorAll(selector) {
      if (selector.startsWith(':scope > ')) {
        return this.children.filter(child => child.matches(selector.slice(9)));
      }
      const result = [];
      const visit = node => {
        for (const child of node.children) {
          if (child.matches(selector)) result.push(child);
          visit(child);
        }
      };
      visit(this);
      return result;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    getElementsByClassName(name) { return this.querySelectorAll(`.${name}`); }
    closest(selector) {
      for (let node = this; node; node = node.parentElement) {
        if (node.matches(selector)) return node;
      }
      return null;
    }
    addEventListener(type, handler) {
      const listeners = this.listeners.get(type) || [];
      listeners.push(handler);
      this.listeners.set(type, listeners);
    }
    async click() {
      if (this.disabled) return;
      if (this.type === 'checkbox') {
        this.checked = !this.checked;
        for (const callback of this.listeners.get('change') || []) await callback();
      }
      for (const callback of this.listeners.get('click') || []) {
        await callback({preventDefault() {}, stopPropagation() {}});
      }
    }
  }

  return MockElement;
}

function badgeFixture() {
  const MockElement = makeChatDom();
  const context = vm.createContext({
    Element: MockElement,
    document: {createElement: tag => new MockElement(tag)},
  });
  for (const file of ['core.js', 'ui.js']) {
    vm.runInContext(fs.readFileSync(path.join(base, 'js/content', file), 'utf8'), context);
  }
  const bubble = new MockElement('div', 'bubble');
  bubble.setAttribute('data-mid', '4295071626');
  const wrapper = bubble.appendChild(new MockElement('div', 'bubble-content-wrapper'));
  const content = wrapper.appendChild(new MockElement('div', 'bubble-content'));
  const scan = () => context.TelegramLocalDownloader.ui.refreshMessageBadges(wrapper);
  const ids = () => wrapper.querySelectorAll('.tvd-message-id').map(el => el.getAttribute('data-tvd-mid'));
  return {MockElement, context, bubble, wrapper, content, scan, ids};
}

test('standalone badges track the server ID through reuse and disappear without valid media', () => {
  const {MockElement, bubble, content, scan, ids} = badgeFixture();
  content.appendChild(new MockElement('div', 'reply')).appendChild(new MockElement('img', 'media-photo'));
  scan();
  assert.deepEqual(ids(), []);
  const attachment = content.appendChild(new MockElement('div', 'attachment'));
  const photo = attachment.appendChild(new MockElement('img', 'media-photo'));
  scan();
  assert.deepEqual(ids(), ['104330']);
  const first = attachment.querySelector('.tvd-message-id');
  assert.equal(first.getAttribute('dir'), 'ltr');
  assert.equal(bubble.getAttribute('data-mid'), '4295071626');
  photo.remove();
  const video = attachment.appendChild(new MockElement('video', 'media-video'));
  bubble.setAttribute('data-mid', '-3');
  scan();
  assert.deepEqual(ids(), ['-3']);
  assert.equal(attachment.querySelector('.tvd-message-id'), first);
  for (const raw of ['', 'bad', '0', '4294967296', '8589934592', '-9007199254740992']) {
    bubble.setAttribute('data-mid', raw);
    scan();
    assert.deepEqual(ids(), [], raw);
  }
  bubble.setAttribute('data-mid', '123');
  bubble.className = 'bubble is-sending';
  scan();
  assert.deepEqual(ids(), []);
  bubble.className = 'bubble';
  scan();
  assert.deepEqual(ids(), ['123']);
  video.remove();
  scan();
  assert.deepEqual(ids(), []);
});

test('the chat observer refreshes a recycled bubble without waiting for the next scan', () => {
  const {MockElement, context, bubble, wrapper, content, ids} = badgeFixture();
  const app = context.TelegramLocalDownloader;
  app.chat = {initialButtonsDownload() {}};
  app.sidebar = {initialInfoButtonsDownload() {}, scheduleInfoButtonsDownload() {}};
  context.document.body = new MockElement('body');
  context.document.documentElement = new MockElement('html');
  context.document.documentElement.setAttribute('data-tvd-page-inject', '1');
  context.window = {setInterval() {}};
  let notify;
  context.MutationObserver = class {
    constructor(callback) { notify = callback; }
    observe(target, options) { assert.ok(options.attributeFilter.includes('data-mid')); }
  };
  vm.runInContext(fs.readFileSync(path.join(base, 'js/content/main.js'), 'utf8'), context);
  const attachment = content.appendChild(new MockElement('div', 'attachment'));
  const duration = attachment.appendChild(new MockElement('span', 'video-time'));
  bubble.isConnected = true;
  notify([{target: bubble, type: 'childList', addedNodes: [wrapper], removedNodes: []}]);
  assert.deepEqual(ids(), ['104330']);
  bubble.setAttribute('data-mid', '4295071627');
  notify([{target: bubble, type: 'attributes', attributeName: 'data-mid'}]);
  assert.deepEqual(ids(), ['104331']);
  duration.remove();
  attachment.isConnected = true;
  notify([{target: attachment, type: 'childList', addedNodes: [], removedNodes: [duration]}]);
  assert.deepEqual(ids(), []);
});

test('album tiles and grouped files never borrow a parent or sibling ID', () => {
  for (const kind of ['album-item', 'document-container']) {
    const {MockElement, content, scan, ids} = badgeFixture();
    const host = content.appendChild(new MockElement('div', kind === 'album-item' ? 'attachment' : 'message'));
    const items = ['4295071627', null, '4295071629'].map(mid => {
      const item = host.appendChild(new MockElement('div', kind));
      if (mid) item.setAttribute('data-mid', mid);
      item.appendChild(new MockElement('div', kind === 'album-item' ? 'media-photo' : 'document-wrapper'));
      return item;
    });
    scan();
    scan();
    assert.deepEqual(ids(), ['104331', '104333']);
    assert.equal(items[1].querySelector('.tvd-message-id'), null);
    items[1].setAttribute('data-mid', '4295071628');
    items[2].setAttribute('data-mid', '');
    scan();
    assert.deepEqual(ids(), ['104331', '104332']);
    const parent = items[0].querySelector('.tvd-message-id').parentElement;
    assert.equal(parent, kind === 'album-item' ? items[0] : items[0].querySelector('.document-wrapper'));
  }
});

/** Build Web K document cards, including the misleading image thumbnails. */
function documentGroupFixture({count = 8, thumbnails = true, respond = async () => true} = {}) {
  const {MockElement, bubble, wrapper, content, context} = badgeFixture();
  bubble.className = 'bubble is-multiple-documents is-grouped document-message';
  bubble.setAttribute('data-peer-id', '-45');
  const message = content.appendChild(new MockElement('div', 'message spoilers-container'));
  const cards = Array.from({length: count}, (_, index) => {
    const card = message.appendChild(new MockElement('div', 'document-container grouped-item'));
    card.setAttribute('data-mid', String(4295071626 + index));
    card.setAttribute('data-peer-id', '-45');
    const row = card.appendChild(new MockElement('div', 'document-wrapper'));
    const file = row.appendChild(new MockElement('div', 'document'));
    if (thumbnails) {
      const image = file.appendChild(new MockElement('img', 'media-photo document-thumb'));
      image.src = 'blob:https://web.telegram.org/preview-' + index;
    }
    return card;
  });
  const calls = [];
  const app = context.TelegramLocalDownloader;
  context.navigator = {language: 'en'};
  context.chrome = {runtime: {getURL: value => 'chrome-extension://mock/' + value}};
  context.document.querySelectorAll = selector => selector === '.bubble-content-wrapper' ? [wrapper] : [];
  app.albums = {};
  app.downloads = {triggerEvent: async (...args) => {
    calls.push(args);
    return respond(args[2]);
  }};
  for (const file of ['locales.js', 'utils.js', 'chat.js']) {
    vm.runInContext(fs.readFileSync(path.join(base, 'js/content', file), 'utf8'), context);
  }
  const action = name => wrapper.querySelectorAll('.album-selection-action')
    .find(node => node.getAttribute('data-album-selection-action') === name);
  return {bubble, cards, wrapper, calls, action, scan: app.chat.initialButtonsDownload};
}

test('eight BMP documents share one toolbar and submit original per-card IDs in order', async () => {
  const {wrapper, calls, scan, action} = documentGroupFixture();
  scan();
  scan();
  assert.equal(wrapper.querySelector('.down_btn_img'), null);
  assert.equal(wrapper.querySelectorAll('.download-checkbox-all').length, 1);
  const button = wrapper.querySelector('.download-checkbox-all');
  const boxes = wrapper.querySelectorAll('.download-check-item');
  assert.equal(boxes.length, 8);
  assert.equal(button.textContent, 'Download (8/8)');
  await button.click();
  assert.deepEqual(calls.map(args => args[5].mid), Array.from({length: 8}, (_, i) => String(4295071626 + i)));
  for (const [event, url, , type, host, options] of calls) {
    assert.deepEqual([event, url, type, options.pid, options.waitForComplete], ['single', '', 'document', '-45', true]);
    assert.equal(host, wrapper);
    assert.equal(options.fallback_selector, undefined);
  }
  calls.length = 0;
  await action('none').click();
  assert.equal(button.disabled, true);
  await button.click();
  await action('all').click();
  await boxes[1].click();
  await boxes[7].click();
  await action('invert').click();
  scan();
  assert.equal(button.textContent, 'Download (2/8)');
  await button.click();
  assert.deepEqual(calls.map(args => args[5].mid), ['4295071627', '4295071633']);
});

test('a recycled wrapper replaces the standalone photo control when documents appear', () => {
  const {bubble, wrapper, cards, scan} = documentGroupFixture({count: 2});
  bubble.className = 'bubble';
  for (const card of cards) card.className = 'document-container';
  const message = cards[1].parentElement;
  cards[1].remove();
  scan();
  assert.ok(wrapper.querySelector('.down_btn_img'));
  message.appendChild(cards[1]);
  scan();
  assert.equal(wrapper.querySelector('.download-checkbox-all').textContent, 'Download (2/2)');
  bubble.className = 'bubble is-multiple-documents is-sending';
  scan();
  assert.equal(wrapper.querySelectorAll('.down_btn_img').length, 0);
  assert.equal(wrapper.querySelector('.download-checkbox-all').disabled, true);
  bubble.className = 'bubble is-multiple-documents';
  scan();
  assert.equal(wrapper.querySelector('.download-checkbox-all').textContent, 'Download (2/2)');
  bubble.className = 'bubble';
  cards[1].remove();
  scan();
  assert.equal(wrapper.querySelectorAll('.download-check-item').length, 0);
  assert.equal(wrapper.querySelectorAll('.download-checkbox-all').length, 0);
  assert.equal(wrapper.querySelectorAll('.down_btn_img').length, 1);
});

test('files without previews skip missing IDs and recover when the IDs appear', async () => {
  const {bubble, wrapper, cards, calls, action, scan} = documentGroupFixture({count: 3, thumbnails: false});
  bubble.className = 'bubble'; // Some renders expose only the per-card group markers.
  cards[0].setAttribute('data-mid', '');
  cards[0].setAttribute('data-peer-id', '');
  cards[1].setAttribute('data-mid', '8589934592');
  cards[2].setAttribute('data-peer-id', '-77');
  scan();
  await action('all').click();
  const button = wrapper.querySelector('.download-checkbox-all');
  assert.equal(button.textContent, 'Download (1/3)');
  await button.click();
  assert.deepEqual(calls.map(args => [args[5].pid, args[5].mid]), [['-77', '4295071628']]);
  cards[0].setAttribute('data-mid', '4295071626');
  scan();
  assert.equal(button.textContent, 'Download (2/3)');
  await button.click();
  assert.equal(calls[1][5].pid, '-45');
});

test('group queue survives DOM reuse, prevents repeat clicks and continues after a failed file', async () => {
  const {cards, wrapper, calls, scan} = documentGroupFixture({count: 3, respond: async n => n !== 2});
  scan();
  const button = wrapper.querySelector('.download-checkbox-all');
  const pending = button.click();
  assert.equal(calls.length, 1);
  cards[2].setAttribute('data-mid', '999');
  scan();
  assert.equal(button.disabled, true);
  await button.click();
  await pending;
  assert.deepEqual(calls.map(args => args[5].mid), ['4295071626', '4295071627', '4295071628']);
  assert.equal(button.disabled, false);
  assert.equal(wrapper.querySelector('.tvd-document-errors').textContent, 'Failed file numbers: 2');
});

test('album counters follow selection independently and downloads preserve item order', async () => {
  const MockElement = makeChatDom();
  const albums = [0, 1].map(albumNumber => {
    const container = new MockElement('div', 'bubble-content-wrapper');
    for (let i = 0; i < 3; i++) {
      const item = container.appendChild(new MockElement('div', 'album-item'));
      const image = item.appendChild(new MockElement('img', 'media-photo'));
      image.src = `blob:album-${albumNumber}-image-${i}`;
    }
    return container;
  });
  const downloads = [];
  const features = {
    utils: {
      getChatMediaIdentity: () => ({mid: '100', pid: '200'}),
      sleep: async () => {},
      getMediaNodeSrc: element => element?.src || '',
      findKAudioSource: () => '',
      waitForContainerAudioSrc: async () => '',
      waitForAudioPreload: async () => {},
      markFallbackTarget: () => '.mock',
    },
    downloads: {triggerEvent: async (...args) => { downloads.push(args); }},
    albums: {handleAlbumItem: async () => {}, mediaDownload: async () => {}},
  };
  const context = vm.createContext({
    navigator: {language: 'en'},
    document: {
      createElement: tag => new MockElement(tag),
      querySelectorAll: selector => selector === '.bubble-content-wrapper' ? albums : [],
    },
    chrome: {runtime: {getURL: value => `chrome-extension://mock/${value}`}},
  });
  for (const file of ['core.js', 'locales.js', 'ui.js']) {
    vm.runInContext(fs.readFileSync(path.join(base, 'js/content', file), 'utf8'), context);
  }
  const ns = Object.assign(context.TelegramLocalDownloader, features);
  for (const [language, photo, video, audio, albumLabel] of [
    ['he-IL', 'הורדת תמונה', 'הורדת סרטון', 'הורדת שמע', 'הורדה'],
    ['zh-CN', '下载照片', '下载视频', '下载音频', '下载'],
    ['en', 'Download photo', 'Download video', 'Download audio', 'Download'],
  ]) {
    context.navigator.language = language;
    const labels = ['image', 'video', 'music'].map(type =>
      ns.ui.createDownloadBtn(type, false).querySelector('button').textContent);
    assert.deepEqual(labels, [photo, video, audio]);
    assert.equal(ns.i18.t('dialog.butAllFile'), albumLabel);
  }
  context.navigator.language = 'en';
  vm.runInContext(fs.readFileSync(path.join(base, 'js/content/chat.js'), 'utf8'), context);
  ns.chat.initialButtonsDownload();
  ns.chat.initialButtonsDownload();

  const checkboxes = album => album.querySelectorAll('input.download-check-item');
  const actions = album => album.querySelectorAll('button.album-selection-action');
  const download = album => album.querySelector('.download-checkbox-all');
  const checkButton = (album, selected, total = 3) => {
    assert.equal(download(album).textContent, `Download (${selected}/${total})`);
    assert.equal(download(album).disabled, selected === 0);
  };
  checkButton(albums[0], 3);
  checkButton(albums[1], 3);
  assert.equal(actions(albums[0]).length, 3);
  assert.equal(actions(albums[1]).length, 3);
  assert.equal(checkboxes(albums[0]).length, 3);
  assert.deepEqual(checkboxes(albums[0]).map(box => box.checked), [true, true, true]);
  assert.deepEqual(actions(albums[0]).map(button => button.textContent), [
    'Select all', 'Deselect all', 'Invert selection',
  ]);

  const button = (album, action) => actions(album).find(node =>
    node.getAttribute('data-album-selection-action') === action);
  await button(albums[0], 'none').click();
  await button(albums[0], 'none').click(); // Already deselected: no-op.
  assert.deepEqual(checkboxes(albums[0]).map(box => box.checked), [false, false, false]);
  assert.deepEqual(checkboxes(albums[1]).map(box => box.checked), [true, true, true]);
  checkButton(albums[0], 0);
  checkButton(albums[1], 3);
  await download(albums[0]).click();
  assert.equal(downloads.length, 0);
  await checkboxes(albums[0])[1].click();
  checkButton(albums[0], 1);

  await button(albums[0], 'all').click();
  await button(albums[0], 'all').click(); // Already selected: no-op.
  checkButton(albums[0], 3);
  await button(albums[0], 'invert').click();
  assert.deepEqual(checkboxes(albums[0]).map(box => box.checked), [false, false, false]);
  await button(albums[0], 'invert').click();
  await checkboxes(albums[0])[1].click();
  checkButton(albums[0], 2);
  await button(albums[0], 'invert').click();
  checkButton(albums[0], 1);
  await button(albums[0], 'invert').click();
  checkButton(albums[0], 2);
  checkButton(albums[1], 3);
  assert.equal(downloads.length, 0);
  await download(albums[0]).click();
  assert.deepEqual(downloads.map(call => call[1]), [
    'blob:album-0-image-0', 'blob:album-0-image-2',
  ]);
  assert.equal(downloads.every(call => call[3] === 'image'), true);

  // A later scan can discover new items without resetting existing selections.
  albums[0].appendChild(new MockElement('div', 'album-item'));
  ns.chat.initialButtonsDownload();
  checkButton(albums[0], 3, 4);
  await checkboxes(albums[0])[3].click();
  checkButton(albums[0], 2, 4);
  checkButton(albums[1], 3);
  assert.deepEqual(checkboxes(albums[1]).map(box => box.checked), [true, true, true]);
});
