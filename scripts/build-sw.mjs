import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

async function collect(directory, prefix = '') {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await collect(join(directory, entry.name), relative + '/'));
    else if (entry.name !== 'sw.js' && !entry.name.startsWith('_')) files.push(relative);
  }
  return files.sort();
}
const assets = await collect('dist');
const template = await readFile('src/sw.template.js', 'utf8');
const hash = createHash('sha256').update(template);
for (const path of assets) hash.update(path).update(await readFile(join('dist', path)));
const version = hash.digest('hex').slice(0, 16);
await writeFile('dist/sw.js', template.replace('__VERSION__', version).replace('__ASSETS__', JSON.stringify(assets)));
console.log(`Offline cache ${version}: ${assets.length} assets.`);
