/**
 * @fileoverview Keep Chrome, npm and the project documentation on one version.
 * The changelog may contain pending changes above its newest numbered heading.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/** @param {string} file Repository-relative filename. */
function read(file) {
  return fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
}

test('the manifest, package, lockfile, README and latest changelog version agree', () => {
  const {version} = JSON.parse(read('manifest.json'));
  assert.match(version, /^\d+\.\d+\.\d+$/, 'Use a three-part project version');
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.version, version, 'package.json version');
  assert.equal(lock.version, version, 'package-lock.json version');
  assert.equal(lock.packages[''].version, version, 'package-lock.json root package version');

  const readme = read('README.md');
  const labels = [...readme.matchAll(/^\*\*Version (\d+\.\d+\.\d+)\*\*/gm)];
  assert.equal(labels.length, 1, 'README.md needs one current version label');
  assert.equal(labels[0][1], version, 'README.md version');

  const headings = read('CHANGELOG.md').split(/\r?\n/).filter(line => line.startsWith('## '));
  assert.equal(headings[0], '## Unreleased', 'Keep pending changes above numbered entries');
  const latest = /^## (\d+\.\d+\.\d+) — \d{4}-\d{2}-\d{2}$/.exec(headings[1]);
  assert.ok(latest, 'Expected a dated version heading directly below Unreleased');
  assert.equal(latest[1], version, 'Newest numbered CHANGELOG.md entry');
});
