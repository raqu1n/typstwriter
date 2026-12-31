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
    legalComments: 'eof',
    outfile: 'dist/viewer.js',
  }),
  cp('node_modules/pdfjs-dist/build/pdf.worker.mjs', 'dist/pdfjs/pdf.worker.js'),
  ...[ 'LICENSE', 'cmaps', 'standard_fonts'].map(
    path => cp('node_modules/pdfjs-dist/' + path, 'dist/pdfjs/' + path, { recursive: true })
  ),
]);
