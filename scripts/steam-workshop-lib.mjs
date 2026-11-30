// Wallpaper Engine の Steam アプリ ID。
export const WALLPAPER_ENGINE_APP_ID = "431960";

// steamcmd の workshop_build_item は VDF に書いた項目だけを更新します。
// タイトル、説明文、タグ、プレビュー画像、公開範囲は工坊ページ側の値を保つため書きません。
function quoteVdf(value, label) {
  const text = String(value);
  if (text.includes("\"")) {
    throw new Error(`${label} must not contain double quotes`);
  }
  // steamcmd がエスケープを解釈しても、しなくても同じパスになるよう円記号は二重にします。
  return `"${text.replace(/\\/g, "\\\\")}"`;
}

export function buildWorkshopVdf({ appId = WALLPAPER_ENGINE_APP_ID, publishedFileId, contentFolder, changeNote }) {
  if (!/^\d+$/.test(String(publishedFileId || ""))) {
    throw new Error("A numeric Workshop item ID is required to update an existing item");
  }
  if (!contentFolder) {
    throw new Error("Content folder is required");
  }
  const note = typeof changeNote === "string" ? changeNote.trim() : "";
  if (!note) {
    throw new Error("Change note is required");
  }

  const fields = [
    ["appid", appId],
    ["publishedfileid", publishedFileId],
    ["contentfolder", contentFolder],
    ["changenote", note]
  ];
  return [
    "\"workshopitem\"",
    "{",
    ...fields.map(([key, value]) => `\t"${key}"\t\t${quoteVdf(value, key)}`),
    "}",
    ""
  ].join("\n");
}

export function parseChangeNoteArguments(argv, readText) {
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--changenote" || argument === "-m") {
      return argv[index + 1] ?? "";
    }
    if (argument === "--changenote-file") {
      return readText(argv[index + 1] ?? "");
    }
  }
  return "";
}
