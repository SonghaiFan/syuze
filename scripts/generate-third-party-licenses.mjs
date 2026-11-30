import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { resolve, relative, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
const sections = [
  "Third-party dependency licenses\n\nGenerated from package-lock.json and installed package notices.\nThird-party copyright holders retain their rights. Optional dependencies for\nother platforms may not be installed; consult their distributions before\nredistributing those artifacts. Runtime/build dependencies are not relicensed\nunder this project's MIT license.\n",
];
const noticeFiles = folder => readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
  const path = join(folder, entry.name);
  if (entry.isFile() && /^(licen[cs]e|copying|copyright|notice)([.\-_]|$)/i.test(entry.name)) return [path];
  if (entry.isDirectory() && /^licen[cs]es$/i.test(entry.name)) {
    const walk = directory => readdirSync(directory, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(directory, e.name)) : e.isFile() ? [join(directory, e.name)] : []);
    return walk(path);
  }
  return [];
});
for (const [path, entry] of Object.entries(lock.packages).sort(([a], [b]) => a.localeCompare(b))) {
  if (!path || !path.includes("node_modules/")) continue;
  const folder = resolve(root, path);
  if (!folder.startsWith(resolve(root, "node_modules") + "/")) throw new Error(`Unexpected dependency path: ${path}`);
  sections.push(`\n\n## ${path} @ ${entry.version ?? "local"}\nDeclared license: ${entry.license ?? "See package distribution"}\n`);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    sections.push("Not installed on this platform. Preserve the package's own notices when distributing it.\n");
    continue;
  }
  const files = noticeFiles(folder);
  if (!files.length) sections.push("No standalone license text found; consult the package distribution.\n");
  for (const file of files) sections.push(`\n--- ${relative(folder, file)} ---\n${readFileSync(file, "utf8").trim()}\n`);
}
const vendored = join(root, "src/spatial/vendor/THIRD_PARTY_LICENSES.txt");
if (existsSync(vendored)) sections.push("\n\n## Vendored editor components\n" + readFileSync(vendored, "utf8"));
writeFileSync(join(root, "THIRD_PARTY_LICENSES.txt"), sections.join(""));
console.log("Updated THIRD_PARTY_LICENSES.txt from the installed dependency tree.");
