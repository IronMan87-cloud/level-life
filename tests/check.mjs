import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = name => fs.readFileSync(new URL(name, root), 'utf8');
const html = read('index.html');
for (const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
  new vm.Script(script[1], { filename: 'index.html' });
}
const ids = [...html.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
assert.equal(new Set(ids).size, ids.length, 'Duplicate HTML IDs');

const manifest = JSON.parse(read('manifest.webmanifest'));
assert.equal(manifest.scope, './');
assert.equal(manifest.start_url, './');
assert.ok(manifest.icons?.length, 'Manifest has no icons');

// Evaluate only the worker's top-level setup, without installing it or using the network.
const scope = 'https://example.test/level-life/';
const worker = new vm.Script(read('sw.js') + '\nSHELL', { filename: 'sw.js' });
const shell = worker.runInNewContext({ URL, self: { registration: { scope }, addEventListener() {} } });
const cachePaths = new Set(shell);
assert.equal(cachePaths.size, shell.length, 'Duplicate shell entries');
for (const path of shell) {
  assert.ok(path.startsWith('./') && new URL(path, scope).href.startsWith(scope), 'Invalid shell path ' + path);
  if (path === './') continue;
  const file = fs.statSync(new URL(path, root));
  assert.ok(file.isFile() && file.size, 'Invalid or empty shell file ' + path);
  if (path.endsWith('.js')) new vm.Script(read(path), { filename: path });
}

const required = new Set([
  './', './index.html', './manifest.webmanifest', './level-mobile.css', './level-advanced.js',
  './level-autopilot.js', './daily.js', './journey.js', './journey.css',
  ...manifest.icons.map(icon => icon.src),
]);
for (const [, path] of html.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)=["'](\.\/[^"']+)["']/gi)) {
  required.add(path);
}
for (const path of shell.filter(name => name.endsWith('.css'))) {
  for (const [, src] of read(path).matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/gi)) {
    const url = new URL(src, new URL(path, scope));
    if (url.href.startsWith(scope)) required.add('./' + decodeURI(url.href.slice(scope.length)));
  }
}
const assets = new URL('assets/', root);
if (fs.existsSync(assets)) {
  for (const name of fs.readdirSync(assets, { recursive: true })) {
    if (fs.statSync(new URL(name, assets)).isFile()) required.add('./assets/' + name);
  }
}
for (const path of required) {
  assert.ok(cachePaths.has(path), 'Missing shell entry for ' + path);
}
console.log('Static checks passed (' + shell.length + ' cached resources)');
