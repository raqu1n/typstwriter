import * as vscode from 'vscode';
import * as path from 'node:path';
import { resolveRoot, sandboxFor } from '../projects';

const types: Record<string, string> = {
    'image/png': '.png', 'image/jpeg': '.jpg',
    'image/svg+xml': '.svg', 'image/webp': '.webp',
};
const supported = new Set(Object.values(types).concat('.jpeg'));

function inside(root: string, file: string): boolean {
    const relative = path.relative(root, file);
    return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function makeEdit(document: vscode.TextDocument, transfer: vscode.DataTransfer, token: vscode.CancellationToken) {
    if (!vscode.workspace.isTrusted || document.uri.scheme !== 'file') return;
    const files: { file: vscode.DataTransferFile; extension: string }[] = [];
    const seen = new Set<string>();
    for (const [mime, item] of transfer) {
        const file = item.asFile();
        if (!file) continue;
        const key = file.uri?.toString() ?? mime + ':' + file.name;
        if (seen.has(key)) continue;
        const extension = path.extname(file.name).toLowerCase() || types[mime.toLowerCase()];
        if (!extension || !supported.has(extension)) continue;
        seen.add(key);
        files.push({ file, extension });
    }
    const uriList = transfer.get('text/uri-list');
    if (uriList) {
        for (const line of (await uriList.asString()).split(/\r?\n/)) {
            if (!line || line.startsWith('#')) continue;
            let uri: vscode.Uri;
            try {
                uri = vscode.Uri.parse(line, true);
            } catch {
                continue;
            }
            if (uri.scheme !== 'file' || seen.has(uri.toString())) continue;
            const name = path.basename(uri.fsPath);
            const extension = path.extname(name).toLowerCase();
            if (!supported.has(extension)) continue;
            seen.add(uri.toString());
            files.push({ file: { name, uri, data: () => vscode.workspace.fs.readFile(uri) }, extension });
        }
    }
    if (!files.length || token.isCancellationRequested) return;
    const root = await resolveRoot(document.uri);
    if (!root || token.isCancellationRequested) return;
    const sandbox = sandboxFor(root);
    const setting = vscode.workspace.getConfiguration('typstWorkshop', root).get<string>('imageDirectory', 'images');
    const directory = path.resolve(path.dirname(root.fsPath), setting);
    if (!inside(sandbox, directory)) {
        void vscode.window.showErrorMessage('Typst Workshop: Image directory must be inside the Typst project root.');
        return;
    }
    const edit = new vscode.WorkspaceEdit();
    const snippet = new vscode.SnippetString();
    const reserved = new Set<string>();
    for (const { file, extension } of files) {
        if (token.isCancellationRequested) return;
        let destination = file.uri?.scheme === 'file' && inside(sandbox, file.uri.fsPath)
            ? file.uri.fsPath : '';
        if (!destination) {
            const base = path.basename(file.name, path.extname(file.name)).replace(/[\\/\x00-\x1f]/g, '_') || 'screenshot';
            const generated = !file.name || !path.extname(file.name);
            let number = generated ? 1 : 0;
            while (true) {
                const suffix = number ? '-' + String(number).padStart(3, '0') : '';
                const candidate = path.join(directory, base + suffix + extension);
                try {
                    await vscode.workspace.fs.stat(vscode.Uri.file(candidate));
                } catch {
                    if (!reserved.has(candidate)) { destination = candidate; break; }
                }
                number++;
            }
            reserved.add(destination);
            const bytes = await file.data();
            if (token.isCancellationRequested) return;
            edit.createFile(vscode.Uri.file(destination), { contents: bytes, overwrite: false, ignoreIfExists: false });
        }
        const relative = path.relative(path.dirname(document.uri.fsPath), destination).split(path.sep).join('/');
        const literal = JSON.stringify(relative);
        if (snippet.value) snippet.appendText('\n\n');
        snippet.appendText('#figure(\n  image(' + literal + ', width: 100%),\n  caption: [');
        snippet.appendPlaceholder('Your caption');
        snippet.appendText('],\n)');
    }
    return { snippet, edit };
}

export function registerImageInsertion(context: vscode.ExtensionContext) {
    const selector = { language: 'typst', scheme: 'file' };
    const kinds = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp', 'text/uri-list', 'files'];
    context.subscriptions.push(
        vscode.languages.registerDocumentPasteEditProvider(selector, {
            async provideDocumentPasteEdits(document, ranges, transfer, _context, token) {
                if (ranges.length !== 1) return;
                const result = await makeEdit(document, transfer, token);
                if (!result) return;
                const edit = new vscode.DocumentPasteEdit(result.snippet, 'Insert Typst figure', vscode.DocumentDropOrPasteEditKind.Empty);
                edit.additionalEdit = result.edit;
                return [edit];
            }
        }, { pasteMimeTypes: kinds, providedPasteEditKinds: [vscode.DocumentDropOrPasteEditKind.Empty] })
    );
}
