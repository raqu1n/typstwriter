import * as path from 'node:path';

export interface Dependencies {
    includes: string[];
    imports: string[];
    bibliographies: string[];
}

function skipComment(source: string, start: number): number {
    let depth = 1;
    let offset = start + 2;
    while (depth && offset < source.length) {
        if (source.startsWith('/*', offset)) {
            depth++;
            offset += 2;
        } else if (source.startsWith('*/', offset)) {
            depth--;
            offset += 2;
        } else {
            offset++;
        }
    }
    return offset;
}

/** Extract literal paths only. Actual compiler reads supplement dynamic dependencies. */
export function dependencies(source: string, file: string, sandbox: string): Dependencies {
    const edges: Dependencies = { includes: [], imports: [], bibliographies: [] };
    const tokens = /\/\/[^\n]*|\/\*|\x60+|\\.|"(?:\\.|[^"\\])*"|\b(include|import|bibliography)\b\s*(?:\(\s*)?("(?:\\.|[^"\\])*")/g;
    let match: RegExpExecArray | null;
    while ((match = tokens.exec(source))) {
        if (match[0] === '/*') {
            tokens.lastIndex = skipComment(source, tokens.lastIndex);
        } else if (match[0].startsWith('`')) {
            const end = source.indexOf(match[0], tokens.lastIndex);
            if (end === -1) break;
            tokens.lastIndex = end + match[0].length;
        } else if (match[2]) {
            let value: string;
            try {
                value = JSON.parse(match[2]);
            } catch {
                continue;
            }
            if (value.startsWith('@')) continue;
            const target = value.startsWith('/')
                ? path.resolve(sandbox, value.slice(1))
                : path.resolve(path.dirname(file), value);
            if (match[1] === 'bibliography') edges.bibliographies.push(target);
            else if (match[1] === 'include') edges.includes.push(target);
            else edges.imports.push(target);
        }
    }
    // Typst accepts a tuple of bibliography paths as well as a single string.
    for (const list of source.matchAll(/#bibliography\s*\(\s*\(([^)]*)\)/g)) {
        for (const match of list[1].matchAll(/"([^"]+\.bib)"/gi)) {
            const value = match[1];
            edges.bibliographies.push(value.startsWith('/')
                ? path.resolve(sandbox, value.slice(1))
                : path.resolve(path.dirname(file), value));
        }
    }
    return edges;
}

export type Graph = Map<string, Dependencies>;

export function entries(graph: Graph, source: string): string[] {
    const parents = new Map<string, Set<string>>();
    for (const [file, edges] of graph) {
        for (const child of [...edges.includes, ...edges.imports]) {
            const owners = parents.get(child) ?? new Set<string>();
            owners.add(file);
            parents.set(child, owners);
        }
    }

    const roots: string[] = [];
    const visited = new Set<string>();
    const pending = [source];
    while (pending.length) {
        const file = pending.pop()!;
        if (visited.has(file)) continue;
        visited.add(file);
        const owners = parents.get(file);
        if (!owners) roots.push(file);
        else pending.push(...owners);
    }
    return roots.sort();
}

export function filesForRoot(graph: Graph, root: string): Set<string> {
    const files = new Set<string>();
    const pending = [root];
    while (pending.length) {
        const file = pending.pop()!;
        if (files.has(file)) continue;
        files.add(file);
        const edges = graph.get(file);
        if (edges) pending.push(...edges.includes, ...edges.imports, ...edges.bibliographies);
    }
    return files;
}
