import fs from "node:fs";
import path from "node:path";
import {deflateRawSync} from "node:zlib";
import {spawnSync} from "node:child_process";

import {fileURLToPath} from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const checked = spawnSync(process.execPath, [path.join(root, "scripts/check.js")], {stdio: "inherit"});
if (checked.status !== 0) process.exit(checked.status ?? 1);
const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
const files = [];
function walk(relative) {
  for (const entry of fs.readdirSync(path.join(root, relative), {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
    const filename = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) walk(filename); else files.push(filename);
  }
}
for (const name of ["ASENNUS.txt", "README.md", "TESTAUS.txt", "package.json"]) files.push(name);
for (const directory of ["extension", "demo", "scripts", "tests"]) walk(directory);

const table = Array.from({length: 256}, (_, i) => {
  let value = i;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value >>> 0;
});
function crc32(data) {
  let value = 0xffffffff;
  for (const byte of data) value = table[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}
const parts = [];
const central = [];
let offset = 0;
// Fixed timestamps make rebuilding identical sources produce the same bytes.
const dosDate = (2026 - 1980) << 9 | 10 << 5 | 8;
for (const filename of files) {
  const data = fs.readFileSync(path.join(root, filename));
  const name = Buffer.from(`nappis-afk/${filename}`, "utf8");
  const compressed = deflateRawSync(data, {level: 9});
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x800, 6);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(dosDate, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const directory = Buffer.alloc(46);
  directory.writeUInt32LE(0x02014b50, 0);
  directory.writeUInt16LE(20, 4);
  directory.writeUInt16LE(20, 6);
  directory.writeUInt16LE(0x800, 8);
  directory.writeUInt16LE(8, 10);
  directory.writeUInt16LE(dosDate, 14);
  directory.writeUInt32LE(crc, 16);
  directory.writeUInt32LE(compressed.length, 20);
  directory.writeUInt32LE(data.length, 24);
  directory.writeUInt16LE(name.length, 28);
  directory.writeUInt32LE(offset, 42);
  central.push(directory, name);
  parts.push(local, name, compressed);
  offset += local.length + name.length + compressed.length;
}
const directorySize = central.reduce((sum, buffer) => sum + buffer.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(directorySize, 12);
end.writeUInt32LE(offset, 16);
const output = path.join(root, "dist", `nappis-afk-${version}.zip`);
fs.mkdirSync(path.dirname(output), {recursive: true});
const temporary = `${output}.tmp`;
fs.writeFileSync(temporary, Buffer.concat([...parts, ...central, end]));
fs.renameSync(temporary, output);
console.log(`Packaged ${files.length} files: ${output}`);
