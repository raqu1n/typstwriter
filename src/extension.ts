import type { ExtensionContext } from 'vscode';
import { activateBuilds } from './builds';
import { activateLanguage } from './language';
import { activatePreview } from './preview';

export function activate(context: ExtensionContext): void {
    const builds = activateBuilds(context);
    activatePreview(context, builds.onPdf);
    activateLanguage(context);
}
