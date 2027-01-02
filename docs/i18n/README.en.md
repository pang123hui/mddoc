# MdDoc 0.5.2

> [简体中文](../../README.md) | **English** | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

**A calm, offline, zero-install single-file portable Markdown & engineering document studio for Windows x64** (powered by **Rust / Tauri 2** and **CodeMirror 6** — `6.85 MiB` single EXE, `3.70 MiB` portable ZIP, zero external DLLs).
Single-pane Instant Rendering, Markdown Source View, lossless raw code editing, and offline multi-format export work seamlessly together—all documents, images, and WebView2 profile data stay local with zero telemetry, cloud storage, or remote CDNs.

| Milestone | `0.3.50` (Electron + Vditor) | `0.4.0` (Electron + CM6) | **`0.5.2` (Rust / Tauri 2 + CM6)** |
| :--- | ---: | ---: | ---: |
| **Portable Distribution** | ZIP ~146 MiB / Unpacked ~350 MiB | ZIP 137.88 MiB | **ZIP 3.70 MiB / Single EXE 6.85 MiB (39×–51× smaller)** |
| **`100 KiB` Edit + Flush** | 396.3 ms | 2.7 ms | **4.1 ms (96.7× faster)** |
| **`1 MiB` Edit + Flush** | 3,836.1 ms (fallback to Source) | 5.8 ms | **11.8 ms (325× faster, direct Live Preview)** |
| **`1 MiB` Editor DOM Nodes** | 188,184 | 979 | **247 (−99.87%)** |

![MdDoc Light Workspace: Instant Rendering, Outline, Callout Blocks and Compact Tables](../assets/screenshots/editor-light.png)

---

## Feature & Interface Tour

### 1. Light Workspace: Single-Pane Instant Rendering & Outline
- **Write & read in one pane**: Supports headings, task lists, fenced code blocks, blockquotes, compact content-sampled tables, and `:::callout` blocks (double-click to edit raw directive syntax).
- **Comfortable reading controls**: Persistent outline (with quick keyword/level filtering and `Ctrl+Shift+O` jump-to-heading) and recent files sidebar (supports drag-resizing down to 180 px with double-click reset, persisted sidebar visibility, one-click recent list clearing, and auto-removal of missing paths), collapsible header bar for extra reading room, **14–26 px font scaling**, and **Wide / Reading page width** toggle persisted across sessions.
- **Line-by-line change gutter**: A subtle green bar tracks saved baseline alignment, highlighting modified or inserted lines in red until undone or saved.

### 2. Dark Theme, Engineering Diagrams & Math
![MdDoc Dark Theme: Offline Mermaid Flowchart, KaTeX Math, Code Highlighting and Change Gutter](../assets/screenshots/editor-dark.png)

- **100% offline rendering & vector zoom**: Bundles KaTeX (`.woff2` fonts embedded) and lazy-loads Mermaid 13 on demand (warm-paper light & dark-green themes, with a **25%–300% vector zoom viewer** on hover for both top-level and `:::callout` diagrams)—ordinary documents start fast without eager diagram bundle initialization.
- **Flicker-reduced theme startup**: Window creation matches light/dark background color directly before first paint.

### 3. Source Mode & Capacity-Guarded Find / Replace
![MdDoc Source View: Document Find Highlights and Capacity-Safe Replace](../assets/screenshots/source-search.png)

- **Instant mode switching (`Ctrl+/`)**: Shares bounded incremental undo/redo history across Rich and Source modes while preserving `BOM` and `LF`/`CRLF` line endings on unchanged saves.
- **Large-document viewport virtualization**: Powered by CodeMirror 6 viewport virtualization, 1 MiB+ documents open directly in Instant Rendering with millisecond editing latency; the status bar shows Source/Raw line & column with `Ctrl+G` Go-to-Line; Find & Replace (`Ctrl+F` / `Ctrl+Alt+F`) supports selection seeding, optional regex search & capture-group replace, and validates UTF-8 encoding, per-file, and total session capacity budgets before modifying text.

### 4. Lossless Raw Text & Code Editing: `.txt` / `.c` / `.h` / `.json`
![MdDoc C Raw Text Mode: In-Editor Viewport Syntax Highlighting and Read-Only Preview](../assets/screenshots/code-preview.png)

- **Byte-faithful raw channel & viewport syntax colors**: Opens `.txt`, `.c`, `.h`, and `.json` as strict UTF-8 without Markdown re-serialization, with lightweight viewport-only syntax highlighting for `.c` / `.h` / `.json`; mixed line endings or standalone CR open safely as read-only.
- **On-demand syntax preview & JSON check**: `.c` / `.h` / `.json` provide a disposable read-only syntax-highlight preview (rendered strictly as text nodes, never executed); `.json` runs non-blocking syntax checks in a 2-second timeout Worker with one-click error location jump.

---

## Feature Summary

