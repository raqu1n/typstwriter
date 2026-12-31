import * as path from 'node:path';
import * as vscode from 'vscode';
import { sandboxFor } from '../projects';

export class Problems implements vscode.Disposable {
    private readonly collection = vscode.languages.createDiagnosticCollection('Typst Workshop');
    private readonly projects = new Map<string, Map<string, vscode.Diagnostic[]>>();

    update(root: vscode.Uri, stderr: string): void {
        const project = new Map<string, vscode.Diagnostic[]>();
        this.projects.set(root.toString(), project);
        this.collection.clear();
        if (vscode.extensions.getExtension('myriad-dreamin.tinymist')?.isActive) return;
        for (const line of stderr.split(/\r?\n/)) {
            const match = /^(.+?):(\d+):(\d+): (error|warning): (.*)$/.exec(line);
            if (!match) continue;
            const file = path.resolve(sandboxFor(root), match[1]!);
            const row = Number(match[2]) - 1;
            const column = Number(match[3]) - 1;
            const document = vscode.workspace.textDocuments.find(doc => doc.uri.fsPath === file);
            const prefix = document && row < document.lineCount
                ? Array.from(document.lineAt(row).text).slice(0, column).join('') : undefined;
            const start = new vscode.Position(row, prefix?.length ?? column);
            const range = document?.getWordRangeAtPosition(start) ?? new vscode.Range(start, start.translate(0, 1));
            const severity = match[4] === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error;
            const diagnostic = new vscode.Diagnostic(range, match[5]!, severity);
            diagnostic.source = 'Typst';
            const list = project.get(file) ?? [];
            list.push(diagnostic);
            project.set(file, list);
        }
        const all = new Map<string, vscode.Diagnostic[]>();
        for (const diagnostics of this.projects.values()) {
            for (const [file, issues] of diagnostics) {
                all.set(file, [...(all.get(file) ?? []), ...issues]);
            }
        }
        for (const [file, issues] of all) this.collection.set(vscode.Uri.file(file), issues);
    }

    dispose(): void {
        this.collection.dispose();
    }
}
