import * as pdfLibrary from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { PreviewMessage } from './messages';

declare function acquireVsCodeApi(): { postMessage(message: string): void };

const bridge = acquireVsCodeApi();
const base = document.querySelector('meta[name=assets]')!.getAttribute('content')!;
const main = document.querySelector('main')!;
const toolbar = document.querySelector('header')!;
const positions = new Map<string, { scroll: number; zoom: number; mode: string }>();
let key = '';
let zoom = 1;
let mode = 'actual';
const zoomMode = toolbar.querySelector<HTMLButtonElement>('#zoom-mode')!;
const options = toolbar.querySelector<HTMLElement>('#zoom-options')!;
function showOptions(open: boolean) {
    options.hidden = !open;
    zoomMode.setAttribute('aria-expanded', String(open));
}
function updateModeLabel() {
    zoomMode.textContent = options.querySelector<HTMLButtonElement>('button[data-mode="' + mode + '"]')?.textContent ?? 'Custom';
}
const zoomInput = toolbar.querySelector<HTMLInputElement>('.zoom-value input')!;
let revision = 0;
// A status message can arrive between two builds. Keep the
// teardown barrier until PDF.js releases the shared worker port.
let released = Promise.resolve();
let loading: ReturnType<typeof loadPdf> | undefined;
let pages: HTMLElement[] = [];
let observer: IntersectionObserver | undefined;
let active: PDFDocumentProxy | undefined;
let pending: number | undefined;
let destinations: unknown[] = [];

// VS Code serves local assets on a different origin. Create the module
// worker from the packaged bytes so it runs inside the webview origin.
async function startWorker() {
    const response = await fetch(base + '/pdf.worker.js');
    if (!response.ok) throw new Error('PDF worker unavailable: ' + response.status);
    const url = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: 'text/javascript' }));
    pdfLibrary.GlobalWorkerOptions.workerPort = new Worker(url, { type: 'module' });
    window.addEventListener('pagehide', () => URL.revokeObjectURL(url), { once: true });
}

let worker: Promise<void> | undefined;

function loadPdf(bytes: Uint8Array) {
    const pdf = pdfLibrary;
    return pdf.getDocument({
        data: bytes, isEvalSupported: false,
        standardFontDataUrl: base + '/standard_fonts/',
        cMapUrl: base + '/cmaps/', cMapPacked: true
    });
}

function clear() {
    if (key && pages.length) positions.set(key, { scroll: main.scrollTop, zoom, mode });
    revision++;
    observer?.disconnect();
    if (loading) released = loading.destroy();
    loading = undefined;
    active = undefined;
    pages = [];
    destinations = [];
    key = '';
    toolbar.hidden = true;
    main.replaceChildren();
}

async function reveal(pdf: PDFDocumentProxy, index: number) {
    const dest = destinations[index];
    const target = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
    if (!Array.isArray(target) || !target[0] && target[0] !== 0) return;
    const number = typeof target[0] === 'number' ? target[0] : await pdf.getPageIndex(target[0]);
    const page = await pdf.getPage(number + 1);
    if (pdf !== active || pending !== index || !pages[number]) return;
    const viewport = page.getViewport({ scale: zoom });
    const offset = target[1]?.name === 'XYZ' && typeof target[3] === 'number'
        ? viewport.convertToViewportPoint(target[2] ?? 0, target[3])[1] : 0;
    main.scrollTo(0, pages[number].offsetTop + offset - 8);
    pending = undefined;
}

async function render(pdf: PDFDocumentProxy, scroll: number) {
    const version = ++revision;
    observer?.disconnect();
    const first = await pdf.getPage(1);
    if (version !== revision) return;
    toolbar.hidden = false;
    const unscaled = first.getViewport({ scale: 1 });
    if (mode === 'width') zoom = Math.max(0.1, (main.clientWidth - 24) / unscaled.width);
    if (mode === 'page') zoom = Math.max(0.1, Math.min((main.clientWidth - 24) / unscaled.width, (main.clientHeight - 24) / unscaled.height));
    if (mode === 'actual') zoom = 1;
    const size = first.getViewport({ scale: zoom });
    const visible = new Set<Element>();
    async function paint(element: HTMLElement) {
        const page = await pdf.getPage(Number(element.dataset.page));
        if (version !== revision || !visible.has(element) || element.childElementCount) return;
        const viewport = page.getViewport({ scale: zoom });
        const canvas = document.createElement('canvas');
        const ratio = Math.min(devicePixelRatio, 2);
        canvas.width = viewport.width * ratio;
        canvas.height = viewport.height * ratio;
        element.style.width = viewport.width + 'px';
        element.style.height = viewport.height + 'px';
        element.append(canvas);
        const task = page.render({ canvasContext: canvas.getContext('2d')!, viewport,
            transform: [ratio, 0, 0, ratio, 0, 0] });
        try {
            await task.promise;
            await highlightPage(page, element, viewport);
        } finally {
            page.cleanup();
        }
    }
    observer = new IntersectionObserver(entries => {
        if (version !== revision) return;
        for (const entry of entries) {
            const element = entry.target as HTMLElement;
            if (entry.isIntersecting) {
                visible.add(element);
                void paint(element).catch(() => { element.textContent = 'Page unavailable'; });
            } else {
                visible.delete(element);
                element.replaceChildren();
            }
        }
    }, { root: main, rootMargin: '600px' });
    pages = Array.from({ length: pdf.numPages }, (_, index) => {
        const element = document.createElement('section');
        element.dataset.page = String(index + 1);
        element.style.width = size.width + 'px';
        element.style.height = size.height + 'px';
        observer!.observe(element);
        return element;
    });
    main.replaceChildren(...pages);
    zoomInput.value = String(Math.round(zoom * 100));
    main.scrollTo(0, scroll);
    if (pending !== undefined) await reveal(pdf, pending);
}

