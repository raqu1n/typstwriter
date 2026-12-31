# Working on Typst Workshop

Keep the root `PLAN.md` local and untracked. Consult it when available before changing architecture or feature boundaries. The repository is in the planning and scaffolding stage. Add verified setup, build, type-check, lint, test and packaging commands here as tooling lands. Record supported VS Code, Typst and language provider versions when selected.

## Ownership and parallel work

- State your workstream and owned paths before editing. Keep changes scoped to that workstream and preserve other contributors’ work.
- Coordinate changes to shared contracts, extension registration, the manifest and lockfile with the integration owner.
- Keep shared types in `src/core/` and platform bindings in `src/adapters/`.
- Keep the bundled Typst grammar in `syntaxes/`. Record provenance and required notices for any reused assets or code.
- Put isolated tests in `test/unit/`, host and compiler checks in `test/integration/`, and sample projects in `test/fixtures/`. Remove directory placeholders when real files arrive.

## Implementation and verification

- Use strict TypeScript. Keep VS Code imports out of core. Use URI identities, typed contracts, revision checks and explicit disposal.
- Treat workspace configuration and webview messages as untrusted. Respect Workspace Trust before invoking tools.
- Keep highlighting available without a language server. Follow headings and subheadings only when the section changes or the user requests navigation.
- Add a fixture for cross-file regressions. Run affected checks and report results and gaps.

## Git

Always use short Conventional Commits. Write an imperative subject such as `feat: bundle Typst highlighting` or `docs: clarify root selection`. Keep each commit focused. Review the staged diff and include only intended files.

Use a dedicated branch for each task. Match the branch prefix to the commit type, e.g. `feat/outline`, `fix/root-selection` or `chore/tooling`. Keep merges and pushes under user control.

See DEVELOPMENT.md for tool versions, branch dependencies, build commands and manual acceptance checks.
