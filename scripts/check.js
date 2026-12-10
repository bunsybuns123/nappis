import fs from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "extension/manifest.json"), "utf8"));
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.minimum_chrome_version, "118");
assert.ok(!manifest.host_permissions, "No permanent host access is needed.");
assert.ok(manifest.permissions.includes("power"), "Long automatic sessions need the wake lock.");
assert.equal(manifest.version, JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version);
for (const file of [manifest.background.service_worker, manifest.action.default_popup, ...Object.values(manifest.icons)]) {
  assert.ok(fs.existsSync(path.join(root, "extension", file)), file);
}
function walk(directory) {
  return fs.readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
for (const file of walk(root)) {
  if (file.endsWith(".js")) {
    const result = spawnSync(process.execPath, ["--check", file], {stdio: "inherit"});
    if (result.error) throw result.error;
    assert.equal(result.status, 0, file);
  }
  if (/\.(js|css|html|md|json)$/.test(file)) {
    assert.ok(!fs.readFileSync(file, "utf8").includes(String.fromCodePoint(0x2014)), `Unexpected em dash: ${file}`);
  }
}
const html = fs.readFileSync(path.join(root, "extension/popup.html"), "utf8");
assert.ok(!/<script[^>]*>[^<]*\S[^<]*<\/script>/i.test(html), "No inline JavaScript in the extension popup.");
console.log("JavaScript syntax, manifest, assets and UI text checks passed.");
