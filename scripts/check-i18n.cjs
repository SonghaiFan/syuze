const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(relative, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", relative), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", compiled)(name => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    throw new Error(`Unexpected dependency: ${name}`);
  }, module, module.exports);
  return module.exports;
}

const catalog = load("src/lib/i18n/catalog.ts");
const { translate } = load("src/lib/i18n/index.ts", { "./catalog": catalog });

// Exact, interpolated and pattern lookups in both directions.
assert.equal(translate("zh", "Open board"), "打开画板");
assert.equal(translate("en", "Open board"), "Open board");
assert.equal(translate("zh", "Revision {n} · {source} · Adopted", { n: 2, source: "human" }), "版本 2 · human · 已采纳");
assert.equal(translate("zh", "{n} items"), "{n} 项");
assert.equal(translate("zh", "3 items"), "3 项");
assert.equal(translate("zh", "Chapter 4"), "第 4 章");
assert.equal(translate("zh", "Chapter overview"), "Chapter overview", "{n} only matches digits");
assert.equal(translate("en", "撤销"), "Undo");
assert.equal(translate("en", "MEMORIES · 待整理"), "MEMORIES · PENDING");
// Numbered and joined labels translate their catalog parts only.
assert.equal(translate("zh", "3. Trials"), "3. 考验");
assert.equal(translate("zh", "陈远舟 · Trials"), "陈远舟 · 考验");
assert.equal(translate("en", "陈远舟 · 平凡世界"), "陈远舟 · Ordinary World");
// Unknown text, such as the user's own words, is returned untouched.
assert.equal(translate("zh", "My grandfather's workshop"), "My grandfather's workshop");

// Every translation keeps the placeholders of its English source.
const names = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join();
for (const [key, value] of Object.entries(catalog.zh)) assert.equal(names(value), names(key), `Placeholders differ: ${key}`);
// Duplicate keys silently overwrite each other; the source must not contain any.
const source = fs.readFileSync(path.join(__dirname, "../src/lib/i18n/catalog.ts"), "utf8");
const keys = [...source.slice(source.indexOf("export const zh")).matchAll(/"((?:[^"\\]|\\.)+)":\s*"/g)].map(m => m[1]);
const dupes = keys.filter((k, i) => keys.indexOf(k) !== i);
assert.deepEqual(dupes, [], `Duplicate catalog keys: ${dupes.join(" | ")}`);
console.log(`PASS: i18n catalog (${Object.keys(catalog.zh).length} entries), patterns, round-trips.`);
