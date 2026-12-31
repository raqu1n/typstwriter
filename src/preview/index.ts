import * as vscode from 'vscode';
import MarkdownIt from 'markdown-it';
import * as path from 'node:path';
import { readFile } from 'node:fs/promises';
import { Heading, outline } from '../navigation/outline';
import { sandboxFor, resolveRoot } from '../projects';
import type { PreviewMessage } from '../viewer/messages';

type Artifact = { source: vscode.Uri; root: vscode.Uri; pdf: vscode.Uri };

function shell(view: vscode.Webview, dist: vscode.Uri) {
    const assets = view.asWebviewUri(dist);
    return `<!doctype html>
<html><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${view.cspSource}; worker-src blob: ${view.cspSource}; connect-src ${view.cspSource}; img-src ${view.cspSource} data:; style-src 'unsafe-inline'; font-src blob: data:">
<meta name="assets" content="${assets}/pdfjs">
<style>
body { padding:0; overflow-anchor:none }
header { position:sticky; top:0; padding:6px; background:var(--vscode-editor-background); z-index:1 }
button { color:var(--vscode-button-foreground); background:var(--vscode-button-background); border:0; padding:4px 12px }
main { padding:12px; overflow-wrap:anywhere }
section { margin:0 auto 12px; background:white }
canvas { display:block; width:100% }
img { max-width:100% }
pre { overflow:auto; background:var(--vscode-textCodeBlock-background); padding:10px }
</style></head>
<body><header hidden><button value="-0.2" aria-label="Zoom out">−</button>
<output></output> <button value="0.2" aria-label="Zoom in">+</button></header>
<main></main><script type="module" src="${assets}/viewer.js"></script></body></html>`;
}

async function headings(root: vscode.Uri) {
    const sandbox = sandboxFor(root);
    return outline(root.fsPath, async file => {
        try {
            const buffer = vscode.workspace.textDocuments.find(doc => doc.fileName === file);
            return buffer?.getText() ?? await readFile(file, 'utf8');
        } catch {
            return '';
        }
    }, (file, include) => {
        const child = include.startsWith('/') ? path.resolve(sandbox, '.' + include)
            : path.resolve(path.dirname(file), include);
        const relative = path.relative(sandbox, child);
        if (!relative.startsWith('..') && !path.isAbsolute(relative) && child.endsWith('.typ')) return child;
        return undefined;
    });
}