| Category | Capabilities & Verified Boundaries |
| :--- | :--- |
| **Writing & Layout** | CodeMirror 6 single-pane Instant Rendering & Source View, `[TOC]`, content-weighted compact tables shared with export, `:::callout` directives (with embedded Mermaid & math), 1 MiB+ direct Instant Rendering |
| **Multi-Tab & Recovery** | Up to 20 tabs in a single shared editor (12 MiB per document, 48 MiB open total); middle-click to close tabs, mouse-wheel horizontal tab scrolling, "Close Other Tabs", tab context menu (close / copy path / show in Explorer), drag-and-drop open, Windows second-instance window reuse, async debounced crash draft recovery with close-time flush |
| **Images & File Watch** | Save-first local image paste/drop archived as PNG in `<doc>.assets` (24 MiB max per image); "Copy Document and Images..." portable bundle; parent-folder watch for clean auto-reload or conflict prompt |
| **Offline Export** | **HTML** (dynamic escaped `<title>`, inlines local images & needed fonts), **PDF** (optional landscape & page numbers), **PNG** (16,000 px height cap), and editable **Word (`.docx`)** (`:::callout` blocks, proportional table columns, task checkboxes, safe external links & East Asian default font); *Note: Word export keeps math and Mermaid as source text* |
| **Privacy & Security** | Sandboxed renderer with context isolation and Node disabled; strict Mermaid mode, DOMPurify sanitization, symlink/traversal rejection on local links & images, confirmation prompt before external HTTP(S) links |
| **Footprint & Runtime** | `0.5.x` runs on a single-file **Rust + Tauri 2** portable EXE (6.85 MiB, ZIP 3.70 MiB, zero sibling DLLs, portable `data/webview2` profile using Windows Edge WebView2 Runtime; total WebView2 process-tree private memory remains in the ~341 MiB multi-process class—see [PERFORMANCE.md](../../PERFORMANCE.md)) |

> Scope Note: MdDoc targets Windows x64 offline portability and data safety; it does not aim for full Typora feature parity.

---

## Getting Started

### Option 1: Run the Portable Release (No Node.js Required)
1. Download `MdDoc-0.5.2-Windows-x64.zip` from [GitHub Releases](https://github.com/pang123hui/mddoc/releases/latest) and extract it into a writable local directory (requires Windows Edge WebView2 Runtime; for environments without WebView2, build the self-contained fallback via `npm run pack:electron`).
2. Double-click `MdDoc.exe` (`MdDoc.exe` is a standalone single-file executable with zero external DLLs).
3. Settings, WebView2 profile (`data/webview2`), recent paths, and unsaved recovery drafts live in the unencrypted sibling `data/` directory—back it up before upgrading. Binaries are unsigned; verify source if Windows SmartScreen prompts.

### Option 2: Build Locally from Source (Windows x64)
Requires [Node.js 24 LTS x64](https://nodejs.org/) (minimum Node.js ≥ 22.12.0, npm ≥ 10), official [Rust stable MSVC toolchain](https://rustup.rs/), and Git:

```powershell
git clone --depth 1 https://github.com/pang123hui/mddoc.git
cd mddoc

# Close any running MdDoc instance, then run one-click install + verify + pack
.\build-update.bat --no-pause
```

Or run step-by-step:

```powershell
npm ci --registry=https://registry.npmjs.org
npm run verify
npm run pack
```

---

## Keyboard Shortcuts

| Shortcut | Action | Shortcut | Action |
| :--- | :--- | :--- | :--- |
| `Ctrl + N` | New document | `Ctrl + F` | Find in source |
| `Ctrl + O` | Open local file | `Ctrl + Alt + F` | Replace (Source mode) |
| `Ctrl + S` | Save | `Ctrl + Shift + P` | Command Palette |
| `Ctrl + Shift + S` | Save As | `Ctrl + /` | Toggle Rich / Source mode |
| `Ctrl + P` | Export PDF | `F8` / `F11` | Focus mode / Fullscreen |
| `Ctrl + Tab` / `Shift+Tab` | Next / Previous tab | `Ctrl + Alt + O` | Switch open tab |
| `Ctrl + W` | Close current tab | `Ctrl + Click` (link) | Open workspace-relative MD/HTML or external URL |
| `Ctrl + Alt + B` | Show / hide sidebar | `Ctrl + Alt + H` | Collapse / expand header bar |
| `Ctrl + Shift + O` | Jump to heading | `Ctrl + G` | Go to line (Source / Raw) |

---

## Documentation & License

- Release history: [CHANGELOG.md](../../CHANGELOG.md)
- Cross-machine build handoff: [HANDOFF.md](../../HANDOFF.md) (archive: [HANDOFF_HISTORY.md](../archive/HANDOFF_HISTORY.md))
- Performance methodology & benchmarks: [PERFORMANCE.md](../../PERFORMANCE.md) (archive: [PERFORMANCE_HISTORY.md](../archive/PERFORMANCE_HISTORY.md))
- Verification reports & boundaries: [VALIDATION.md](../../VALIDATION.md) (archive: [VALIDATION_HISTORY.md](../archive/VALIDATION_HISTORY.md))
- Original code and docs are licensed under **MIT** ([LICENSE](../../LICENSE)); bundled components retain their respective notices ([THIRD-PARTY-NOTICES.txt](../../THIRD-PARTY-NOTICES.txt)).
