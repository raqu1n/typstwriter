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
            const include = text.match(/^\s*#include\s+"([^"]+)"/);
            if (include) {
                const child = resolve(file, include[1]);
                if (child) await visit(child, path + '/' + line);
                sections.push({ line: line + 1, heading: stack.at(-1) });
                continue;
            }
            const match = text.match(/^\s*(=+)\s+(.+)/);
            if (!match) continue;
            const level = match[1].length;
            const title = match[2].replace(/\s+\/\/.*$/, '').replace(/\s*<[^<>]+>\s*$/, '').trim();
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
