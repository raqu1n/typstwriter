import { skipComment } from '../core/comments';
import * as path from 'node:path';

export interface Dependencies {
    includes: string[];
    imports: string[];
    bibliographies: string[];
}

/** Extract literal paths only. Actual compiler reads supplement dynamic dependencies. */
export function dependencies(source: string, file: string, sandbox: string): Dependencies {
    const edges: Dependencies = { includes: [], imports: [], bibliographies: [] };
    const tokens = /\/\/[^\n]*|\/\*|\x60+|\\.|"(?:\\.|[^"\\])*"|#?[(\{]|[)\[\]}]|\bbibliography\s*\(\s*\(|\b(include|import|bibliography)\b\s*(?:\(\s*)?("(?:\\.|[^"\\])*")/g;
    const modes = [false];
    let match: RegExpExecArray | null;
    while ((match = tokens.exec(source))) {
        if (match[0] === '/*') {
            tokens.lastIndex = skipComment(source, tokens.lastIndex);
        } else if (match[0].startsWith('`')) {
            const end = source.indexOf(match[0], tokens.lastIndex);
            if (end === -1) break;
            tokens.lastIndex = end + match[0].length;
        } else if (/^#?[({]$/.test(match[0])) {
            modes.push(match[0].startsWith('#') || Boolean(modes.at(-1)));
        } else if (match[0] === '[') {
            modes.push(false);
        } else if (/^[)}\]]$/.test(match[0])) {
            if (modes.length > 1) modes.pop();
        } else if (!modes.at(-1) && source[match.index - 1] !== '#') {
            continue;
        } else if (match[0].startsWith('bibliography') && !match[2]) {
            // Parse the tuple within the lexer so comments and raw text stay skipped.
            const item = /\s+|,|\/\/[^\n]*|\/\*|"(?:\\.|[^"\\])*"/y;
            item.lastIndex = tokens.lastIndex;
            let part: RegExpExecArray | null;
            while ((part = item.exec(source))) {
                if (part[0] === '/*') item.lastIndex = skipComment(source, item.lastIndex);
                if (part[0].startsWith('"')) append('bibliography', part[0]);
                tokens.lastIndex = item.lastIndex;
            }
        } else if (match[2]) {
            append(match[1], match[2]);
        }
    }

    function append(kind: string, literal: string) {
        let value: string;
        try {
            value = JSON.parse(literal);
        } catch {
            return;
        }
        if (value.startsWith('@')) return;
        const target = value.startsWith('/')
            ? path.resolve(sandbox, value.slice(1))
            : path.resolve(path.dirname(file), value);
        if (kind === 'bibliography') edges.bibliographies.push(target);
        else if (kind === 'include') edges.includes.push(target);
        else edges.imports.push(target);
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
