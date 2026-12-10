import type { MarkdownExportOptions } from "@lexical/markdown";

// Lexical node `type` strings. These are persisted in serialized editor state,
// so the string values must stay stable for backward compatibility even though
// they happen to look like the legacy CSS class names.
export const NODE_TYPES = {
  LINK: "markdown-link",
  LINK_URL: "markdown-link-url",
  LINK_LABEL: "markdown-link-label",
  AUTO_LINK: "markdown-auto-link",
  CODE_BLOCK: "markdown-code-block",
  CODE_FENCE: "markdown-code-fence",
} as const;

// Update tags attached via `editor.update()`. OnChangePlugin inspects these to
// decide whether to re-export markdown, so the string values must stay stable.
export const UPDATE_TAGS = {
  CONTROLLED: "lexical-markdown:controlled",
  INITIAL: "lexical-markdown:initial",
} as const;

// Stable `data-*` attribute hooks the editor always emits. Behavioral code
// (focus tracking, click delegation) and host CSS target these instead of class
// names, so visual styling can be left entirely to the `classNames` prop.
// `FOCUSED` and `MOD_PRESSED` are state markers toggled at runtime; the rest are
// structural markers set in each node's `createDOM`.
export const DATA_ATTR = {
  LINK: "data-markdown-link",
  LINK_URL: "data-markdown-link-url",
  LINK_LABEL: "data-markdown-link-label",
  AUTO_LINK: "data-markdown-auto-link",
  CODE_BLOCK: "data-markdown-code-block",
  CODE_FENCE: "data-markdown-code-fence",
  FOCUSED: "data-focused",
  // Toggled on the root while a cmd/ctrl modifier is held, mirroring the
  // cmd/ctrl+click that opens an auto-linked URL. Host CSS keys a pointer cursor
  // off this so a hovered URL signals it is clickable only while the modifier is
  // down.
  MOD_PRESSED: "data-mod-pressed",
} as const;

// popmark patch: options for every `$convertToMarkdownString` call. Lexical
// 0.54 exports emphasis with `'strict-commonmark'` punctuation by default,
// which writes a character reference after a CJK marker that ends in
// punctuation (`**重要。**&#12391;す`). popmark targets CJK-friendly readers
// and shows the markdown to the user, so write CJK text as typed.
export const MARKDOWN_EXPORT_OPTIONS = {
  punctuation: "cjk-friendly",
} as const satisfies MarkdownExportOptions;
