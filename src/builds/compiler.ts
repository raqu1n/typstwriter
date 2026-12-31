import { spawn } from 'node:child_process';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { sandboxFor } from '../projects';

export function run(root: vscode.Uri, args: string[], signal: AbortSignal) {
    if (!vscode.workspace.isTrusted) throw new Error('Trust this workspace before running Typst.');
    const config = vscode.workspace.getConfiguration('typstWorkshop', root);
    const executable = config.get('executable', 'typst');
    return new Promise<{success: boolean, stdout: string, stderr: string}>((resolve, reject) => {
        const child = spawn(executable, args, {
            cwd: sandboxFor(root), signal, shell: false, windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        });
        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
        child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
        child.once('error', reject);
        child.once('close', code => resolve({ success: code === 0, stdout, stderr }));
    });
}

export function fonts(root: vscode.Uri): string[] {
    const config = vscode.workspace.getConfiguration('typstWorkshop', root);
    return config.get<string[]>('fontPaths', []).flatMap(folder =>
        ['--font-path', path.resolve(sandboxFor(root), folder)]);
}

export function argumentsFor(root: vscode.Uri, output: string): string[] {
    const config = vscode.workspace.getConfiguration('typstWorkshop', root);
    const inputs = Object.entries(config.get<Record<string, string>>('inputs', {}));
    const extra = config.get<string[]>('extraArgs', []);
    for (const arg of extra) {
        if (!/^--[a-z][a-z-]*(?:=.*)?$/.test(arg) || /^--(?:root|format|deps|diagnostic-format|open|watch)(?:=|$)/.test(arg)) {
            throw new Error('Use --option or --option=value for extraArgs. Root, output and diagnostic options are reserved.');
        }
    }
    return [
        'compile', '--root', sandboxFor(root), '--diagnostic-format', 'short', '--deps', '-',
        ...fonts(root), ...inputs.flatMap(([key, value]) => ['--input', key + '=' + value]),
        ...extra, root.fsPath, output
    ];
}

export function inputPaths(root: vscode.Uri, stdout: string): Set<string> {
    const paths = new Set([root.fsPath]);
    if (stdout.trim()) {
        const report = JSON.parse(stdout);
        for (const file of report.inputs) paths.add(path.resolve(sandboxFor(root), file));
    }
    return paths;
}
