import { skipComment } from '../core/comments';
export interface Reference {
    key: string;
    kind: 'heading' | 'label' | 'citation';
    title: string;
}

export function visibleMarkup(text: string): string {
    // Keep offsets and line breaks intact so ranges apply to the original buffer.
    const tokens = /\\[^\n]|(?<!:)\/\/[^\n]*|\/\*|(`+)[\s\S]*?(?:\1|$)|"(?:\\.|[^"\\])*(?:"|$)/g;
    const parts: string[] = [];
    let offset = 0;
    for (let match; (match = tokens.exec(text));) {
        if (match[0] === '/*') tokens.lastIndex = skipComment(text, match.index);
        parts.push(text.slice(offset, match.index), text.slice(match.index, tokens.lastIndex).replace(/[^\n]/g, ' '));
        offset = tokens.lastIndex;
    }
    return parts.join('') + text.slice(offset);
}

export function labels(text: string): Reference[] {
    const markup = visibleMarkup(text);
    const entries: Reference[] = [];
    for (const match of markup.matchAll(/<([\p{L}\p{M}\p{N}_.:-]+)>/gu)) {
        const start = match.index;
        const line = markup.slice(markup.lastIndexOf('\n', start) + 1, start);
        if (/(?:cite|ref)\(\s*$/.test(line)) {
            continue;
        }
        const title = /^\s*=+\s+(.+?)\s*$/.exec(line)?.[1];
        entries.push({ key: match[1], kind: title ? 'heading' : 'label', title: title ?? '' });
    }
    return entries;
}

export function citations(text: string): Reference[] {
    const entries: Reference[] = [];
    const headers = text.matchAll(/^[ \t]*@([\w-]+)\s*[{(]\s*([^\s,{}()]+)\s*,/gm);
    let previous: Reference | undefined;
    let offset = 0;
    function readFields(end: number) {
        if (!previous) {
            return;
        }
        const fields = text.slice(offset, end);
        const get = (name: string) => {
            const field = new RegExp(String.raw`(?:^|,)\s*${name}\s*=\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)"|(\d+))`, 'i').exec(fields);
            return field?.slice(1).find(Boolean)?.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
        };
        previous.title = [get('author'), get('year') ?? get('date'), get('title')].filter(Boolean).join(' · ');
    }
    for (const match of headers) {
        readFields(match.index);
        previous = undefined;
        if (!/^(comment|preamble|string)$/i.test(match[1])) {
            previous = { key: match[2], kind: 'citation', title: '' };
            entries.push(previous);
            offset = match.index + match[0].length;
        }
    }
    readFields(text.length);
    return entries;
}

export function referenceContext(prefix: string) {
    const match = /(?:^|[^\p{L}\p{N}_])(?:@|#?(cite|ref)\(\s*<)([\p{L}\p{M}\p{N}_.:-]*)$/u.exec(prefix);
    if (!match) {
        return undefined;
    }
    return { command: match[1], fragment: match[2] };
}
