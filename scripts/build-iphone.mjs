// Public test release. Copy only explicitly named static resources, never a
// checkout, a storage snapshot, or the connected account / sharing UI.
import { readFile, writeFile, mkdir, readdir, copyFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const dest = resolve(process.argv[2] || 'dist');
const read = path => readFile(join(root, path),'utf8');
const texts = ['index.html','coach.js','daily.js','journey.js','journey.css','level-advanced.js',
  'level-autopilot.js','level-mobile.css','sw.js','manifest.webmanifest','icon.svg'];
const assets = ['apple-touch-icon.png','icon-192.png','icon-512.png','items.webp','valley.webp',
  ...['manrope','unbounded'].flatMap(font=>['LICENSE.txt','cyrillic.woff2','latin.woff2'].map(file=>font+'-'+file))];
await mkdir(dest,{recursive:true});
const allowed = new Set([...texts, ...assets.map(file=>'assets/'+file), 'assets']);
for(const item of await readdir(dest,{recursive:true})) {
  assert(allowed.has(item), 'Unexpected item in public directory: '+item);
}

const build = new Map();
for(const name of texts) {
  let source = await read(name);
  if(name === 'index.html') {
    source = source.replace(/<!-- connected:start -->[\s\S]*?<!-- connected:end -->/g,'')
      .replace(/^\/\/ connected:start\n[\s\S]*?^\/\/ connected:end\n/gm,'')
      .replace('Синхронизация и резервные копии','Звук и резервные копии')
      .replace('<h3>Хранение прогресса</h3>', '<h3>LEVEL 4.2 · Тестовая версия</h3><p class="sub">Данные хранятся только на этом устройстве. Синхронизация отключена.</p>')
      .replace('<meta charset="utf-8">',`<meta charset="utf-8">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; worker-src 'self'">`);
    for(const script of source.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(script[1]);
  }
  assert(!/connected:(start|end)|supabase|sb_publishable_|service_role|chatgpt|syncUser|connectIfNeeded|loadSyncLibrary|navigator\.share|clipboard\.writeText|auth\.portals|Недельный бюджет|@[^\s]+\.(?:com|ru)\b/i.test(source), 'Unexpected connected or private content in '+name);
  if(name.endsWith('.js'))new vm.Script(source);
  build.set(name,source);
}
for(const [name,source] of build)await writeFile(join(dest,name),source);
for(const file of assets) {
  const name = join('assets',file);
  await mkdir(dirname(join(dest,name)),{recursive:true});
  await copyFile(join(root,name),join(dest,name));
}
console.log('Public offline build ready:',texts.length+assets.length,'files');
