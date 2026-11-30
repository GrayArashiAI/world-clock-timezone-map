// Wallpaper Engine を使わずに steamcmd で工坊の既存アイテムを更新するための準備。
// 公開用フォルダーを作り直し、steamcmd に渡す VDF を dist/ に書き出します。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { syncPublish } from "./sync-publish-lib.mjs";
import { buildWorkshopVdf, parseChangeNoteArguments } from "./steam-workshop-lib.mjs";

const developmentRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const publishRoot = resolve(developmentRoot, "..", "world_clock_timezone_map");
const vdfPath = join(developmentRoot, "dist", "steam-workshop.vdf");

const changeNote = parseChangeNoteArguments(
  process.argv.slice(2),
  (path) => readFileSync(resolve(path), "utf8")
);
if (!changeNote.trim()) {
  console.error([
    "更新内容を指定してください。",
    "  npm run steam:prepare -- --changenote \"更新内容\"",
    "  npm run steam:prepare -- --changenote-file changenote.txt"
  ].join("\n"));
  process.exit(1);
}

const project = JSON.parse(await readFile(join(developmentRoot, "project.json"), "utf8"));
const vdf = buildWorkshopVdf({
  publishedFileId: project.workshopid,
  contentFolder: publishRoot,
  changeNote
});

// 公開用フォルダーに前回の project.json が残っていても、開発側の内容をそのまま載せます。
const result = await syncPublish({
  sourceRoot: developmentRoot,
  publishRoot,
  preserveWorkshopMetadata: false
});
await mkdir(dirname(vdfPath), { recursive: true });
await writeFile(vdfPath, vdf, "utf8");

console.log(`Published ${result.files.length} files to ${result.destination}`);
for (const file of result.files) {
  console.log(`  ${file}`);
}
console.log(`\nWrote ${vdfPath}`);
console.log("\nUpload with:");
console.log(`  steamcmd +login <Steam account> +workshop_build_item "${vdfPath}" +quit`);
