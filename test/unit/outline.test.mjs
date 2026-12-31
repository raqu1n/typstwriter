import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
    entryPoints: ['src/navigation/outline.ts'], bundle: true, write: false, format: 'esm',
});
const { outline } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('show manual root and chapter headings, preserving nested includes and PDF order', async () => {
    const files = {
        root: '= Front matter\n#include("chapter.typ")\n= Appendix',
        'chapter.typ': '= *Results* <results>\n#heading[Generated]\n== Findings\n#include "detail.typ"\n== Summary',
        'detail.typ': '=== Detail',
    };
    const model = await outline('root', async file => files[file], (_, file) => file);
    assert.deepEqual(model.tree.map(item => item.title), ['Front matter', 'Results', 'Appendix']);
    assert.deepEqual(model.tree[1].children.map(item => item.title), ['Findings', 'Summary']);
    assert.equal(model.current('detail.typ', 0), model.tree[1].children[0].children[0]);
    assert.deepEqual(model.ordered.map(item => item.title),
        ['Front matter', 'Results', 'Findings', 'Detail', 'Summary', 'Appendix']);
});
