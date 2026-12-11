# Popmark — Application Specification

## 1. Overview

**Popmark** is an application with a tray icon and standard menu bar that provides a quick-access Markdown WYSIWYG editor. The primary workflow is:

1. Press a global shortcut → editor window appears
2. Write Markdown content
3. Press "Send to Clipboard" → content is copied to clipboard as Markdown, window disappears
4. Past documents remain accessible via a history list

Popmark is not a file manager or a notes app. It is a fast scratch pad optimized for drafting Markdown and pushing it to the clipboard.

---

## 2. Architecture

| Layer    | Technology      | Responsibility                                         |
|----------|-----------------|--------------------------------------------------------|
| Shell    | Tauri 2.x (Rust)| Menu bar agent, global hotkey, clipboard, file I/O     |
| UI       | React 19 + Vite | Editor window, toolbar, history panel                  |
| Editor   | Lexical (vendored `LexicalMarkdownEditor`) | WYSIWYG Markdown rendering, Prism code highlighting |
| Styling  | Tailwind CSS    | UI layout and theming (dark mode support)              |

---

## 3. App Lifecycle

- By default, the app runs as a standard application: Dock icon is visible, appears in Cmd+Tab, and the standard menu bar is active when the editor window is focused. This is controlled by the `show_dock_icon` setting (default: `true`), which sets the macOS `NSApplicationActivationPolicy` to `Regular`. When `show_dock_icon` is `false`, the policy is set to `Accessory`, hiding the app from the Dock, Cmd+Tab, and the menu bar; the tray icon and global hotkey remain the access points.
- A tray icon also appears in the status bar for quick access.
- The process starts at login (user-configurable via Settings).
- The app never quits unless the user explicitly selects "Quit Popmark" from the tray menu or presses Cmd+Q.
- Clicking the Dock icon when the editor window is hidden shows and focuses the editor window.
- Single instance is enforced by `tauri-plugin-single-instance`, registered before every other plugin so a second process exits as early as possible. On macOS the plugin uses a Unix socket under `/tmp` keyed by the bundle identifier, which also covers launches that bypass LaunchServices deduplication (`open -n`, a copy of the bundle at another path, running the binary directly). The surviving instance shows and focuses the editor window from the plugin callback; because the callback runs off the main thread, the work is dispatched via `run_on_main_thread`.
- The editor window is hidden by default; it appears only when triggered by the global hotkey or tray menu.

---

## 4. Global Hotkey

| Property   | Value                        |
|------------|------------------------------|
| Default    | `⌥M` (Option + M)           |
| Behavior   | Show/raise: open if hidden, bring to front if visible but not focused |
| Registered via | Tauri global shortcut API |
| Configurable | Yes (via Settings)         |

---

## 5. Editor Window

- **Position:** Centered on the active screen at open time.
- **Default size:** 700 × 500 px (resizable).
- **Window style:** Standard window with native title bar. The window can be moved by dragging the title bar. A custom toolbar with action buttons appears below the title bar.
- **Always on top:** The window appears above other windows but does not forcibly stay on top after losing focus (standard window behavior).
- **Keyboard shortcut:** `Esc` hides the editor window (regardless of whether a panel is open).

---

## 6. WYSIWYG Editor (Lexical)

