# Developing Typst Workshop

Use Node.js 22.14 or newer, VS Code 1.100+ and Typst on PATH. The fixture targets Typst 0.15.1. Open a trusted folder with a main Typst file and its chapters.

The local branches share a scaffold. Apply the following feature commits together in a development checkout before running the full extension.

| Branch | Scope |
| --- | --- |
| feat/typst-workshop | Manifest, activation, packaging and fixture |
| feat/project-builds | Root selection, project files and compiler |
| feat/typst-language | Grammar and editor assistance |
| feat/companion-preview | Outline, PDF viewer and Markdown |

Run `npm ci`, then `npm run check` for strict type checking, `npm test` for compiler and bundling smoke checks and `npm run build` for development assets. Use `npm run pack` to create a VSIX. The launch configuration runs the build and opens the fixture in an Extension Development Host.

## Manual acceptance

1. Open chapters/results.typ. Confirm the PDF shows the whole thesis. Run Typst Workshop: Select Root if the folder contains multiple candidate roots.
2. Enter @ and check for intro and lovelace. Undo the edit. Verify highlighting works with other Typst extensions disabled.
3. Save a syntax error. Check Problems, then repair and save. Check the PDF refreshes.
4. Click Measurements in the Explorer outline. Scroll the PDF manually, then type within Measurements. Check the viewer stays put until a section change.
5. Switch to notes.md and edit the list. Return to the chapter and check PDF focus and zoom.
6. Disable autoPreview and autoCompile in settings. Check the manual preview and compile commands.
