# TypstWriter

![TypstWriter logo](assets/icon.png)

TypstWriter helps you write multi-file Typst documents in VS Code. 
It builds the root document, displays the PDF alongside your source, and keeps headings and references within reach.

![A Typst chapter beside its PDF preview with the document outline](assets/screenshots/editor-preview.png)

## Requirements

- Typst in PATH


## Writing

- Open your project folder and a Typst file. The extension detects the root and opens its PDF beside the editor. If several roots are possible, select one when prompted or run **TypstWriter: Select Root**.
- Save a source file to rebuild the document. Errors and warnings appear in Problems and the **TypstWriter** output channel.
- Use **Typst Outline** to navigate headings across chapters. The PDF follows the current heading when a matching bookmark is available.
- Search and zoom using the PDF toolbar.
- Type `@` for bibliography keys and document labels. Typst highlighting and heading folding help while editing.
- Paste a supported image to save it in the configured directory and insert a figure with an editable caption.

![Citation and cross-reference suggestions while editing a chapter](assets/screenshots/reference-completion.png)

## Project settings

Configure these in workspace settings. Paths are relative to the workspace folder unless described otherwise.

| Setting | Default | Purpose |
| --- | --- | --- |
| `typstWorkshop.rootFile` | Empty | Root Typst file relative to the workspace folder. |
| `typstWorkshop.executable` | `typst` | Typst executable on the extension host. |
| `typstWorkshop.imageDirectory` | `images` | Directory for pasted images, relative to the root file's folder and inside the project. |
| `typstWorkshop.fontPaths` | `[]` | Additional font directories. Select a font in Typst with `#set text(font: "Font Name")`. |
| `typstWorkshop.inputs` | `{}` | Key-value inputs passed to Typst. |
| `typstWorkshop.extraArgs` | `[]` | Additional compiler options, one token per item. |
| `typstWorkshop.outputDirectory` | Empty | Output folder. The default is the root file's folder. |
| `typstWorkshop.autoCompile` | `true` | Recompile when project inputs change. |
| `typstWorkshop.autoPreview` | `true` | Open the PDF preview automatically. |
| `typstWorkshop.followHeadings` | `true` | Follow section changes in the PDF. |

For example, add custom font and image directories to `.vscode/settings.json`.

```json
{
  "typstWorkshop.fontPaths": ["fonts"],
  "typstWorkshop.imageDirectory": "images"
}
```

Use **TypstWriter: List Fonts** to inspect the fonts available to the configured compiler. Other commands include **Compile Root**, **Restart Build**, **Clear Root**, **Show Preview**, and **Show Document Outline**.

The extension supports local file workspaces. Heading navigation depends on PDF bookmarks, and PDF search uses text extracted from the PDF. For development and packaging instructions, see [DEVELOPMENT.md](DEVELOPMENT.md).
