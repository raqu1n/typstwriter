import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function projects() {
    const bundle = await build({
        entryPoints: ['src/projects/index.ts', 'src/projects/graph.ts'],
        bundle: true, write: false, platform: 'node', format: 'esm', outdir: 'out',
        plugins: [{
            name: 'editor',
            setup(context) {
                context.onResolve({ filter: /^vscode$/ }, () => ({ path: 'vscode', namespace: 'stub' }));
                context.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
                    contents: 'module.exports = globalThis.editorStub;'
                }));
            }
        }]
    });
    return Promise.all(bundle.outputFiles.map(file => import('data:text/javascript;base64,' +
        Buffer.from(file.contents).toString('base64'))));
}

test('retry a dismissed picker, reuse a valid choice and forget renamed roots', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'typst-roots-'));
    t.after(() => { delete globalThis.editorStub; return rm(dir, { recursive: true, force: true }); });
    const file = fsPath => ({ fsPath, scheme: 'file', toString: () => fsPath });
    const source = file(join(dir, 'chapter.typ'));
    const files = ['a.typ', 'b.typ', 'c.typ'].map(name => file(join(dir, name)));
    for (const root of files) await writeFile(root.fsPath, '#include "chapter.typ"');
    const choices = [undefined, 'a.typ', 'b.typ'];
    globalThis.editorStub = {
        Uri: { file }, RelativePattern: class {},
        workspace: {
            getWorkspaceFolder: () => ({ uri: file(dir) }),
            getConfiguration: () => ({ get: () => undefined }),
            findFiles: async () => files
        },
        window: { showQuickPick: async () => choices.shift() }
    };
    const [{ resolveRoot, invalidateProjects }, { dependencies }] = await projects();
    assert.equal(await resolveRoot(source), undefined);
    assert.equal((await resolveRoot(source)).fsPath, files[0].fsPath);
    invalidateProjects();
    assert.equal((await resolveRoot(source)).fsPath, files[0].fsPath);
    files.shift();
    invalidateProjects();
    assert.equal((await resolveRoot(source)).fsPath, files[0].fsPath);

    const markup = [
        '// #bibliography(("old.bib", "other.bib"))',
        '/* #bibliography(("excluded.bib",)) */',
        '`#bibliography(("example.bib",))`',
        '#bibliography(("active.bib", /* "unused.bib" */ "/second.bib"))'
    ].join('\n');
    assert.deepEqual(dependencies(markup, source.fsPath, dir).bibliographies,
        [join(dir, 'active.bib'), join(dir, 'second.bib')]);
});
