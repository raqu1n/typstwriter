import * as vscode from 'vscode';
import { outline } from '../navigation/outline';

export function registerFolding(context: vscode.ExtensionContext) {
    context.subscriptions.push(vscode.languages.registerFoldingRangeProvider('typst', {
        async provideFoldingRanges(document, _context, token) {
            const lines = document.getText().split(/\r?\n/);
            const model = await outline(document.fileName, async () => document.getText(), () => undefined);
            if (token.isCancellationRequested) return [];
            const ranges: vscode.FoldingRange[] = [];
            const headings = model.ordered;
            for (let i = 0; i < headings.length; i++) {
                const heading = headings[i];
                let end = lines.length - 1;
                for (let j = i + 1; j < headings.length; j++) {
                    if (headings[j].level <= heading.level) {
                        end = headings[j].line - 1;
                        break;
                    }
                }
                if (end > heading.line) ranges.push(new vscode.FoldingRange(heading.line, end, vscode.FoldingRangeKind.Region));
            }
            return ranges;
        }
    }));
}
