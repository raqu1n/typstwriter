export interface Heading {
    id: string;
    file: string;
    line: number;
    title: string;
    level: number;
    children: Heading[];
}

interface Section {
    line: number;
    heading?: Heading;
}

function plainTitle(value: string) {
    return value.replace(/\s+\/\/.*$/, '')
        .replace(/\s*<[^<>]+>\s*$/, '')
        .replace(/#(?:strong|emph|smallcaps|text|link|underline)(?:\([^()]*\))?\[([^\]]*)\]/g, '$1')
        .replace(/([*_\x60])([^*_\x60]+)\1/g, '$2')
        .replace(/\\([*_\[\]])/g, '$1').replace(/\s+/g, ' ').trim();
}

function parseHeading(lines: string[], line: number) {
    const text = lines[line];
    const markup = /^\s*(=+)\s+(.+)/.exec(text);
    if (markup) return { level: markup[1].length, title: plainTitle(markup[2]) };

    if (!/^\s*#heading\s*[(\[]/.test(text)) return;
    // Allow a multiline argument list and nested formatting inside the body.
    const source = lines.slice(line, line + 32).join('\n');
    const call = /^\s*#heading\s*(?:\(([^)]*)\))?\s*/.exec(source);
    if (!call) return;
    const args = call[1] ?? '';
    const level = Number(/\blevel:\s*(\d+)/.exec(args)?.[1] ?? 1);
    const start = call[0].length;
    if (source[start] !== '[') {
        const body = /(?:^|,)\s*(?:body:\s*)?(?:"([^"]+)"|\[([^\]]+)\])/.exec(args);
        if (body) return { level, title: plainTitle(body[1] ?? body[2]) };
        return;
    }
    let depth = 1;
    for (let i = start + 1; i < source.length; i++) {
        if (source[i] === '\\') i++;
        else if (source[i] === '[') depth++;
        else if (source[i] === ']' && --depth === 0) {
            return { level, title: plainTitle(source.slice(start + 1, i)) };
        }
    }
}

// Keep include occurrences separate: one source file may belong to several sections.
export async function outline(root: string, read: (file: string) => Promise<string>,
    resolve: (file: string, path: string) => string | undefined) {
    const tree: Heading[] = [];
    const stack: Heading[] = [];
    const ordered: Heading[] = [];
    const occurrences = new Map<string, Section[][]>();
    const ancestors = new Set<string>();
    let budget = 1000;

    async function visit(file: string, path: string): Promise<void> {
        if (ancestors.has(file) || --budget < 0 || ancestors.size >= 100) return;
        const lines = (await read(file)).split(/\r?\n/);
        const sections: Section[] = [{ line: 0, heading: stack.at(-1) }];
        const copies = occurrences.get(file) ?? [];
        copies.push(sections);
        occurrences.set(file, copies);
        ancestors.add(file);
        let fence = 0;
        let comment = false;
        for (const [line, text] of lines.entries()) {
            const ticks = text.trimStart().match(/^`{3,}/)?.[0].length;
            if (ticks && !comment) {
                fence = ticks >= fence ? (fence ? 0 : ticks) : fence;
                continue;
            }
            if (fence) continue;
            if (comment || text.trimStart().startsWith('/*')) {
                comment = !text.includes('*/');
                continue;
            }
            const include = /^\s*#include\s*(?:\(\s*)?"([^"]+)"/.exec(text);
            if (include) {
                const child = resolve(file, include[1]);
                if (child) await visit(child, path + '/' + line);
                sections.push({ line: line + 1, heading: stack.at(-1) });
                continue;
            }
            const parsed = parseHeading(lines, line);
            if (!parsed?.title) continue;
            const { level, title } = parsed;
            const heading: Heading = { id: path + ':' + line, file, line, level, title, children: [] };
            while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
            (stack.at(-1)?.children ?? tree).push(heading);
            ordered.push(heading);
            sections.push({ line, heading });
            stack.push(heading);
        }
        ancestors.delete(file);
    }

    await visit(root, root);
    function current(file: string, line: number) {
        const matches = occurrences.get(file)?.map(copy => {
            let active: Heading | undefined;
            for (const section of copy) {
                if (section.line > line) break;
                active = section.heading;
            }
            return active;
        });
        return matches?.length === 1 ? matches[0] : undefined;
    }
    return { tree, ordered, current };
}
