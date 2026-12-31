import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import { renderMarkdown } from '../../src/preview/markdown.ts';

test('malformed image paths preserve alt text and subsequent Markdown', () => {
    const html = renderMarkdown(new MarkdownIt(), '![photo](photo%FF.png) **after** ![ok](my%20photo.png)', path => path);
    assert.match(html, /photo <strong>after<\/strong>/);
    assert.match(html, /src="my photo.png"/);
});
