import * as vscode from 'vscode';
import * as path from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { dependencies, entries, filesForRoot, Graph } from './graph';

const graphs = new Map<string, Promise<Graph>>();
const pins = new Map<string, vscode.Uri>();
const selections = new Map<string, Promise<vscode.Uri | undefined>>();
const reads = new Map<string, Set<string>>();

export function sandboxFor(source: vscode.Uri): string {
    return vscode.workspace.getWorkspaceFolder(source)?.uri.fsPath ?? path.dirname(source.fsPath);
}

async function scan(folder: vscode.Uri): Promise<Graph> {
    const files = await vscode.workspace.findFiles(
        new vscode.RelativePattern(folder, '**/*.typ'),
        '**/{node_modules,.git,dist,out,target,build}/**', 2001
    );
    if (files.length > 2000) throw new Error('Set typstWorkshop.rootFile for projects over 2000 Typst files.');
    const graph: Graph = new Map();
    for (let i = 0; i < files.length; i += 16) {
        await Promise.all(files.slice(i, i + 16).map(async file => {
            if (vscode.workspace.getWorkspaceFolder(file)?.uri.toString() !== folder.toString()) return;
            try {
                const content = await readFile(file.fsPath, 'utf8');
                graph.set(file.fsPath, dependencies(content, file.fsPath, folder.fsPath));
            } catch {
                // A rename during discovery can remove an input.
            }
        }));
    }
    return graph;
}

function graphFor(folder: vscode.Uri): Promise<Graph> {
    const key = folder.toString();
    let graph = graphs.get(key);
    if (!graph) {
        graph = scan(folder);
        graphs.set(key, graph);
    }
    return graph;
}

export function invalidateProjects(): void {
    graphs.clear();
}

export function recordInputs(root: vscode.Uri, inputs: Set<string>): void {
    reads.set(root.fsPath, inputs);
}

function remember(source: vscode.Uri, root: vscode.Uri): void {
    pins.set(sandboxFor(source), root);
}

export async function selectRoot(source: vscode.Uri): Promise<void> {
    const selected = await vscode.window.showOpenDialog({
        defaultUri: vscode.Uri.file(sandboxFor(source)), filters: { Typst: ['typ'] },
        canSelectMany: false, title: 'Select Typst root'
    });
    const root = selected?.[0];
    if (!root) return;
    if (vscode.workspace.getWorkspaceFolder(source) && sandboxFor(root) !== sandboxFor(source)) throw new Error('Choose a root in the same workspace folder.');
    remember(source, root);
}

export function clearRoot(source: vscode.Uri): void {
    pins.delete(sandboxFor(source));
    selections.clear();
}

// A loose chapter can be opened without a workspace. Inspect only direct
// siblings and ancestor files, then follow literal dependencies from the root.
async function looseRoot(source: vscode.Uri) {
    const graph: Graph = new Map();
    let folder = path.dirname(source.fsPath);
    for (let depth = 0; depth < 6 && folder !== path.dirname(folder); depth++) {
        const names = await readdir(folder).catch(() => [] as string[]);
        for (const name of names.filter(name => name.endsWith('.typ')).slice(0, 100)) {
            const file = path.join(folder, name);
            const content = await readFile(file, 'utf8').catch(() => '');
            graph.set(file, dependencies(content, file, folder));
        }
        const candidates = entries(graph, source.fsPath).filter(file => file !== source.fsPath);
        if (candidates.length === 1) return vscode.Uri.file(candidates[0]!);
        if (candidates.length > 1) {
            const choice = await vscode.window.showQuickPick(candidates, { title: 'Choose a Typst root' });
            return choice ? vscode.Uri.file(choice) : undefined;
        }
        if (names.includes('.git') || names.includes('typst.toml')) break;
        folder = path.dirname(folder);
    }
    return source;
}

export async function resolveRoot(source: vscode.Uri): Promise<vscode.Uri | undefined> {
    const folder = vscode.workspace.getWorkspaceFolder(source)?.uri;
    if (source.scheme !== 'file') return source;
    if (!folder) return pins.get(sandboxFor(source)) ?? looseRoot(source);
    const configured = vscode.workspace.getConfiguration('typstWorkshop', source).get<string>('rootFile');
    if (configured) {
        const root = vscode.Uri.file(path.resolve(folder.fsPath, configured));
        if (sandboxFor(root) !== folder.fsPath) throw new Error('Root file must be inside the workspace folder.');
        return root;
    }
    const pin = pins.get(folder.fsPath);
    if (pin) return pin;
    const graph = await graphFor(folder);
    const roots = new Set(entries(graph, source.fsPath));
    for (const [file, inputs] of reads) {
        if (inputs.has(source.fsPath) && graph.has(file)) roots.add(file);
    }
    if (!roots.size) throw new Error('Cyclic includes. Select a Typst root to continue.');
    if (roots.size > 1) roots.delete(source.fsPath);
    if (roots.size === 1) return vscode.Uri.file([...roots][0]!);

    const key = source.toString();
    const previous = selections.get(key);
    if (previous) {
        const root = await previous;
        if (root && roots.has(root.fsPath)) return root;
        if (selections.get(key) === previous) selections.delete(key);
    }

    const candidates = [...roots].map(file => path.relative(folder.fsPath, file));
    const selection = Promise.resolve(vscode.window.showQuickPick(candidates, {
        title: 'Choose a root for ' + path.basename(source.fsPath)
    })).then(choice => choice ? vscode.Uri.file(path.resolve(folder.fsPath, choice)) : undefined);
    selections.set(key, selection);
    let choice: vscode.Uri | undefined;
    try {
        choice = await selection;
        return choice;
    } finally {
        if (selections.get(key) === selection && !choice) selections.delete(key);
    }
}

export async function projectFiles(source: vscode.Uri): Promise<vscode.Uri[]> {
    const root = await resolveRoot(source);
    if (!root) return [];
    const folder = vscode.workspace.getWorkspaceFolder(source)?.uri;
    const graph = folder ? await graphFor(folder) : new Map();
    if (!folder) {
        const pending = [root.fsPath];
        while (pending.length && graph.size < 2000) {
            const file = pending.pop()!;
            if (graph.has(file)) continue;
            const content = await readFile(file, 'utf8').catch(() => '');
            const edges = dependencies(content, file, sandboxFor(root));
            graph.set(file, edges);
            pending.push(...edges.includes, ...edges.imports);
        }
    }
    const files = filesForRoot(graph, root.fsPath);
    for (const input of reads.get(root.fsPath) ?? []) files.add(input);
    return [...files].filter(file => /\.(typ|bib)$/i.test(file)).map(file => vscode.Uri.file(file));
}
