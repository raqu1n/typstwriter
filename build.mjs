import { build } from 'esbuild';
import { cp, mkdir } from 'node:fs/promises';

await mkdir('dist/pdfjs', { recursive: true });
await Promise.all([
  build({
    entryPoints: ['src/extension.ts'],
    bundle: true,
    platform: 'node',
    target: 'node20',
    external: ['vscode'],
    outfile: 'dist/extension.js',
    legalComments: 'eof',
  }),
  build({
    entryPoints: ['src/viewer/index.ts'],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    external: ['./pdfjs/build/pdf.mjs'],
    outfile: 'dist/viewer.js',
  }),
  ...['build/pdf.mjs', 'build/pdf.worker.mjs', 'LICENSE', 'cmaps', 'standard_fonts'].map(
    path => cp('node_modules/pdfjs-dist/' + path, 'dist/pdfjs/' + path, { recursive: true })
  ),
]);
