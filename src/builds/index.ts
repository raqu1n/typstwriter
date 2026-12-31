import * as vscode from 'vscode';
import * as path from 'node:path';
import { mkdir, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
    clearRoot, invalidateProjects, recordInputs, resolveRoot, sandboxFor, selectRoot
} from '../projects';
import { argumentsFor, fonts, inputPaths, run } from './compiler';
import { Problems } from './diagnostics';

interface Session {
    root: vscode.Uri;
    source: vscode.Uri;
    inputs: Set<string>;
    revision: number;
    timer?: NodeJS.Timeout;
    running?: AbortController;
    ready: boolean;
    failed: boolean;
}

interface Artifact {
    source: vscode.Uri;
    root: vscode.Uri;
    pdf: vscode.Uri;
}

function activeSource(): vscode.Uri | undefined {
    const uri = vscode.window.activeTextEditor?.document.uri;
    if (uri?.scheme === 'file' && uri.fsPath.endsWith('.typ')) return uri;
    return undefined;
}

export function activateBuilds(context: vscode.ExtensionContext) {
    const published = new vscode.EventEmitter<Artifact>();
    const output = vscode.window.createOutputChannel('Typst Workshop');
    const problems = new Problems();
    const sessions = new Map<string, Session>();
    const lifetime = new AbortController();
    let pendingSelection = 0;
    let activeCount = 0;

    function report(error: unknown) {
        if (lifetime.signal.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        output.appendLine(message);
        void vscode.window.showErrorMessage('Typst Workshop: ' + message);
    }

    async function build(session: Session, signal: AbortSignal) {
        const { root, revision } = session;
        const config = vscode.workspace.getConfiguration('typstWorkshop', root);
        const dir = path.resolve(sandboxFor(root), config.get<string>('outputDirectory') || path.dirname(root.fsPath));
        const name = path.basename(root.fsPath, '.typ');
        const pdf = vscode.Uri.file(path.join(dir, name + '.pdf'));
        const temporary = path.join(dir, '.' + randomUUID() + '.pdf');
        const current = () => !signal.aborted && revision === session.revision;
        const args = argumentsFor(root, temporary);
        await mkdir(dir, { recursive: true });
        if (!current()) return;
        try {
            const result = await run(root, args, signal);
            if (!current()) return;
            output.appendLine(root.fsPath + (result.success ? ' compiled' : ' failed'));
            if (result.stderr) output.appendLine(result.stderr);
            problems.update(root, result.stderr);
            const inputs = inputPaths(root, result.stdout);
            session.failed = !result.success;
            if (!result.success) {
                for (const input of inputs) session.inputs.add(input);
                void vscode.window.setStatusBarMessage('Typst build failed. Showing last successful PDF.', 5000);
                return;
            }
            session.inputs = inputs;
            recordInputs(root, inputs);
            await rename(temporary, pdf.fsPath);
            if (current()) published.fire({ source: session.source, root, pdf });
        } finally {
            await rm(temporary, { force: true });
        }
    }

    function drain() {
        for (const session of sessions.values()) {
            if (activeCount >= 2 || lifetime.signal.aborted) return;
            if (!session.ready || session.running) continue;
            const controller = new AbortController();
            session.running = controller;
            session.ready = false;
            activeCount++;
            void build(session, controller.signal).catch(error => {
                if (!controller.signal.aborted) report(error);
            }).finally(() => {
                activeCount--;
                delete session.running;
                drain();
            });
        }
    }

    function schedule(session: Session, delay: number) {
        session.revision++;
        clearTimeout(session.timer);
        session.ready = false;
        session.timer = setTimeout(() => {
            session.ready = true;
            drain();
        }, delay);
    }

    async function request(source: vscode.Uri, restart = false) {
        if (!vscode.workspace.isTrusted || lifetime.signal.aborted) return;
        const token = ++pendingSelection;
        const root = await resolveRoot(source);
        if (!root || token !== pendingSelection || lifetime.signal.aborted) return;
        const key = root.toString();
        let session = sessions.get(key);
        if (!session) {
            session = {
                root, source, inputs: new Set([root.fsPath]), revision: 0,
                ready: false, failed: false
            };
            sessions.set(key, session);
        }
        session.source = source;
        session.inputs.add(source.fsPath);
        if (restart) session.running?.abort();
        schedule(session, 0);
    }

    function compile() {
        const source = activeSource();
        if (source) void request(source).catch(report);
    }

    function automatic(uri: vscode.Uri) {
        return vscode.workspace.getConfiguration('typstWorkshop', uri).get('autoCompile', true);
    }

    function opened() {
        const source = activeSource();
        if (source && automatic(source)) compile();
    }

    function changed(uri: vscode.Uri) {
        if (uri.fsPath.endsWith('.typ')) invalidateProjects();
        if (!vscode.workspace.isTrusted || uri.fsPath.endsWith('.pdf')) return;
        for (const session of sessions.values()) {
            if (!automatic(session.root)) continue;
            if (session.inputs.has(uri.fsPath) ||
                (session.failed && sandboxFor(uri) === sandboxFor(session.root))) {
                schedule(session, 180);
            }
        }
        const source = activeSource();
        if (source?.fsPath === uri.fsPath && automatic(source)) compile();
    }

    async function cli(root: vscode.Uri, listFonts: boolean) {
        const args = listFonts ? ['fonts', ...fonts(root)] : [];
        if (!listFonts) {
            const command = await vscode.window.showQuickPick(
                ['fonts', 'query', 'init', 'info', 'help'], { title: 'Run Typst command' }
            );
            if (!command) return;
            args.push(command);
            const input = await vscode.window.showInputBox({
                prompt: 'Arguments as a JSON array of strings', value: '[]'
            });
            if (input === undefined) return;
            const values: unknown = JSON.parse(input);
            if (!Array.isArray(values) || !values.every(item => typeof item === 'string')) {
                throw new Error('Expected an array of strings.');
            }
            args.push(...values);
        }
        output.show(true);
        const result = await run(root, args, lifetime.signal);
        output.appendLine(result.stdout + result.stderr);
    }

    function register(name: string, handler: (source: vscode.Uri) => Promise<void>) {
        context.subscriptions.push(vscode.commands.registerCommand('typstWorkshop.' + name, () => {
            if (!vscode.workspace.isTrusted) return vscode.window.showWarningMessage('Trust this workspace to run Typst.');
            const source = activeSource() ?? vscode.workspace.workspaceFolders?.[0]?.uri;
            if (!source || (!activeSource() && name !== 'listFonts' && name !== 'runCommand')) {
                return vscode.window.showInformationMessage('Open a Typst file first.');
            }
            return handler(source).catch(report);
        }));
    }

    register('compile', source => request(source));
    register('restartBuild', source => request(source, true));
    register('selectRoot', async source => { await selectRoot(source); await request(source); });
    register('clearRoot', source => { clearRoot(source); return request(source); });
    register('listFonts', source => cli(source, true));
    register('runCommand', source => cli(source, false));

    const watcher = vscode.workspace.createFileSystemWatcher('**/*');
    context.subscriptions.push(
        output, problems, published, watcher,
        watcher.onDidChange(changed), watcher.onDidCreate(changed), watcher.onDidDelete(changed),
        vscode.workspace.onDidSaveTextDocument(doc => changed(doc.uri)),
        vscode.window.onDidChangeActiveTextEditor(opened),
        vscode.workspace.onDidGrantWorkspaceTrust(opened),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('typstWorkshop')) {
                invalidateProjects();
                opened();
            }
        }),
        {
            dispose() {
                lifetime.abort();
                for (const session of sessions.values()) {
                    clearTimeout(session.timer);
                    session.running?.abort();
                }
                sessions.clear();
            }
        }
    );
    opened();
    return { onPdf: published.event, compile };
}
