// Re-vendor the Klomn engine from a sibling Klomn checkout.
// Usage: node scripts/sync-engine.mjs [path-to-Klomn]   (default: ../Klomn)
// Copies index.js + lib/*.js into vendor/klomn/, preserving relative imports.
import { cp, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = process.argv[2]
  ?? fileURLToPath(new URL('../../Klomn/', import.meta.url));
const dest = fileURLToPath(new URL('../vendor/klomn/', import.meta.url));

await mkdir(join(dest, 'lib'), { recursive: true });
await cp(join(source, 'index.js'), join(dest, 'index.js'));
const libFiles = (await readdir(join(source, 'lib'))).filter((f) => f.endsWith('.js'));
for (const file of libFiles) {
  await cp(join(source, 'lib', file), join(dest, 'lib', file));
}
console.log(`Vendored Klomn engine from ${source}`);
console.log(`  index.js + lib/{${libFiles.join(', ')}} -> vendor/klomn/`);
console.log('Run `npm test` to verify the playground still works with it.');
