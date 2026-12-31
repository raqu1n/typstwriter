export function skipComment(source: string, start: number): number {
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
