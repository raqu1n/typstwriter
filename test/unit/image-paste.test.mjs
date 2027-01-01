import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const bundle = await build({ entryPoints: ['src/images/index.ts'], bundle: true, platform: 'node', format: 'cjs',
    external: ['vscode', '../projects'], write: false });
const registrations = {};
class Uri {
    constructor(file) { this.fsPath = file; this.scheme = 'file'; }
    toString() { return 'file://' + this.fsPath; }
    static file(file) { return new Uri(file); }
    static parse(value) { return new Uri(new URL(value).pathname); }
}
class Snippet {
    value = '';
    appendText(text) { this.value += text; }
    appendPlaceholder(text) { this.value += text; }
}
class WorkspaceEdit { createFile() { throw new Error('Existing image must not be copied'); } }
class PasteEdit { constructor(text) { this.insertText = text; } }
const vscode = {
    Uri, SnippetString: Snippet, WorkspaceEdit, DocumentPasteEdit: PasteEdit, DocumentDropOrPasteEditKind: { Empty: {} },
    workspace: { isTrusted: true, getConfiguration: () => ({ get: () => 'images' }) },
    languages: {
        registerDocumentPasteEditProvider: (_selector, provider) => { registrations.paste = provider; return {}; },
    },
};
const module = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, name => {
    if (name === 'vscode') return vscode;
    if (name === '../projects') return { resolveRoot: async () => Uri.file('/project/main.typ'), sandboxFor: () => '/project' };
    return require(name);
});

test('paste an image URI into a chapter', async () => {
    module.exports.registerImageInsertion({ subscriptions: [] });
    const data = new Map([['text/uri-list', { asFile: () => undefined, asString: async () => 'file:///project/images/chart.png\r\n' }]]);
    const result = await registrations.paste.provideDocumentPasteEdits(
        { uri: Uri.file('/project/chapters/results.typ') }, [{}], data, {}, { isCancellationRequested: false });
    assert.match(result[0].insertText.value, /image\("\.\.\/images\/chart\.png"/);
});