The rich editor is built on the **vendored `LexicalMarkdownEditor` component** (`src/lexical-markdown/`, copied from the sibling [`etude-lexical-markdown`](https://github.com/dayflower/etude-lexical-markdown) project). It is a controlled Markdown component: it takes a `value` (Markdown string) and emits `onChange(markdown)`; Markdown↔Lexical conversion, the custom link/code-block nodes, bare-URL auto-link decoration, blockquote/list/task-list behavior, and Prism-based code highlighting all live inside it. The vendored copy tracks upstream (currently v0.7.2): it exposes an `editorRef` prop for the live `LexicalEditor` (used for clipboard export and focus control) and a headless `markdownToHtml` helper whose custom nodes emit clean semantic HTML. popmark applies a local patch to the vendored copy (commented `popmark patch`): both explicit-link and auto-link opening are routed through the Tauri opener plugin instead of `window.open`. A second patch adds `MARKDOWN_EXPORT_OPTIONS` (`{ punctuation: "cjk-friendly" }`), which every `$convertToMarkdownString` call (the editor's `onChange`, clipboard copy, and file export) passes so that emphasis around CJK punctuation is written as typed instead of with Lexical's default `strict-commonmark` character references (e.g. `**重要。**&#12391;す`).

As of v0.4.0 the component also: opens an explicit link's URL on `cmd`/`ctrl`+click (previously only auto-links and clicks on the focused URL did); toggles a `data-mod-pressed` attribute on the editor root while a `cmd`/`ctrl` modifier is held, which popmark's host CSS keys a pointer cursor off so a hovered link reads as clickable; shows the link destination as a native `title` tooltip while the link is rendered (stripped while focused, where the literal markdown is shown); and clears inline formatting (`code`/`bold`/`italic`/`strikethrough`) when the caret rests on the outer boundary of such a run, so typing there is no longer trapped inside the format.

As of v0.5.0 the component exposes a `linkClickBehavior` prop (`"edit"` | `"open"`, default `"edit"`) that swaps which mouse gesture opens a link's URL vs. edits it, for both explicit and auto-links. With `"edit"` (popmark's default, unchanged behavior) a plain click edits and `cmd`/`ctrl`+click opens; with `"open"` a plain click opens (guarded so a drag or text selection across a link never opens it) and `cmd`/`ctrl`+click edits. The `data-mod-pressed` pointer-cursor hint now tracks whichever gesture is armed for the active mode.

### 6.0 Single Markdown String Architecture

`MarkdownEditor` (`src/editor/MarkdownEditor.tsx`) holds **one `content` Markdown string** as the single source of truth, shared by both editor modes:

- **Rich mode** renders `<LexicalMarkdownEditor value={content} onChange={setContent} editorRef={…} />`.
- **Plain mode** renders a `<textarea>` bound to the same `content`.

Because both modes read and write the same string, **switching modes requires no Markdown conversion** — it is a pure state change. Draft save, export, clipboard, clear, and history load are all plain string operations. The selected mode is persisted in `settings.json` as `editor_mode` and restored on next launch.

### 6.1 Rendering Style

- **Rich mode** (default): **source-visible WYSIWYG** (Obsidian style) — Markdown syntax markers (`#`, `**`, `` ` ``, etc.) remain visible in the editor while visual styling is applied at the same time (font size, weight, color, etc.). The user can edit the raw markers directly, and the styling updates live.

Typography, lists, and inline formats are styled via Tailwind utility classes supplied through the component's `classNames` prop (`src/editor/markdownTheme.ts`); the markdown link, code block, task-list checkbox, horizontal rule, and syntax markers are styled in `src/index.css` against the stable `md-*` hook classes and the library's `data-markdown-*` / `data-focused` attributes.

Inline syntax markers for bold (`**`), italic (`*`), bold+italic (`***`), strikethrough (`~~`), inline code (`` ` ``), and headings (`#`–`######`) are rendered as CSS pseudo-elements (`::before` / `::after`) in a dimmed, slightly smaller style ("markup mode"). This is purely visual: the markers are not part of the DOM text content and do not appear in clipboard output. Visibility is controlled by the `rich_show_syntax_markers` setting: when `true`, the `data-markdown-markup-mode` attribute is set on the editor wrapper element, activating the marker CSS rules; when `false`, the attribute is absent and no markers are shown.
- **Plain text mode**: a plain `<textarea>` displays the raw Markdown source. `spellCheck` is disabled and the rich editor is not mounted.

### 6.2 Supported Markdown Elements

| Element             | Syntax                        |
|---------------------|-------------------------------|
| Heading H1–H6       | `#` … `######`               |
| Bold                | `**text**`                    |
| Italic              | `*text*`                      |
| Bold + Italic       | `***text***`                  |
| Strikethrough       | `~~text~~`                    |
| Inline code         | `` `code` ``                  |
| Code block          | ` ``` ` (fenced, with optional language tag) |
| Blockquote          | `>`                           |
| Unordered list      | `-` or `*`                    |
| Ordered list        | `1.`                          |
| Checkbox list       | `- [ ] task` / `- [x] done`  |
| Horizontal rule     | `---`                         |
| Link                | `[label](url)`                |

Inter-document links (wiki-links, `[[…]]`) are **not supported**.

**List exit behavior:** Pressing Enter on a blank list item exits the list and inserts a regular paragraph.

### 6.3 Toolbar

A minimal toolbar appears at the top of the editor window:

| Button / Control  | Action                        |
|-------------------|-------------------------------|
| History           | Open/close the history panel (leftmost; shows pressed state when panel is open) |
| New               | Auto-save draft to history (if non-empty), clear draft, start new document |
| Export            | Save the current editor content as a `.md` file via a native save dialog (**⌘S**); same behavior as the File menu Export item |
| Rich / Plain      | Dual-button toggle group at the far right: clicking the inactive button switches the editor mode (**⌘⇧R** for Rich, **⌘⇧P** for Plain); clicking the already-active button is a no-op |

Buttons are icon-only (lucide-react icons). The Rich/Plain toggle group uses text labels. Export is also accessible via the File menu (⌘S).

### 6.4 Send to Clipboard Button

A prominent primary-action **split button** sits in the **footer bar at the bottom of the editor pane**. It is a presentational component (`SendToClipboardButton`) that receives `onSend`, `sendShortcut`, `copyAsRichText`, `editorMode`, and `onSetCopyFormat`, decoupled from the editor internals:

- **Layout:** a main button plus a ▾ dropdown (GitHub merge-button style). The dropdown lists **Rich text** / **Markdown** as a radio-style choice with a check on the current format; selecting one calls `onSetCopyFormat(rich)`.
- **Label:** reflects the current format — `Send Rich Text to Clipboard (⌘↵)` or `Send Markdown to Clipboard (⌘↵)`. The shortcut hint is rendered dynamically via `formatHotkey(sendShortcut)`.
- **Style:** `bg-(--popmark-primary) text-white` (the theme's primary accent — see §12.2) split into `rounded-l` (main) and `rounded-r` (dropdown) segments.
- **Behavior:** the main button performs the copy in the current format (copy Markdown, and HTML too when Rich Text) — save to history, clear draft, hide window.
- **Plain mode:** the format is forced to Markdown; the ▾ dropdown is disabled. Switching back to Rich mode restores the previously selected format (the saved `copy_as_rich_text` preference is preserved untouched while in Plain mode).
- The format can also be changed from the **Copy Format** submenu (app menu + tray) and the `⌘⇧M` shortcut; all surfaces stay in sync via `set_copy_format_menu`.

---

## 7. Auto-Save (Draft)

- The editor content is saved to the internal draft store on every change, **debounced at 500 ms**.
- The storage location is the Tauri app data directory:
  ```
  ~/Library/Application Support/popmark/draft.md
  ```
- When the editor window is opened, the saved draft is restored automatically.
- The user is never asked to "save" manually; the draft is always up to date.
- If the draft is empty (just after Send to Clipboard or on first launch), the editor opens blank.

---

## 8. Send to Clipboard

Triggered by the "Send to clipboard" button anchored to the bottom-right of the editor pane (keyboard shortcut: configurable via `send_shortcut` setting, default `⌘Return`).

**Steps executed in order:**

1. Read the current Markdown from the live editor (`$convertToMarkdownString`). If the copy format is **Rich Text** (`copy_as_rich_text` true and Rich mode), generate clean semantic HTML from that Markdown via the vendored editor's headless `markdownToHtml` helper (`src/lexical-markdown/markdownToHtml.ts`, called with `POPMARK_FEATURES`). It spins up a headless Lexical editor with the editor's own nodes, whose `exportDOM` emits semantic HTML — so links/code/lists export as proper `<a>` / `<pre>` / `<ul>` rather than the live editor's source-visible Markdown markers.
2. Write the Markdown text to the system clipboard. If the format is Rich Text, write both HTML and plain Markdown via `write_html(html, fallback_text)` so that apps supporting rich paste receive formatted content.
3. Save the document to history with the current timestamp (skipped if the content is empty or whitespace-only).
4. Clear `draft.md` (reset to empty).
5. Hide the editor window.
6. If `notify_on_copy` is `true` in settings, send an OS notification via `tauri-plugin-notification` with title "Popmark" and body "Copied to clipboard". This is best-effort: the call is fire-and-forget (errors ignored). macOS will prompt the user for notification permission on first use; notifications are silenced during Focus / Do Not Disturb.

After this action, the next time the editor is opened it shows a blank document.

---

## 9. History

### 9.1 Access

The history panel is accessible via the "History" toolbar button. It opens as a **sidebar panel** within the editor window (sliding in from the left).

### 9.2 Display

- Entries are listed in **reverse-chronological order** (most recent first).
- Each entry shows:
  - Timestamp (e.g., `2024-03-14 09:41`)
  - First non-empty line of the document (used as a title preview, truncated at ~60 characters)

### 9.3 Interactions

| Action | Result |
|--------|--------|
| Click entry | Load the document into the editor as the new draft |
| Load with non-empty draft | Show a confirmation dialog before replacing |
| Hover entry | Reveals a trash icon on the right side of the entry |
| First trash icon click | Icon turns red (pending-delete state) |
| Second trash icon click | Entry is deleted from index.json and disk; panel updates immediately |
| Click outside panel (while pending) | Pending-delete state is cancelled |
| View > Clear History… | Confirmation dialog; on confirm, all entries are deleted and index.json is reset |


### 9.4 Storage

Each history entry is stored as an individual Markdown file:

```
~/Library/Application Support/popmark/history/<ISO8601-timestamp>.md
```

Example: `history/2024-03-14T09-41-00.md`

A companion index file (`history/index.json`) maintains the ordered list and metadata (timestamp, title preview) for fast rendering without reading each file.

---

## 10. Export

- Opens a native save dialog (via Tauri dialog API).
- Default filename: first line of the document (sanitized) + `.md`.
- Saves the current editor content as a plain Markdown file.
- Does **not** clear the draft or add to history.

---

## 11. Tray Icon

A small icon in the status bar provides a dropdown menu for quick access:

| Item               | Action                                     |
|--------------------|--------------------------------------------|
| Show Editor        | Show/focus the editor window               |
| History…           | Show the editor window with history open   |
| Settings…          | Open settings panel                        |
| —                  | Separator                                  |
| Copy Format ▶      | Submenu to select the copy format          |
| — Rich text        | Set copy format to Rich Text (checkmark = active; disabled in Plain mode) |
| — Markdown         | Set copy format to Markdown (checkmark = active) |
| —                  | Separator                                  |
| Quit Popmark       | Terminate the app                          |

---

## 11a. System Menu Bar

The standard menu bar is active when the editor window is focused. It provides:

**Popmark menu**

| Item           | Shortcut | Action                        |
|----------------|----------|-------------------------------|
| About Popmark  |          | Show the About dialog         |
| —              |          | Separator                     |
| Settings…      | ⌘,       | Open settings panel           |
| —              |          | Separator                     |
| Quit Popmark   | ⌘Q       | Terminate the app             |

**File menu**

| Item                        | Shortcut | Action                        |
|-----------------------------|----------|-------------------------------|
| New Document                | ⌘N       | Auto-save draft to history (if non-empty), clear draft, start new |
| —                           |          | Separator                     |
| Export…                     | ⌘S       | Save current content as `.md` via save dialog |
| Show History Folder in Finder |          | Open the history directory in Finder / system file manager |
| —                           |          | Separator                     |
| Send to Clipboard           | (configurable, default ⌘↵) | Copy to clipboard, save to history, clear draft, hide window |
| Copy Format ▶               |          | Submenu to select the copy format                  |
| — Rich text                 | ⌘⇧M      | Set copy format to Rich Text (checkmark = active; disabled in Plain mode) |
| — Markdown                  |          | Set copy format to Markdown (checkmark = active; disabled in Plain mode) |

`⌘⇧M` toggles between Rich Text and Markdown (only effective in Rich mode; Plain mode is forced to Markdown).

**View menu**

| Item                | Shortcut | Action                                              |
|---------------------|----------|-----------------------------------------------------|
| History             | ⌘H       | Toggle the history panel (checkmark reflects state) |
| Editor Mode ▶       |          | Submenu to select the active editor mode            |
| — Rich text         | ⌘⇧R      | Switch to Rich WYSIWYG mode (checkmark = active)    |
| — Plain text        | ⌘⇧P      | Switch to Plain text mode (checkmark = active)      |
| —                   |          | Separator                                           |
| Clear History…      |          | Delete all history entries (confirmation required)  |

**Edit menu**

| Item         | Shortcut    | Action           |
|--------------|-------------|------------------|
| Undo                  | ⌘Z       | Undo last edit                                                  |
| Redo                  | ⌘⇧Z      | Redo last edit                                                  |
| —                     |           | Separator                                                       |
| Cut                   | ⌘X       | Cut selection                                                   |
| Copy                  | ⌘C       | Copy selection                                                  |
| Paste                 | ⌘V       | Paste                                                           |
| Paste and Match Style | ⌥⇧⌘V    | Paste clipboard content as plain text (strip formatting)        |
| Paste from Markdown   |           | Parse clipboard content as Markdown and insert with formatting  |
| Select All            | ⌘A       | Select all text                                                 |
| Clear All             | ⌘⇧⌫      | Clear all editor content immediately (undoable; no history save) |
| —                     |           | Separator                                                       |
| Recall Last           | ⌘R       | Load the most recent history entry into the editor              |

**Window menu**

| Item              | Shortcut | Action                                          |
|-------------------|----------|-------------------------------------------------|
| Minimize          | ⌘M       | Minimize the editor window                      |
| Zoom              |          | Toggle window zoom                              |
| Enter Full Screen | ⌃⌘F      | Expand the editor window to fill the screen     |
| —                 |          | Separator                                       |
| Move to Center    |          | Center the editor window on the active screen   |
| —                 |          | Separator                                       |
| Bring All to Front|          | Bring all Popmark windows to the front          |

**Help menu**

| Item          | Shortcut | Action                        |
|---------------|----------|-------------------------------|
| Popmark Help  | ⌘?       | Open help documentation       |

---

## 12. Settings

Accessible via menu bar > Settings… or tray > Settings….

Settings opens as a **standalone OS-level window** (label: `settings`, 360×580, always-on-top). The window is created hidden at app startup and shown/hidden on demand (`show_settings_window` / `hide_settings_window`). This eliminates focus-management complexity and global-shortcut interference that existed with the former in-window modal approach.

After the user saves, the backend emits a `settings-changed` event to the main window so it can update font settings and other preferences without requiring a reload.

| Setting              | Default            | Description                           |
|----------------------|--------------------|---------------------------------------|
| Global hotkey        | `⌥M`              | Key combination to toggle the editor  |
| Send to Clipboard shortcut | `⌘↵` (`super+enter`) | Key combination to trigger "Send to Clipboard" from inside the editor. Captured via the Settings UI; stored as `send_shortcut` in `settings.json`. This is a window-local shortcut (not a system-level global shortcut). |
| Launch at login      | Off                | Register as a login item              |
| Editor mode          | `rich`             | `rich` = source-visible WYSIWYG; `plain` = raw Markdown textarea |
| Max history entries  | 0 (unlimited)      | Maximum number of history entries to retain; oldest are auto-deleted when a new entry exceeds the limit |
| Notify on copy       | On                 | When enabled, an OS notification is sent after "Send to Clipboard". Stored as `notify_on_copy` in `settings.json`. |
| Show syntax markers  | On                 | When enabled (Rich mode only), displays Markdown syntax markers as CSS pseudo-elements. Applies the `.show-syntax-markers` class to the `ContentEditable`. Stored as `rich_show_syntax_markers` in `settings.json`. Defaults to `true` when absent. |
| Syntax highlight     | On                 | When enabled (Rich mode only), Prism tokenizes fenced code blocks and the `.token.*` color rules in `src/index.css` colorize them (light/dark variants via the `.dark` class — see §12.2). When disabled, the `prismLanguages` prop is withheld so code blocks render as plain monospace text with no token spans. Stored as `rich_syntax_highlight` in `settings.json`. Defaults to `true` when absent. |
| Show Dock icon       | On                 | When enabled, sets macOS activation policy to `Regular` (Dock + Cmd+Tab + menu bar). When disabled, sets policy to `Accessory` (hidden from Dock, Cmd+Tab, and menu bar; tray and global hotkey remain). Stored as `show_dock_icon` in `settings.json`. Defaults to `true` when absent. Applied at startup and immediately on save. |
| Rich mode font family | null (browser default) | Custom `font-family` applied to the Rich mode `ContentEditable` via inline style |
| Rich mode font size  | null (default)     | Custom `font-size` (px) applied to the Rich mode `ContentEditable` via inline style |
| Plain mode font family | null (browser default) | Custom `font-family` applied to the Plain mode `<textarea>` via inline style |
| Plain mode font size | null (default)     | Custom `font-size` (px) applied to the Plain mode `<textarea>` via inline style |
| Theme                | `auto`             | `auto` (follow OS `prefers-color-scheme`), `light`, `dark`, or `color`. Stored as `theme` in `settings.json`. See §12.2 for the rendering architecture. |
| Color preset          | null (falls back to `red`) | Preset id for Color theme (`red`/`orange`/`yellow`/`green`/`blue`/`purple`/`slate`, in that display order). Stored as `color_preset` in `settings.json`. Ignored unless `theme` is `color`. |
| Color scope           | `chrome`            | `chrome` (tint the toolbar / Settings header — the true "title bar" — only) or `window` (also wash the editing area, footer, and Settings body with a light tint of the preset). Stored as `color_scope` in `settings.json`. Ignored unless `theme` is `color`. |

The copy format preference (`copy_as_rich_text`) is **not** part of the Settings UI. It is still persisted in `settings.json` but is managed from the "Send to Clipboard" split button, the Copy Format menus, and `⌘⇧M` (via `save_copy_as_rich_text`). Like `editor_mode`, `save_settings` preserves the on-disk value so saving the Settings panel never clobbers the chosen format.

### 12.1 settings.json Schema

```json
{
  "hotkey": "alt+m",
  "launch_at_login": false,
  "editor_mode": "rich",
  "copy_as_rich_text": false,
  "max_history_entries": null,
  "rich_font_family": null,
  "rich_font_size": null,
  "plain_font_family": null,
  "plain_font_size": null,
  "send_shortcut": "super+enter",
  "notify_on_copy": true,
  "rich_show_syntax_markers": true,
  "rich_syntax_highlight": true,
  "show_dock_icon": true,
  "theme": "auto",
  "color_preset": null,
  "color_scope": "chrome"
}
```

All font fields are optional (`#[serde(default)]`) and absent keys deserialize as `None` for backwards compatibility. `send_shortcut` defaults to `"super+enter"` when absent (`#[serde(default = "default_send_shortcut")]`). `notify_on_copy` defaults to `true` when absent (`#[serde(default = "default_notify_on_copy")]`). `rich_show_syntax_markers` defaults to `true` when absent (`#[serde(default = "default_rich_show_syntax_markers")]`). `rich_syntax_highlight` defaults to `true` when absent (`#[serde(default = "default_rich_syntax_highlight")]`). `show_dock_icon` defaults to `true` when absent (`#[serde(default = "default_show_dock_icon")]`). `theme` defaults to `"auto"` when absent (`#[serde(default = "default_theme")]`). `color_preset` defaults to `None` when absent (`#[serde(default)]`) and is resolved to the first entry of `THEME_PRESETS` (`red`) by the frontend when unset or unrecognized. `color_scope` defaults to `"chrome"` when absent (`#[serde(default = "default_color_scope")]`).

### 12.2 Theming Architecture

Tailwind's `dark:` variant is switched from its default OS-media-query resolution to a class-based one via `@custom-variant dark (&:where(.dark, .dark *));` in `src/index.css`. All `dark:` utilities across the app, and the hand-written dark-mode rules for Markdown rendering (link/code/code-block/Prism tokens/hr/task-checkbox, also in `src/index.css`), now activate off an ancestor `.dark` class rather than `prefers-color-scheme` directly. This axis (Light/Dark/Auto) is entirely separate from the Color theme below — Color mode never touches the `dark` class.

- `src/utils/theme.ts` — `THEME_PRESETS` (curated preset list; each entry has a vivid `swatchColor` plus soft `accent`/`accentBorder`/`surfaceTint` shades) and the pure `applyTheme(theme, colorPreset, colorScope, osDark)` function. It sets `document.documentElement`'s `dark` class (Light/Dark/Auto axis only), `data-theme-mode`, `data-color-scope`, and four CSS custom properties: `--popmark-accent` / `--popmark-accent-border` (toolbar/header tint), `--popmark-surface-tint` (editing-area/footer wash in `window` scope), and `--popmark-primary` (buttons/checkboxes accent, see below). No IPC, no React — safe to call both from settings load and from live UI previews.
- `src/hooks/useTheme.ts` — loads `theme`/`color_preset`/`color_scope` via `get_settings`, tracks `matchMedia("(prefers-color-scheme: dark)")` for `auto`, re-syncs on the `settings-changed` and `settings-window-shown` events, and calls `applyTheme` on change. A pure side-effect hook (returns `void`) — call once per window root (`App.tsx`, `SettingsApp.tsx`).
- Color theme styling is driven entirely by CSS attribute selectors reacting to `data-theme-mode`/`data-color-scope` on `<html>` — no React props or inline styles are threaded through components for it. `.popmark-toolbar` / `.popmark-settings-header` (the true "title bar", independent of scope) get `var(--popmark-accent)`; `.popmark-surface` / `.popmark-settings-root` (the editing area, the footer, and the Settings body — i.e. everything *except* the title bar) get `var(--popmark-surface-tint)` only in `window` scope. Because these surfaces are intentionally soft/light, they need no text-color changes — normal light-mode text/link/code colors stay legible.
- **Primary UI accent** (`--popmark-primary`, defined in `src/index.css`): defaults to the app's original blue; when Color theme is active, `applyTheme` overrides it to the active preset's `swatchColor`. Buttons (Settings "Save", the "Send to Clipboard" split button) and checkboxes (`CheckboxSetting`, `FontSettings`' fallback checkbox, the Markdown task-checkbox) reference it via Tailwind's `bg-(--popmark-primary)` / `accent-(--popmark-primary)` arbitrary-property syntax instead of hardcoded `blue-*` classes. Hover/active/divider shades (`--popmark-primary-hover`, `--popmark-primary-active`, `--popmark-primary-divider`) are derived from it live via `color-mix()`, so no per-preset hover values are needed. Markdown link colors and the hotkey-capture highlight intentionally stay the fixed blue — only interactive "primary action" controls follow the theme.
- `src/components/ThemeSettings.tsx` calls `applyTheme` directly on every draft-state change for instant live preview in the Settings window, independent of the persisted-value round trip; Cancel/Esc reverts by re-calling `applyTheme` with the last-saved values.

---

## 13. Data Storage Layout

```
~/Library/Application Support/popmark/
├── draft.md               ← Current unsaved draft (empty after Send to Clipboard)
├── settings.json          ← User preferences (hotkey, launch-at-login, etc.)
└── history/
    ├── index.json         ← Ordered metadata list (timestamp, title preview)
    ├── 2024-03-14T09-41-00.md
    ├── 2024-03-14T10-05-32.md
    └── …
```

All files are managed by the Tauri backend (Rust). The frontend never accesses the file system directly; it communicates with the backend via Tauri commands (IPC).

---

## 14. Key Technical Decisions

### Tauri IPC Commands (Rust ↔ React)

| Command                  | Direction       | Description                                  |
|--------------------------|-----------------|----------------------------------------------|
| `get_draft`              | Rust → React    | Load current draft content on window open    |
| `save_draft`             | React → Rust    | Persist draft (debounced auto-save)          |
| `copy_to_clipboard`      | React → Rust    | Copy to clipboard (plain Markdown + optional HTML when the Rich Text format is selected), save history, clear draft |
| `read_clipboard_text`    | React → Rust    | Read plain text from clipboard (used by Paste and Match Style) |
| `list_history`           | Rust → React    | Return history index entries                 |
| `get_history_entry`      | Rust → React    | Return content of a specific history file    |
| `export_file`            | React → Rust    | Open save dialog and write file              |
| `get_settings`           | Rust → React    | Return current settings                      |
| `save_settings`          | React → Rust    | Persist settings changes; emits `settings-changed` event to the main window |
| `new_document`           | React → Rust    | Auto-save current draft to history (if non-empty), then clear draft |
| `save_editor_mode`       | React → Rust    | Persist the selected editor mode (`rich` or `plain`) to settings.json |
| `save_copy_as_rich_text` | React → Rust    | Persist the copy format preference (`copy_as_rich_text`) to settings.json |
| `set_editor_mode_menu`   | React → Rust    | Sync the View > Editor Mode submenu checkmarks to the current mode |
| `set_copy_format_menu`   | React → Rust    | Sync the Copy Format submenu (app menu + tray) checkmarks and enabled state; Plain mode forces Markdown and disables the items |
| `show_settings_window`   | React → Rust    | Show the settings window and unregister the global shortcut |
| `hide_settings_window`   | React → Rust    | Hide the settings window and re-register the global shortcut |
| `set_hotkey_capture_active` | React → Rust | Unregister (active=true) or re-register (active=false) the global shortcut during hotkey capture |
| `delete_history_entry`   | React → Rust    | Remove a single history entry from index.json and delete its `.md` file |
| `clear_history`          | React → Rust    | Delete all history `.md` files and reset index.json to an empty array |

### Lexical Markdown Serialization

- Use `@lexical/markdown` (`$convertToMarkdownString`) for clipboard output and history storage.
- Use `$convertFromMarkdownString` to load history entries back into the editor.
- Draft is stored as raw Markdown and parsed on load.

### Global Shortcut

- Registered via `tauri-plugin-global-shortcut`.
- Re-registered automatically when the user changes the hotkey in Settings.

---

## 15. Out of Scope

The following features are explicitly **not** included in this version:

- Inter-document links (`[[wiki-links]]`)
- Multiple simultaneous windows
- Full-text search across history
- Tags or categories for history entries
- Sync / cloud backup


The following are deferred to a future version:

- Drag-and-drop reordering of list items in the editor
- Shift+Arrow keys to move selected nodes (list items, paragraphs) up or down
