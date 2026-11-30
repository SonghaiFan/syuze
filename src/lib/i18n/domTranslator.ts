import { translate, type Locale } from "./index";

const ATTRS = ["title", "aria-label", "placeholder"];
// User-authored content is never translated, only the product's own chrome.
const SKIP = "[contenteditable],.item-body,.item-title,.rich-text,.document-title,.chapter-section,.story-reference,.document-source-text,.document-source-title,pre";

// Product-generated placeholders that live inside canvas items; everything else there is the user's own words.
const SYSTEM_TEXT = new Set(["Note reference", "Voice reference", "Photo reference", "Original note", "Voice note", "Untitled", "Waiting to sync", "Audio unavailable"]);

/**
 * Translates the vendored Spatial canvas chrome (menus, hints, dialogs, table labels) in place.
 * The canvas builds its DOM from fixed English/Chinese strings, so the catalog is applied by exact
 * text or {pattern}, observing later renders instead of patching generated files.
 */
export function attachTranslator(root: HTMLElement, initial: Locale) {
  let locale = initial;
  let busy = false;

  const text = (node: Text) => {
    const value = node.data, trimmed = value.trim();
    if (!trimmed || (node.parentElement?.closest(SKIP) && !SYSTEM_TEXT.has(trimmed) && !SYSTEM_TEXT.has(translate("en", trimmed)))) return;
    const next = translate(locale, trimmed);
    if (next !== trimmed) node.data = value.replace(trimmed, next);
  };
  const attrs = (el: Element) => {
    for (const name of ATTRS) {
      const value = el.getAttribute(name);
      if (!value) continue;
      const next = translate(locale, value);
      if (next !== value) el.setAttribute(name, next);
    }
  };
  const scan = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) return text(node as Text);
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    attrs(el);
    for (const child of Array.from(el.childNodes)) scan(child);
  };
  const run = (fn: () => void) => { busy = true; try { fn(); } finally { busy = false; } };

  const observer = new MutationObserver(records => {
    if (busy) return;
    run(() => {
      for (const record of records) {
        if (record.type === "childList") record.addedNodes.forEach(scan);
        else if (record.type === "characterData") text(record.target as Text);
        else attrs(record.target as Element);
      }
    });
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  run(() => scan(root));

  return {
    setLocale(next: Locale) { locale = next; run(() => scan(root)); },
    destroy() { observer.disconnect(); },
  };
}
