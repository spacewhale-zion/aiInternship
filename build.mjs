import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

await mkdir('dist/server', { recursive: true });
await cp('src/worker.mjs', 'dist/server/index.js');
const assets = {};
for (const name of ['index.html', 'style.css', 'app.js', 'sample.txt', 'favicon.svg']) {
  assets[name] = await readFile(new URL(`public/${name}`, import.meta.url), 'utf8');
}
await writeFile('dist/server/assets.js', `export default ${JSON.stringify(assets)};\n`);
