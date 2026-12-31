import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));

// App² installs only the listed files, and one missing module keeps the whole app from starting.
test('every file the app loads is listed in manifest.json, for installs and for updates', () => {
  const list = (dir, ext) => readdirSync(new URL(`${dir}/`, root)).filter((f) => f.endsWith(ext)).map((f) => `${dir}/${f}`);
  const needed = ['index.html', 'manifest.json', 'icon.png', ...list('css', '.css'), ...list('js', '.js')];
  for (const [name, files] of [['files', manifest.files], ['managedFiles', manifest.app2Update.managedFiles]]) {
    assert.deepEqual(needed.filter((f) => !files.includes(f)), [], `missing from ${name}`);
    for (const f of files) assert.ok(readFileSync(new URL(f, root)), f);
  }
});
