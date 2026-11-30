// Scopes the vendored Spatial canvas stylesheets under `.spatial` so they cannot
// leak into the rest of the app. Run: node scripts/scope-spatial-css.mjs
import { readFileSync, writeFileSync } from "node:fs";
import postcss from "postcss";

const BODY_STATE = /^\.(dark|in-folder|stack-open|has-selection|preview-active)\b/;

function scope(selector) {
  return postcss.list.comma(selector)
    .map((raw) => {
      const s = raw.trim();
      if (!s) return s;
      if (s === ":root" || s === "html" || s === "body") return ".spatial";
      if (s.startsWith("body")) return `.spatial${s.slice(4)}`;
      if (s.startsWith(":root")) return `.spatial${s.slice(5)}`;
      if (BODY_STATE.test(s)) return `.spatial${s}`;
      return `.spatial ${s}`;
    })
    .join(", ");
}

const out = [];
for (const file of ["mdx-lite.css", "style.css", "text-editor.css"]) {
  const root = postcss.parse(readFileSync(new URL(`../src/spatial/${file}`, import.meta.url), "utf8"));
  root.walkAtRules("font-face", (rule) => rule.remove()); // commercial font is not redistributed
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/.test(rule.parent.name)) return;
    rule.selector = scope(rule.selector);
  });
  root.walkDecls("font-family", (decl) => {
    decl.value = decl.value.replace(/Unica,?\s*/g, "");
  });
  out.push(`/* ${file} (vendored from the Spatial learning canvas, scoped) */\n${root.toString()}`);
}
writeFileSync(new URL("../src/spatial/spatial.css", import.meta.url), out.join("\n\n"));
console.log("wrote src/spatial/spatial.css");
