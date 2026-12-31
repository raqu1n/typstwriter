import MarkdownIt from 'markdown-it';

export function renderMarkdown(renderer: MarkdownIt, text: string, resolveImage: (path: string) => string) {
    renderer.renderer.rules.image = (tokens, idx, options, _env, self) => {
        const token = tokens[idx];
        const src = token.attrGet('src') ?? '';
        if (!/^[\w+-]+:|^[/\\]/.test(src)) {
            let decoded: string;
            try {
                decoded = decodeURI(src);
            } catch (error) {
                if (error instanceof URIError) return renderer.utils.escapeHtml(token.content);
                throw error;
            }
                token.attrSet('src', resolveImage(decoded));
        }
        return self.renderToken(tokens, idx, options);
    };
    return renderer.render(text);
}