export function activatePreview(context: vscode.ExtensionContext, onPdf: vscode.Event<Artifact>) {
    const dist = vscode.Uri.joinPath(context.extensionUri, 'dist');
    const renderer = new MarkdownIt({ html: false });
    const updated = new vscode.EventEmitter<void>();
    let model: Awaited<ReturnType<typeof headings>> | undefined;
    const artifacts = new Map<string, Artifact>();
    let current: vscode.TextEditor | undefined;
    let selected: Heading | undefined;
    let displayed: Artifact | undefined;
    let generation = 0;
    let outlineTimer: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function previewTab(id: string, closed?: () => void) {
        let panel: vscode.WebviewPanel | undefined;
        let ready = false;
        let message: PreviewMessage | undefined;

        let queued = false;
        function flush() {
            if (!queued || !ready || !panel?.visible || !message) return;
            queued = false;
            void panel.webview.postMessage(message);
        }

        function open(column?: vscode.ViewColumn) {
            if (panel) {
                if (!panel.visible) panel.reveal(panel.viewColumn, true);
                return;
            }
            panel = vscode.window.createWebviewPanel(id, 'Preview',
                { viewColumn: column ?? vscode.ViewColumn.Beside, preserveFocus: true },
                { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [dist] });
            let visible = panel.visible;
            panel.onDidChangeViewState(event => {
                const restored = !visible && event.webviewPanel.visible;
                visible = event.webviewPanel.visible;
                if (restored) flush();
                // Lock the focused group without moving focus or changing user settings.
                const active = vscode.window.tabGroups.activeTabGroup;
                if (event.webviewPanel.active && active.viewColumn === event.webviewPanel.viewColumn &&
                    active.activeTab?.input instanceof vscode.TabInputWebview &&
                    [id, "mainThreadWebview-" + id].includes(active.activeTab.input.viewType)) {
                    void vscode.commands.executeCommand('workbench.action.lockEditorGroup');
                }
            });
            panel.onDidDispose(() => {
                panel = undefined;
                ready = false;
                message = undefined;
                closed?.();
            });
            panel.webview.onDidReceiveMessage(data => {
                if (data !== 'ready' || ready) return;
                ready = true;
                flush();
            });
            panel.webview.html = shell(panel.webview, dist);
        }

        return {
            open,
            get panel() { return panel; },
            get message() { return message; },
            send(data: PreviewMessage) {
                message = data;
                queued = true;
                flush();
            },
            jump(index: number) {
                if (message?.kind !== 'pdf') return;
                message.heading = index;
                if (ready && panel?.visible) void panel.webview.postMessage({ kind: 'jump', heading: index });
                else queued = true;
            },
            dispose() { panel?.dispose(); }
        };
    }

    const pdf = previewTab('typstWorkshop.preview', () => { displayed = undefined; });
    const markdown = previewTab('typstWorkshop.markdown');
    context.subscriptions.push(pdf, markdown);

    function sourceColumn(file: vscode.Uri) {
        const groups = vscode.window.tabGroups.all;
        // Respect files deliberately placed beside the preview.
        const existing = groups.find(group => group.tabs.some(tab =>
            tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === file.toString()));
        if (existing) return existing.viewColumn;
        const sources = groups.filter(group => group.viewColumn !== pdf.panel?.viewColumn &&
            group.viewColumn !== markdown.panel?.viewColumn);
        return sources.find(group => group.viewColumn === current?.viewColumn)?.viewColumn
            ?? sources[0]?.viewColumn ?? vscode.ViewColumn.Beside;
    }

    function jump(heading: Heading) {
        if (!model) return;
        if (pdf.message?.kind !== 'pdf') return;
        const titles = pdf.message.titles;
        let index = model.ordered.indexOf(heading);
        if (titles[index] !== heading.title) {
            index = titles.indexOf(heading.title);
            if (index !== titles.lastIndexOf(heading.title)) return;
        }
        if (index >= 0) pdf.jump(index);
    }

    function follow(editor: vscode.TextEditor) {
        if (!model || current !== editor) return;
        const heading = model.current(editor.document.uri.fsPath, editor.selection.active.line);
        if (heading === selected) return;
        selected = heading;
        if (heading && vscode.workspace.getConfiguration('typstWorkshop', editor.document.uri)
            .get('followHeadings', true)) jump(heading);
    }

    async function show(editor: vscode.TextEditor, manual = false) {
        const doc = editor.document;
        if (!vscode.workspace.isTrusted || doc.uri.scheme !== 'file' ||
            !['typst', 'markdown'].includes(doc.languageId)) return;
        clearTimeout(outlineTimer);
        const token = ++generation;
        const config = vscode.workspace.getConfiguration('typstWorkshop', doc.uri);
        const switched = editor !== current;
        current = editor;
        const isMarkdown = doc.languageId === 'markdown';
        const tab = isMarkdown ? markdown : pdf;
        const companion = isMarkdown ? pdf : markdown;
        if (manual || (switched && config.get('autoPreview', true))) tab.open(companion.panel?.viewColumn);
        const panel = tab.panel;
        if (isMarkdown) {
            if (!panel) return;
            panel.title = path.basename(doc.fileName) + ' — Preview';
            const folder = vscode.Uri.file(path.dirname(doc.fileName));
            panel.webview.options = { enableScripts: true, localResourceRoots: [dist, folder] };
            renderer.renderer.rules.image = (tokens, idx, options, _env, self) => {
                const token = tokens[idx];
                const src = token.attrGet('src') ?? '';
                if (!/^[\w+-]+:|^[/\\]/.test(src)) {
                    const image = vscode.Uri.joinPath(folder, decodeURI(src));
                    token.attrSet('src', panel!.webview.asWebviewUri(image).toString());
                }
                return self.renderToken(tokens, idx, options);
            };
            markdown.send({ kind: 'markdown', html: renderer.render(doc.getText()) });
            return;
        }
        if (switched && panel && !displayed) {
            pdf.send({ kind: 'status', text: 'Resolving Typst document…' });
        }
        const root = await resolveRoot(doc.uri);
        if (token !== generation) return;
        if (!root) {
            model = undefined;
            updated.fire();
            pdf.send({ kind: 'status', text: 'Select a Typst root to preview.' });
            return;
        }
        const artifact = artifacts.get(root.fsPath);
        const next = await headings(root);
        if (token !== generation) return;
        const old = selected;
        model = next;
        updated.fire();
        selected = next.current(doc.fileName, editor.selection.active.line);
        if (!panel) return;
        panel.title = path.basename(root.fsPath) + ' — PDF';
        if (!artifact) {
            displayed = undefined;
            pdf.send({ kind: 'status', text: 'Waiting for a successful Typst build.' });
            return;
        }
        const target = config.get('followHeadings', true) && selected &&
            (pdf.message?.kind !== 'pdf' || old?.file !== selected.file || old?.title !== selected.title) ? selected : undefined;
        if (displayed === artifact && pdf.message?.kind === 'pdf') {
            if (target) jump(target);
            return;
        }
        // A Node Buffer can arrive as a JSON object in the webview. Send a plain typed array.
        const bytes = Uint8Array.from(await readFile(artifact.pdf.fsPath));
        if (token !== generation || panel !== pdf.panel) return;
        displayed = artifact;
        pdf.send({ kind: 'pdf', key: root.toString(), bytes, titles: next.ordered.map(item => item.title),
            heading: target ? next.ordered.indexOf(target) : undefined });
    }

    function refresh(editor = vscode.window.activeTextEditor, manual = false) {
        if (!editor) return;
        void show(editor, manual).catch(error => {
            if (current === editor) (editor.document.languageId === 'markdown' ? markdown : pdf).send({ kind: 'status', text: String(error) });
        });
    }

    context.subscriptions.push(
        updated,
        vscode.window.registerTreeDataProvider<Heading>('typstWorkshop.outline', {
            onDidChangeTreeData: updated.event,
            getChildren: item => item ? item.children : model?.tree ?? [],
            getTreeItem(item) {
                const node = new vscode.TreeItem(item.title, item.children.length
                    ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None);
                node.id = item.id;
                node.tooltip = vscode.workspace.asRelativePath(item.file) + ':' + (item.line + 1);
                node.command = { command: 'typstWorkshop.openHeading', title: 'Open heading', arguments: [item] };
                return node;
            }
        }),
        vscode.commands.registerCommand('typstWorkshop.showOutline', () =>
            vscode.commands.executeCommand('typstWorkshop.outline.focus')),
        vscode.commands.registerCommand('typstWorkshop.showPreview', () => refresh(vscode.window.activeTextEditor, true)),
        vscode.commands.registerCommand('typstWorkshop.openHeading', async (heading: Heading) => {
            if (!vscode.workspace.isTrusted) return;
            const live = model?.ordered.find(item => item.id === heading.id && item.file === heading.file);
            if (!live) return;
            heading = live;
            const source = await vscode.workspace.openTextDocument(vscode.Uri.file(heading.file));
            const position = new vscode.Position(heading.line, 0);
            const editor = await vscode.window.showTextDocument(source, {
                viewColumn: sourceColumn(source.uri), selection: new vscode.Range(position, position)
            });
            await show(editor, true);
            const target = model?.ordered.find(item => item.id === heading.id);
            if (target) jump(target);
        }),
        onPdf(artifact => {
            artifacts.set(artifact.root.fsPath, artifact);
            if (current?.document.languageId === 'typst') refresh(current);
        }),
        vscode.window.onDidChangeActiveTextEditor(editor => refresh(editor)),
        vscode.workspace.onDidGrantWorkspaceTrust(() => refresh()),
        vscode.workspace.onDidChangeTextDocument(event => {
            if (event.document.languageId === 'typst' && current?.document.languageId === 'typst') {
                clearTimeout(outlineTimer);
                outlineTimer = setTimeout(() => refresh(current), 200);
            }
            if (event.document === current?.document && event.document.languageId === 'markdown' && markdown.panel) {
                clearTimeout(timer);
                timer = setTimeout(() => refresh(current), 120);
            }
        }),
        vscode.window.onDidChangeTextEditorSelection(event => {
            if (event.textEditor !== current || current.document.languageId !== 'typst') return;
            clearTimeout(timer);
            timer = setTimeout(() => follow(event.textEditor), 100);
        }),
        { dispose() {
            generation++;
            clearTimeout(outlineTimer);
            clearTimeout(timer);
        } }
    );
    refresh();
}
