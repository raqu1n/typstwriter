import { registerImageInsertion } from './images';
import { registerReviewNotes } from './review';
import type { ExtensionContext } from 'vscode';
import { activateBuilds } from './builds';
import { registerFolding } from './language/folding';
import { activateLanguage } from './language';
import { activatePreview } from './preview';

export function activate(context: ExtensionContext): void {
    const builds = activateBuilds(context);
    activatePreview(context, builds.onPdf);
    activateLanguage(context);
    registerFolding(context);
    registerReviewNotes(context);
    registerImageInsertion(context);
}
