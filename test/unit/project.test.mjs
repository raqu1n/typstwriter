import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { build } from 'esbuild';

async function load(entry) {
    const result = await build({
        entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm',
    });
    return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
}

const root = resolve('test/fixtures/thesis/main.typ');
const chapter = resolve(dirname(root), 'chapters/results.typ');
const read = file => readFile(file, 'utf8');

test('resolve a chapter and its bibliography through the root', async () => {
    const { dependencies, entries, filesForRoot } = await load('src/projects/graph.ts');
    const graph = new Map([[root, dependencies(await read(root), root, dirname(root))]]);
    assert.deepEqual(entries(graph, chapter), [root]);
    assert.ok(filesForRoot(graph, root).has(resolve(dirname(root), 'sources.bib')));
    graph.set(chapter, dependencies('#include "results.typ"', chapter, dirname(root)));
    assert.equal(filesForRoot(graph, root).size, 3);
});

test('index heading labels and bibliography keys without counting comments', async () => {
    const { labels, citations, referenceContext } = await load('src/language/references.ts');
    assert.deepEqual(labels(await read(chapter) + '\n// <ignored>').map(item => item.key), ['results']);
    assert.equal(citations(await read(resolve(dirname(root), 'sources.bib')))[0].key, 'lovelace');
    assert.equal(referenceContext('See @res').fragment, 'res');
    assert.equal(referenceContext('user@example'), undefined);
});

test('follow section boundaries across includes', async () => {
    const { outline } = await load('src/navigation/outline.ts');
    const result = await outline(root, read, (file, path) => resolve(dirname(file), path));
    assert.deepEqual(result.ordered.map(item => item.title), ['Introduction', 'Results', 'Measurements']);
    assert.equal(result.current(chapter, 2).title, 'Results');
    assert.equal(result.current(chapter, 6).title, 'Measurements');
    assert.equal(result.tree[1].children[0], result.current(chapter, 4));
});

test('collect every BibTeX file in a bibliography tuple', async () => {
    const { dependencies } = await load('src/projects/graph.ts');
    const edges = dependencies('#bibliography(("a.bib", "b.bib"))', root, dirname(root));
    assert.deepEqual(edges.bibliographies, ['a.bib', 'b.bib'].map(name => resolve(dirname(root), name)));
});

test('ignore prose paths while preserving markup and code includes', async () => {
    const { dependencies } = await load('src/projects/graph.ts');
    const source = 'Please include "old.typ" here.\n#include "a.typ"\n#{ include "b.typ" }';
    assert.deepEqual(dependencies(source, root, dirname(root)).includes,
        ['a.typ', 'b.typ'].map(file => resolve(dirname(root), file)));
});

test('mask nested comments through the outer closing delimiter', async () => {
    const { labels } = await load('src/language/references.ts');
    assert.deepEqual(labels('/* outer /* inner */ <hidden> */ <shown>').map(entry => entry.key), ['shown']);
});
