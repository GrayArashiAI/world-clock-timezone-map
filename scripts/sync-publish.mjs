import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { publishLayout, syncPublish } from "./sync-publish-lib.mjs";

const developmentRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const result = await syncPublish({
  sourceRoot: developmentRoot,
  publishRoot: publishLayout(developmentRoot).contentRoot
});

console.log(`Published ${result.files.length} files to ${result.destination}`);
