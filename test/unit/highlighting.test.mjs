import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import onig from 'vscode-oniguruma';
import tm from 'vscode-textmate';

const require = createRequire(import.meta.url);
await onig.loadWASM(await readFile(require.resolve('vscode-oniguruma/release/onig.wasm')));
const registry = new tm.Registry({
    onigLib: Promise.resolve(onig),
    loadGrammar: async () => JSON.parse(await readFile('syntaxes/typst.tmLanguage.json', 'utf8')),
});
const grammar = await registry.loadGrammar('text.typst');

function scopes(source, target) {
    const offset = source.indexOf(target);
    const { tokens } = grammar.tokenizeLine(source);
    return tokens.find(t => t.startIndex <= offset && offset < t.endIndex).scopes;
}

test('highlight references inside prose, quotes, emphasis and citation calls', () => {
    for (const line of ['See @src:smith2020.', '"@src:smith2020"', '*See @src:smith2020*', '= See @src:smith2020']) {
        assert.ok(scopes(line, '@').includes('constant.other.reference.typst'));
    }
    assert.ok(scopes('#cite(<src:smith>)', '<').includes('entity.name.tag.typst'));
    for (const line of ['// @key', '`@key`', '\\@key', 'a@example.org', '#text("@key")']) {
        assert.ok(!scopes(line, '@').includes('constant.other.reference.typst'));
    }
});

test('distinguish markup, math and code', () => {
    for (const [line, token, scope] of [
        ['#let width = 2fr', '2fr', 'constant.numeric'],
        ['#set text(size: 12pt)', 'size', 'variable.parameter'],
        ['$sqrt(x) &= 1$', 'sqrt', 'support.function.math'],
        ['#if true [See @chapter]', '@', 'constant.other.reference'],
        ['See (also @chapter)', '@', 'constant.other.reference'],
        ['#show heading: it => it', '=>', 'keyword.operator'],
    ]) assert.ok(scopes(line, token).includes(scope + '.typst'), line);
});