async function receive(message: PreviewMessage) {
    if (message.kind === 'jump') {
        pending = message.heading;
        if (active && pages.length) await reveal(active, pending);
        return;
    }
    clear();
    const version = revision;
    if (message.kind === 'status') {
        main.textContent = message.text;
        return;
    }
    key = message.key;
    pending = message.heading;
    const state = positions.get(key);
    zoom = state?.zoom ?? 1;
    mode = state?.mode ?? 'actual';
    updateModeLabel();
    main.textContent = 'Loading PDF…';
    worker ??= startWorker();
    await Promise.all([worker, released]);
    if (revision !== version) return;
    loading = loadPdf(new Uint8Array(message.bytes));
    const pdf = await loading.promise;
    if (revision !== version) return;
    const bookmarks = await pdf.getOutline();
    if (revision !== version) return;
    type Bookmark = NonNullable<typeof bookmarks>[number];
    const entries: Bookmark[] = [];
    function flatten(items: Bookmark[]) {
        for (const item of items) {
            entries.push(item);
            flatten(item.items);
        }
    }
    flatten(bookmarks ?? []);
    // PDF bookmarks contain rendered text, while the source can still
    // contain emphasis, code delimiters and function wrappers.
    function normalize(title: string) {
        return title.normalize('NFKC')
            .replace(/#[\w.-]+(?:\([^)]*\))?\[/g, '[')
            .replace(/[*_`[\]]/g, '')
            .replace(/\s+/g, ' ').trim();
    }
    const titles = entries.map(item => normalize(item.title));
    const unnumbered = titles.map(title => title.replace(/^\d+(?:\.\d+)*[.)]?\s+/, ''));
    destinations = message.titles.map((title, index) => {
        const name = normalize(title);
        if (!name) return undefined;
        const matches = (value: string, i: number) => value === name || unnumbered[i] === name;
        if (entries.length === message.titles.length && matches(titles[index], index)) return entries[index].dest;
        const match = titles.findIndex(matches);
        if (match >= 0 && !titles.some((value, i) => i !== match && matches(value, i))) return entries[match].dest;
        return undefined;
    });
    active = pdf;
    await render(pdf, state?.scroll ?? 0);
    if (searchInput.value) void search();
}

toolbar.querySelectorAll<HTMLButtonElement>('button[value]').forEach(button => {
    button.onclick = () => {
        if (!active) return;
        const old = zoom;
        zoom = Math.max(0.4, Math.min(3, zoom + Number(button.value)));
        updateZoomMode();
        void render(active, main.scrollTop * zoom / old);
    };
});

function updateZoomMode() {
    mode = Math.round(zoom * 100) === 100 ? 'actual' : 'manual';
    updateModeLabel();
}

function applyZoomInput() {
    const value = zoomInput.value.trim().replace(/%$/, '').trim();
    const percentage = Number(value);
    if (!active || !value || !Number.isFinite(percentage) || percentage <= 0) {
        zoomInput.value = String(Math.round(zoom * 100));
        return;
    }
    const old = zoom;
    zoom = Math.max(0.1, Math.min(5, percentage / 100));
    zoomInput.value = String(Math.round(zoom * 100));
    updateZoomMode();
    void render(active, main.scrollTop * zoom / old);
}
zoomInput.addEventListener('change', applyZoomInput);
zoomInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        zoomInput.blur();
    } else if (event.key === 'Escape') {
        zoomInput.value = String(Math.round(zoom * 100));
        zoomInput.blur();
    }
});

const searchInput = toolbar.querySelector<HTMLInputElement>('input[type=search]')!;
const searchCount = toolbar.querySelector<HTMLElement>('#matches')!;
const previous = toolbar.querySelector<HTMLButtonElement>('#previous')!;
const next = toolbar.querySelector<HTMLButtonElement>('#next')!;
let searchRevision = 0;
interface SearchMatch {
    page: number;
    item: { str: string; transform: number[]; width: number; height: number };
    start: number;
    length: number;
}
let matches: SearchMatch[] = [];
let selectedMatch = 0;

async function highlightPage(page: PDFPageProxy, element: HTMLElement, viewport: ReturnType<PDFPageProxy['getViewport']>) {
    element.querySelectorAll('.search-highlight').forEach(node => node.remove());
    const pageMatches = matches.map((match, index) => ({ match, index })).filter(entry => entry.match.page === page.pageNumber - 1);
    for (const { match, index } of pageMatches) {
        const transform = pdfLibrary.Util.transform(viewport.transform, match.item.transform);
        const height = Math.hypot(transform[2], transform[3]);
        const width = match.item.width * viewport.scale;
        const span = document.createElement('span');
        span.className = 'search-highlight';
        Object.assign(span.style, {
            position: 'absolute', pointerEvents: 'none',
            left: (transform[4] + width * match.start / match.item.str.length) + 'px',
            top: (transform[5] - height) + 'px',
            width: (width * match.length / match.item.str.length) + 'px',
            height: height + 'px',
            background: index === selectedMatch ? 'rgba(255, 120, 0, .6)' : 'rgba(255, 225, 0, .45)'
        });
        element.append(span);
    }
}
async function refreshHighlights() {
    const pdf = active;
    if (!pdf) return;
    await Promise.all(pages.map(async (element, index) => {
        if (!element.querySelector('canvas')) return;
        const page = await pdf.getPage(index + 1);
        if (pdf === active && element.isConnected) await highlightPage(page, element, page.getViewport({ scale: zoom }));
    }));
}
async function search() {
    const version = ++searchRevision;
    const pdf = active;
    const query = searchInput.value.trim().toLocaleLowerCase();
    const found: SearchMatch[] = [];
    selectedMatch = 0;
    if (pdf && query) {
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
            const page = await pdf.getPage(pageNumber);
            const content = await page.getTextContent();
            if (version !== searchRevision || pdf !== active) return;
            const viewport = page.getViewport({ scale: 1 });
            for (const item of content.items) {
                if (!('str' in item) || !item.str.trim() || item.width <= 0 || item.height <= 0) continue;
                const point = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
                if (point[0] + item.width < 0 || point[0] > viewport.width || point[1] < 0 || point[1] - item.height > viewport.height) continue;
                const text = item.str.toLocaleLowerCase();
                let index = 0;
                while ((index = text.indexOf(query, index)) >= 0) {
                    found.push({ page: pageNumber - 1, item, start: index, length: query.length });
                    index += query.length;
                }
            }
        }
    }
    matches = found;
    searchCount.textContent = query ? (matches.length ? '1 / ' + matches.length : 'No results') : '';
    previous.disabled = next.disabled = matches.length === 0;
    await refreshHighlights();
    if (matches.length) pages[matches[0].page]?.scrollIntoView();
}
function navigate(direction: number) {
    if (!matches.length) return;
    selectedMatch = (selectedMatch + direction + matches.length) % matches.length;
    searchCount.textContent = (selectedMatch + 1) + ' / ' + matches.length;
    pages[matches[selectedMatch].page]?.scrollIntoView();
    void refreshHighlights();
}
searchInput.oninput = () => { void search(); };
previous.onclick = () => navigate(-1);
next.onclick = () => navigate(1);
window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        searchInput.focus();
        searchInput.select();
    } else if (event.key === 'Escape' && document.activeElement === searchInput) {
        searchInput.value = '';
        void search();
        searchInput.blur();
    } else if (event.key === 'Enter' && document.activeElement === searchInput) {
        event.preventDefault();
        navigate(event.shiftKey ? -1 : 1);
    }
});
zoomMode.onclick = () => showOptions(options.hidden);
options.querySelectorAll('button').forEach(button => {
    button.onclick = () => {
        mode = button.dataset.mode!;
        updateModeLabel();
        showOptions(false);
        zoomMode.focus();
        if (active) void render(active, main.scrollTop);
    };
});
document.addEventListener('pointerdown', event => {
    if (!zoomMode.parentElement!.contains(event.target as Node)) showOptions(false);
});
document.addEventListener('focusin', event => {
    if (!zoomMode.parentElement!.contains(event.target as Node)) showOptions(false);
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !options.hidden) {
        showOptions(false);
        zoomMode.focus();
    }
});
let resizeTimer: ReturnType<typeof setTimeout>;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    if (active && mode !== 'manual') resizeTimer = setTimeout(() => { if (active) void render(active, main.scrollTop); }, 100);
});
window.addEventListener('message', event => {
    const expected = revision + (event.data.kind === 'jump' ? 0 : 1);
    void receive(event.data).catch(error => {
        if (expected === revision) main.textContent = 'Unable to display this PDF: ' + String(error);
    });
});
bridge.postMessage('ready');
