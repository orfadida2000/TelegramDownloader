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

test('album selection controls affect only their own album and preserve FORCE DOWNLOAD filtering', async () => {
  class MockElement {
    constructor(tag = 'div', className = '') {
      this.tag = tag;
      this.className = className;
      this.children = [];
      this.parentElement = null;
      this.listeners = new Map();
      this.attributes = new Map();
      this.checked = false;
      this.src = '';
    }
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    setAttribute(name, value) { this.attributes.set(name, value); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    matches(selector) {
      const match = /^(\w+)?(?:\.([\w-]+))?$/.exec(selector);
      return Boolean(match && (!match[1] || this.tag === match[1]) &&
        (!match[2] || this.className.split(/\s+/).includes(match[2])));
    }
    querySelectorAll(selector) {
      if (selector === '.album-item > input.download-check-item') {
        return this.querySelectorAll('.album-item').flatMap(item =>
          item.children.filter(child => child.matches('input.download-check-item')));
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
      for (const callback of this.listeners.get('click') || []) {
        await callback({preventDefault() {}, stopPropagation() {}});
      }
    }
  }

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
  const ns = {
    i18: {t: key => key},
    ui: {},
    state: {maxProgress: -Infinity},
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
    globalThis: {TelegramLocalDownloader: ns},
    document: {
      createElement: tag => new MockElement(tag),
      querySelectorAll: selector => selector === '.bubble-content-wrapper' ? albums : [],
    },
    chrome: {runtime: {getURL: value => `chrome-extension://mock/${value}`}},
  });
  for (const file of ['ui.js', 'chat.js']) {
    vm.runInContext(fs.readFileSync(path.join(base, 'js/content', file), 'utf8'), context);
  }
  ns.chat.initialButtonsDownload();
  ns.chat.initialButtonsDownload();

  const checkboxes = album => album.querySelectorAll('input.download-check-item');
  const actions = album => album.querySelectorAll('button.album-selection-action');
  const force = album => album.querySelector('.download-checkbox-all');
  assert.equal(actions(albums[0]).length, 3);
  assert.equal(actions(albums[1]).length, 3);
  assert.equal(checkboxes(albums[0]).length, 3);
  assert.deepEqual(checkboxes(albums[0]).map(box => box.checked), [true, true, true]);
  assert.deepEqual(actions(albums[0]).map(button => button.textContent), [
    'dialog.selectAll', 'dialog.deselectAll', 'dialog.invertSelection',
  ]);

  const button = (album, action) => actions(album).find(node =>
    node.getAttribute('data-album-selection-action') === action);
  await button(albums[0], 'none').click();
  await button(albums[0], 'none').click(); // Already deselected: no-op.
  assert.deepEqual(checkboxes(albums[0]).map(box => box.checked), [false, false, false]);
  assert.deepEqual(checkboxes(albums[1]).map(box => box.checked), [true, true, true]);
  await force(albums[0]).click();
  assert.equal(downloads.length, 0, 'Force download must skip unchecked items');

  await button(albums[0], 'all').click();
  await button(albums[0], 'all').click(); // Already selected: no-op.
  await button(albums[0], 'invert').click();
  assert.deepEqual(checkboxes(albums[0]).map(box => box.checked), [false, false, false]);
  await button(albums[0], 'invert').click();
  checkboxes(albums[0])[1].checked = false;
  await force(albums[0]).click();
  assert.deepEqual(downloads.map(call => call[1]), [
    'blob:album-0-image-0', 'blob:album-0-image-2',
  ]);
  assert.equal(downloads.every(call => call[3] === 'image'), true);
  assert.deepEqual(checkboxes(albums[1]).map(box => box.checked), [true, true, true]);
});
