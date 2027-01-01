# Developing TypstWriter

The extension uses strict TypeScript and runs in a VS Code extension host. The PDF viewer runs in a webview and uses the bundled PDF.js worker.

## Prerequisites

- Node.js 22.14 or newer and npm.
- Typst on PATH for integration tests

Open a trusted local workspace. Set `typstWorkshop.executable` if VS Code cannot find Typst.

## Setup and checks

Run these commands from the repository root.

```sh
npm ci
npm run check
npm test
npm run build
npm run pack
```

`check` runs the TypeScript compiler without emitting files. `test` runs the unit and integration suites, including a real Typst compile. `build` type-checks and bundles the extension and viewer into `dist/`. `pack` builds and creates a VSIX in the repository root. Packaging uses EXTENSION.md as the extension details page. README.md is the repository overview.

The VSIX filename contains the version in `package.json`. Install a local build with `code --install-extension ./typstwriter-<version>.vsix --force`, then reload the editor window.

## Debugging

Open the repository in VS Code and run **Launch TypstWriter** from Run and Debug. The launch configuration builds the extension and opens `test/fixtures/thesis` in an Extension Development Host. The **TypstWriter** output channel contains compiler output.

For manual verification, open `chapters/results.typ` in the fixture and check that the root PDF opens. Check `@intro` and `@lovelace` completion, introduce and repair a syntax error, and select **Measurements** in Typst Outline. Test PDF search and zoom, then paste an image and check the resulting figure and saved path. Disable automatic compilation and preview to verify the manual commands. Use an isolated headless display for host tests when available.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `src/extension.ts` | Extension activation and service registration. |
| `src/projects/` | Root selection and project dependency discovery. |
| `src/builds/` | Compilation, build scheduling, and diagnostics. |
| `src/language/` and `syntaxes/` | Completions, editor assistance, folding, and TextMate grammar. |
| `src/images/` | Image paste and figure insertion. |
| `src/navigation/` and `src/preview/` | Heading hierarchy, Explorer tree, and preview coordination. |
| `src/viewer/` | PDF webview rendering and controls. |
| `test/unit/`, `test/integration/`, `test/fixtures/` | Focused tests, compiler checks, and sample project. |

Run affected checks before proposing changes. Use short Conventional Commits and follow [AGENTS.md](AGENTS.md) for branch and collaboration conventions.
