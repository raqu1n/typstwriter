import * as vscode from 'vscode';
import { projectFiles } from '../projects';

interface Note { uri: vscode.Uri; line: number; text: string; }
export function registerReviewNotes(context: vscode.ExtensionContext) {
    const changed = new vscode.EventEmitter<void>();
    let revision = 0;
    let notes: Note[] = [];
    async function refresh() {
        const editor = vscode.window.activeTextEditor;
        const request = ++revision;
        if (!editor || editor.document.languageId !== 'typst') return;
        const files = (await projectFiles(editor.document.uri)).filter(uri => uri.path.endsWith('.typ'));
        const groups = await Promise.all(files.map(async uri => {
            const document = vscode.workspace.textDocuments.find(item => item.uri.toString() === uri.toString());
            const text = document?.getText() ?? new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
            return text.split(/\r?\n/).flatMap((line, index) => {
                const match = /^\s*\/\/\s*((?:TODO|FIXME)\b.*)$/i.exec(line);
                return match ? [{ uri, line: index, text: match[1] }] : [];
            });
        }));
        if (request !== revision) return;
        notes = groups.flat();
        changed.fire();
    }
    context.subscriptions.push(changed,
        vscode.window.registerTreeDataProvider<Note>('typstWorkshop.reviewNotes', {
            onDidChangeTreeData: changed.event,
            getChildren: () => notes,
            getTreeItem(note) {
                const item = new vscode.TreeItem(note.text);
                item.description = vscode.workspace.asRelativePath(note.uri) + ':' + (note.line + 1);
                item.command = { command: 'vscode.open', title: 'Open note', arguments: [
                    note.uri, { selection: new vscode.Range(note.line, 0, note.line, 0) }
                ] };
                return item;
            }
        }),
        vscode.window.onDidChangeActiveTextEditor(() => { void refresh(); }),
        vscode.workspace.onDidSaveTextDocument(() => { void refresh(); }),
        vscode.workspace.onDidChangeTextDocument(() => { void refresh(); }));
    void refresh();
}
