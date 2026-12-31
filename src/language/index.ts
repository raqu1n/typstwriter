import * as vscode from 'vscode';
import { projectFiles } from '../projects';
import { citations, labels, referenceContext, visibleMarkup, type Reference } from './references';

const selector = { language: 'typst', scheme: 'file' };

class ReferenceIndex {
    private readonly files = new Map<string, Promise<Reference[]>>();

    invalidate(uri: vscode.Uri) {
        this.files.delete(uri.toString());
    }

    entries(uri: vscode.Uri): Promise<Reference[]> {
        const key = uri.toString();
        let pending = this.files.get(key);
        if (!pending) {
            pending = this.read(uri).catch(() => {
                if (this.files.get(key) === pending) {
                    this.files.delete(key);
                }
                return [];
            });
            this.files.set(key, pending);
        }
        return pending;
    }

    private async read(uri: vscode.Uri) {
        const open = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === uri.toString());
        const text = open?.getText() ?? new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
        return uri.path.toLowerCase().endsWith('.bib') ? citations(text) : labels(text);
    }
}

function referenceProvider(index: ReferenceIndex): vscode.CompletionItemProvider {
    return {
        async provideCompletionItems(document, position, token) {
            const prefix = document.lineAt(position).text.slice(0, position.character);
            const context = referenceContext(prefix);
            if (!context) {
                return;
            }
            const before = document.getText(new vscode.Range(0, 0, position.line, position.character));
            if (!referenceContext(visibleMarkup(before))) {
                return;
            }

            const version = document.version;
            const files = await projectFiles(document.uri);
            const groups = await Promise.all(files.map(async uri => {
                if (token.isCancellationRequested) {
                    return [];
                }
                const entries = await index.entries(uri);
                return entries.filter(entry => {
                    if (context.command === 'cite') {
                        return entry.kind === 'citation';
                    }
                    return context.command !== 'ref' || entry.kind !== 'citation';
                }).map(entry => ({ entry, uri }));
            }));
            if (token.isCancellationRequested || version !== document.version) {
                return;
            }

            const references = groups.flat();
            const counts = new Map<string, number>();
            for (const { entry } of references) {
                counts.set(entry.key, (counts.get(entry.key) ?? 0) + 1);
            }
            const start = position.translate(0, -context.fragment.length);
            const tail = document.lineAt(position).text.slice(position.character);
            const suffix = /^[\p{L}\p{M}\p{N}_.:-]*/u.exec(tail)?.[0] ?? '';
            const end = position.translate(0, suffix.length);
            return references.map(({ entry, uri }) => {
                const kind = entry.kind === 'citation' ? vscode.CompletionItemKind.Reference : vscode.CompletionItemKind.Field;
                const item = new vscode.CompletionItem(entry.key, kind);
                const duplicate = counts.get(entry.key)! > 1 ? 'Duplicate key · ' : '';
                item.detail = duplicate + entry.kind + ' · ' + vscode.workspace.asRelativePath(uri);
                item.documentation = entry.title;
                item.range = new vscode.Range(start, end);
                item.insertText = entry.key + (context.command && !tail.slice(suffix.length).startsWith('>') ? '>' : '');
                return item;
            });
        }
    };
}

const help = new Map<string, readonly [string, string]>([
    ['include', ['path', 'Insert the contents of another Typst source file here.']],
    ['import', ['path', 'Load a module and optionally import selected names.']],
    ['bibliography', ['path', 'Load bibliography files and display the bibliography.']],
    ['cite', ['key', 'Cite a bibliography key using a label such as <smith2024>.']],
    ['ref', ['target', 'Refer to a labeled element such as <methods>.']],
    ['heading', ['body', 'Create a heading. Use = for a chapter or == for a subsection.']],
    ['figure', ['body', 'Wrap content in a figure with an optional caption.']],
    ['image', ['path', 'Load an image from a project file.']],
    ['outline', ['', 'Insert a table of contents.']]
] as const);

export function activateLanguage(context: vscode.ExtensionContext) {
    const index = new ReferenceIndex();
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.{typ,bib}');
    const invalidate = (uri: vscode.Uri) => index.invalidate(uri);
    context.subscriptions.push(
        watcher,
        watcher.onDidCreate(invalidate),
        watcher.onDidChange(invalidate),
        watcher.onDidDelete(invalidate),
        vscode.workspace.onDidChangeTextDocument(event => invalidate(event.document.uri)),
        vscode.workspace.onDidCloseTextDocument(document => invalidate(document.uri)),
        vscode.languages.registerCompletionItemProvider(selector, referenceProvider(index), '@', '<')
    );
    // Project references use the same root as the PDF even with Tinymist active.
    if (vscode.extensions.getExtension('myriad-dreamin.tinymist')?.isActive) {
        return;
    }
    context.subscriptions.push(
        vscode.languages.registerHoverProvider(selector, {
            provideHover(document, position) {
                const range = document.getWordRangeAtPosition(position, /#[\w-]+/);
                if (range) {
                    const name = document.getText(range).slice(1);
                    const description = help.get(name);
                    if (description) {
                        return new vscode.Hover(description[1], range);
                    }
                }
            }
        }),
        vscode.languages.registerSignatureHelpProvider(selector, {
            provideSignatureHelp(document, position) {
                const line = document.lineAt(position).text.slice(0, position.character);
                const name = /#([\w-]+)\([^()]*$/.exec(line)?.[1];
                if (!name) {
                    return;
                }
                const info = help.get(name);
                if (info) {
                    const result = new vscode.SignatureHelp();
                    const signature = new vscode.SignatureInformation(name + '(' + info[0] + ')', info[1]);
                    if (info[0]) {
                        signature.parameters.push(new vscode.ParameterInformation(info[0]));
                    }
                    result.signatures.push(signature);
                    result.activeSignature = 0;
                    result.activeParameter = 0;
                    return result;
                }
            }
        }, '(')
    );
}
