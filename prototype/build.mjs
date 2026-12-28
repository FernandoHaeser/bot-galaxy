import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

for (const name of ['brain', 'cosmic']) {
  await build({
    entryPoints: [join(here, `${name}.js`)],
    outfile: join(here, `${name}.bundle.js`),
    bundle: true,
    format: 'iife',
    target: 'es2020',
    minify: true,
    legalComments: 'none',
    loader: { '.glb': 'binary' }
  });
}
