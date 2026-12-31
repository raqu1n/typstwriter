import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
    entryPoints: ['src/navigation/outline.ts'], bundle: true, write: false, format: 'esm',
});
const { outline } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('nest formatted headings and explicit levels across chapter files', async () => {
    const files = {
        root: '= *Results* <results>\n#include("chapter.typ")\n= Discussion',
        'chapter.typ': '#heading(\n  level: 2,\n)[#emph[Findings]]\n=== Detail\n#heading(level: 2, "Summary")',
    };
    const model = await outline('root', async file => files[file], (_, file) => file);
    assert.deepEqual(model.ordered.map(item => item.title), ['Results', 'Findings', 'Detail', 'Summary', 'Discussion']);
    assert.deepEqual(model.tree[0].children.map(item => item.title), ['Findings', 'Summary']);
    assert.equal(model.current('chapter.typ', 3), model.tree[0].children[0].children[0]);
    assert.equal(model.current('root', 2), model.tree[1]);
});
