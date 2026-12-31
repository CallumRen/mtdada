import { readFile, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function packageDirectories(root) {
  const packages = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    let manifest;
    try {
      manifest = JSON.parse(await readFile(join(root, entry.name, "manifest.json"), "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    if (entry.name !== manifest.id) throw new Error("plugin directory must match manifest id: " + entry.name);
    packages.push(entry.name);
  }
  return packages.sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log((await packageDirectories(dirname(fileURLToPath(import.meta.url)))).join("\n"));
}
