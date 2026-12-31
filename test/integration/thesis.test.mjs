import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

const folder = mkdtempSync(join(tmpdir(), 'typst-workshop-'));
test.after(() => rmSync(folder, { recursive: true, force: true }));

test('compile the multi-file thesis and preserve PDF bookmarks', () => {
    const pdf = join(folder, 'thesis.pdf');
    execFileSync('typst', ['compile', 'test/fixtures/thesis/main.typ', pdf]);
    const bytes = readFileSync(pdf);
    assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    assert.match(bytes.toString('latin1'), /\/Outlines/);
});

test('bundle both extension entry points', async () => {
    for (const [platform, entry] of [['node', 'src/extension.ts'], ['browser', 'src/viewer/index.ts']]) {
        const result = await build({
            platform, entryPoints: [entry], bundle: true, write: false,
            external: ['vscode', './pdfjs/build/pdf.mjs'],
            format: platform === 'node' ? 'cjs' : 'esm',
        });
        assert.ok(result.outputFiles[0].contents.length);
    }
});
