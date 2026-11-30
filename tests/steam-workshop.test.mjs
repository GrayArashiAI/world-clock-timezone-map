import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  WALLPAPER_ENGINE_APP_ID,
  buildWorkshopVdf,
  parseChangeNoteArguments
} from "../scripts/steam-workshop-lib.mjs";

const project = JSON.parse(readFileSync(new URL("../project.json", import.meta.url), "utf8"));

test("workshop VDF updates only the content of the existing item", () => {
  const vdf = buildWorkshopVdf({
    publishedFileId: project.workshopid,
    contentFolder: "D:\\Github\\world_clock_timezone_map",
    changeNote: "  [b]新增[/b] 显示我的城市\nShow my city toggle  "
  });

  assert.equal(WALLPAPER_ENGINE_APP_ID, "431960");
  assert.equal(vdf, [
    "\"workshopitem\"",
    "{",
    "\t\"appid\"\t\t\"431960\"",
    "\t\"publishedfileid\"\t\t\"3747734053\"",
    "\t\"contentfolder\"\t\t\"D:\\\\Github\\\\world_clock_timezone_map\"",
    "\t\"changenote\"\t\t\"[b]新增[/b] 显示我的城市\nShow my city toggle\"",
    "}",
    ""
  ].join("\n"));
  // 工坊ページで管理している項目を steamcmd が上書きしないこと。
  for (const key of ["title", "description", "previewfile", "visibility", "tags"]) {
    assert.doesNotMatch(vdf, new RegExp(`"${key}"`), key);
  }
});

test("workshop VDF refuses inputs that would create a new item or break quoting", () => {
  const base = { publishedFileId: "3747734053", contentFolder: "D:\\publish", changeNote: "note" };

  assert.throws(() => buildWorkshopVdf({ ...base, publishedFileId: "" }), /Workshop item ID/);
  assert.throws(() => buildWorkshopVdf({ ...base, publishedFileId: "0x1" }), /Workshop item ID/);
  assert.throws(() => buildWorkshopVdf({ ...base, changeNote: "   " }), /Change note/);
  assert.throws(() => buildWorkshopVdf({ ...base, changeNote: "say \"hi\"" }), /double quotes/);
  assert.throws(() => buildWorkshopVdf({ ...base, contentFolder: "" }), /Content folder/);
});

test("change notes come from an inline argument or a file", () => {
  const readText = (path) => `file:${path}`;

  assert.equal(parseChangeNoteArguments(["--changenote", "inline"], readText), "inline");
  assert.equal(parseChangeNoteArguments(["-m", "short"], readText), "short");
  assert.equal(parseChangeNoteArguments(["--changenote-file", "note.txt"], readText), "file:note.txt");
  assert.equal(parseChangeNoteArguments([], readText), "");
});
