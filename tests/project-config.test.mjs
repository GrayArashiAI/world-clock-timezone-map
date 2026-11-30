import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import languageDefinitions, { LANGUAGE_ORDER } from "../data/languages.mjs";

const require = createRequire(import.meta.url);
const cityPresetData = require("../src/city-presets.js");
const {
  TERMINATOR_PIXEL_LEVEL_DEFAULT,
  TERMINATOR_PIXEL_LEVEL_MAX,
  TERMINATOR_PIXEL_LEVEL_SMOOTH
} = require("../src/wallpaper-core.js");
const project = JSON.parse(readFileSync(new URL("../project.json", import.meta.url), "utf8"));
const cityPresetSource = readFileSync(new URL("../src/city-presets.js", import.meta.url), "utf8");
const mainSource = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const properties = project.general.properties;
const workshopUrl = "https://steamcommunity.com/sharedfiles/filedetails/?id=3747734053";
// 文書に書く IANA の版は生成データの版に合わせます。tzdb を上げたら README と工坊説明も直す前提です。
const ianaVersion = readFileSync(new URL("../data/iana/version.txt", import.meta.url), "utf8").trim();
const ianaUrl = `https://data.iana.org/time-zones/tzdb-${ianaVersion}/zone.tab`;
const readmeUrls = [
  new URL("../README.md", import.meta.url),
  ...["zh-Hant", "en", "ja", "ko", "es", "ru", "pt", "de", "fr"].map(
    (language) => new URL(`../docs/readme/README.${language}.md`, import.meta.url)
  )
];
const workshopDescriptionUrls = ["zh-Hans", "zh-Hant", "en", "ja", "ko", "es", "ru", "pt", "de", "fr"].map(
  (language) => new URL(`../docs/workshop/description.${language}.txt`, import.meta.url)
);

test("Wallpaper Engine settings expose the supported city and display controls", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6].map((index) => properties[`cityslot${index}`].value),
    ["los_angeles", "new_york", "london", "shanghai", "tokyo", "sydney"]
  );
  assert.equal(Object.hasOwn(properties, "cityslot7"), false);
  assert.equal(properties.customcities.value, "");
  assert.deepEqual(properties.labelsize.options.map((option) => option.value), ["small", "medium", "large"]);
  assert.deepEqual(properties.maplayout.options.map((option) => option.value), ["atlantic", "pacific"]);
  assert.deepEqual(properties.hourformat.options.map((option) => option.value), ["24", "12"]);
  assert.equal(properties.showseconds.type, "bool");
  assert.equal(properties.showterminator.type, "bool");
  // 現在地は既定で表示し、隠したときは関連する入力欄も設定画面から消します。
  assert.deepEqual(
    (({ type, value }) => ({ type, value }))(properties.showcurrentcity),
    { type: "bool", value: true }
  );
  for (const key of ["currentcitytimezone", "currentcityname", "currentcitycoords"]) {
    assert.equal(properties[key].condition, "showcurrentcity.value", key);
    assert.equal(properties[key].order > properties.showcurrentcity.order, true, key);
  }
  assert.equal(properties.terminatorpixelsize.condition, "showterminator.value");
  assert.match(mainSource, /showCurrentCity:\s*true/);
  // 晨昏線の粒度は整数の目盛りで、既定はブラウザー側の初期値と揃えます。
  assert.deepEqual(
    (({ type, min, max, step, value }) => ({ type, min, max, step, value }))(properties.terminatorpixelsize),
    {
      type: "slider",
      min: TERMINATOR_PIXEL_LEVEL_SMOOTH,
      max: TERMINATOR_PIXEL_LEVEL_MAX,
      step: 1,
      value: TERMINATOR_PIXEL_LEVEL_DEFAULT
    }
  );
});

// project.json の文言は data/languages.mjs から生成されます。片方だけ直しても
// 気づけるよう、定義側の訳文がすべて生成物へ届いているかを見張ります。
test("every label in the language definitions reaches the generated project", () => {
  for (const language of LANGUAGE_ORDER) {
    const definition = languageDefinitions[language];
    const labels = Object.values(definition.ui);

    assert.equal(labels.length > 0, true, language);
    for (const locale of definition.wallpaperLocales) {
      const generated = Object.values(project.general.localization[locale]);
      for (const label of labels) {
        // 都市スロットだけは "額外城市 1" のように番号が付きます。
        const reached = generated.some((text) => text === label || text.startsWith(`${label} `));
        assert.equal(reached, true, `${locale}: ${label}`);
      }
    }
  }
});

test("every settings label is translated into all published languages", () => {
  // ui_browse_properties_* は Wallpaper Engine 側が翻訳を持つ組み込み文言なので数えません。
  const labelKeys = Object.values(properties)
    .map((property) => property.text)
    .filter((text) => typeof text === "string" && text.startsWith("ui_") && !text.startsWith("ui_browse_properties_"));

  assert.equal(labelKeys.includes("ui_terminator_pixel_size"), true);
  for (const language of LANGUAGE_ORDER) {
    for (const locale of languageDefinitions[language].wallpaperLocales) {
      const localization = project.general.localization[locale];
      for (const key of labelKeys) {
        assert.equal(typeof localization[key] === "string" && localization[key].length > 0, true, `${locale}:${key}`);
      }
    }
  }
});

test("browser defaults and rendering performance contracts stay aligned", () => {
  const projectDefaults = [1, 2, 3, 4, 5, 6]
    .map((index) => properties[`cityslot${index}`].value);
  const sourceMatch = mainSource.match(/slots:\s*\[([^\]]+)\]/);

  assert.notEqual(sourceMatch, null);
  assert.deepEqual(
    Array.from(sourceMatch[1].matchAll(/"([^"]+)"/g), (match) => match[1]),
    projectDefaults
  );
  assert.equal(mainSource.includes("setInterval"), false);
  assert.match(mainSource, /const staticCanvas\s*=\s*document\.createElement\("canvas"\)/);
  assert.match(mainSource, /const terminatorCanvas\s*=\s*document\.createElement\("canvas"\)/);
  assert.match(mainSource, /core\.terminatorSolarFactors\(grid, sun\)/);
  assert.match(mainSource, /document\.documentElement\.clientWidth/);
  // 一番細かい粒度ではセルが画素数だけ並ぶので、色文字列の作り直しと
  // 1 セルずつの描画命令を避ける組み立てを崩さないよう固定します。
  assert.match(mainSource, /core\.normalizeTerminatorPixelLevel\(/);
  assert.match(mainSource, /core\.terminatorPaintKey\(/);
  assert.match(mainSource, /core\.writeTerminatorPixels\(/);
  assert.match(mainSource, /terminatorStyles\.set\(/);
  assert.doesNotMatch(mainSource, /fillStyle\s*=\s*`rgba/);
});

test("browser loads the global label planner before the wallpaper runtime", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const layoutIndex = html.indexOf("src/label-layout.js");
  const runtimeIndex = html.indexOf("src/main.js");

  assert.equal(layoutIndex >= 0, true);
  assert.equal(layoutIndex < runtimeIndex, true);
  assert.match(html, /<svg[^>]+id="connectorLayer"/);
  assert.match(mainSource, /getBoundingClientRect\(\)/);
  assert.match(mainSource, /planLabelLayout\(/);
  assert.doesNotMatch(mainSource, /renderedLabels\s*<\s*80|chooseLabelPlacement\(/);
  assert.match(styles, /#connectorLayer/);
  assert.match(styles, /\.city-connector/);
});

test("city menus and localized labels come from the generated preset catalog", () => {
  const expectedValues = Object.keys(cityPresetData.presets);
  const firstOptions = properties.cityslot1.options;

  assert.deepEqual(firstOptions.map((option) => option.value), expectedValues);
  for (let index = 2; index <= 6; index += 1) {
    assert.deepEqual(properties[`cityslot${index}`].options, firstOptions);
  }
  for (const language of LANGUAGE_ORDER) {
    for (const locale of languageDefinitions[language].wallpaperLocales) {
      const localization = project.general.localization[locale];
      for (const [id, city] of Object.entries(cityPresetData.presets)) {
        if (id === "empty") {
          continue;
        }
        const label = localization[`ui_city_${id}`];
        assert.equal(label.startsWith(`${city.names[language]}(`), true, `${locale}:${id}`);
        assert.equal(label.includes("UTC"), false, label);
        assert.equal(/\(\s|\s\)/.test(label), false, label);
      }
    }
  }
});

test("runtime timezone catalog is complete and localized beyond preset cities", () => {
  const catalog = cityPresetData.timeZoneCatalog;

  assert.equal(Object.keys(catalog).length > Object.keys(cityPresetData.presets).length, true);
  for (const timeZone of Intl.supportedValuesOf("timeZone")) {
    const city = catalog[timeZone];
    assert.equal(Boolean(city), true, timeZone);
    assert.equal(Number.isFinite(city.lat) && Number.isFinite(city.lon), true, timeZone);
    for (const language of LANGUAGE_ORDER) {
      assert.equal(Boolean(city.names[language]), true, `${timeZone}:${language}`);
    }
  }
  assert.equal(catalog["Europe/Vienna"].names.de, "Wien");
  assert.equal(catalog["Europe/Vienna"].names.fr, "Vienne");
  assert.deepEqual(
    [catalog["Etc/GMT+5"].lat, catalog["Etc/GMT+5"].lon],
    [0, 0]
  );
});

test("generated city preset module stores names once and expands runtime records", () => {
  const languageCount = Object.keys(cityPresetData.languages).length;

  assert.equal(Array.isArray(cityPresetData.nameSets), true);
  assert.equal(cityPresetData.nameSets.length < Object.keys(cityPresetData.timeZoneCatalog).length, true);
  assert.equal(cityPresetData.nameSets.every((names) => names.length === languageCount), true);
  assert.equal(Object.hasOwn(cityPresetData.presets.tokyo, "nameIndex"), false);
  assert.equal(Object.hasOwn(cityPresetData.timeZoneCatalog["Asia/Tokyo"], "nameIndex"), false);
  assert.equal(cityPresetData.presets.tokyo.names.ja, "東京");
  assert.equal(cityPresetData.timeZoneCatalog["US/Pacific"].names.en, "Los Angeles");
  assert.match(cityPresetSource, /"nameSets":\[/);
  assert.match(cityPresetSource, /"nameIndex":/);
  assert.equal(cityPresetSource.includes('"names":{"en"'), false);
});

test("development project retains published Workshop metadata", () => {
  assert.deepEqual(
    {
      workshopid: project.workshopid,
      workshopurl: project.workshopurl,
      visibility: project.visibility
    },
    {
      workshopid: "3747734053",
      workshopurl: "steam://url/CommunityFilePage/3747734053",
      visibility: "public"
    }
  );
  assert.equal(project.description.length > 100, true);
});

test("localized documentation stays aligned with published links", () => {
  for (const url of readmeUrls) {
    const content = readFileSync(url, "utf8");
    assert.match(content, new RegExp(workshopUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(content, new RegExp(ianaUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  for (const url of workshopDescriptionUrls) {
    const content = readFileSync(url, "utf8");
    assert.match(content, new RegExp(ianaUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
});

test("documented tzdb versions follow the generated data", () => {
  const tzdbVersionPattern = /(?<![\w-])20\d{2}[a-z](?![a-z])/g;
  const documents = [
    ...readmeUrls.map((url) => [url.pathname, readFileSync(url, "utf8")]),
    ...workshopDescriptionUrls.map((url) => [url.pathname, readFileSync(url, "utf8")]),
    ["project.json description", project.description]
  ];

  // 版の書き忘れ(以前 project.json だけ 2026b のまま残った)を見逃さないよう、本文中の版をすべて照合します。
  for (const [name, content] of documents) {
    const versions = content.match(tzdbVersionPattern) || [];
    assert.equal(versions.length > 0, true, name);
    assert.deepEqual([...new Set(versions)], [ianaVersion], name);
  }
  // project.json の説明は日本語の工坊説明の写しです。
  const normalize = (text) => text.replace(/\r\n/g, "\n").trim();
  assert.equal(
    normalize(project.description),
    normalize(readFileSync(new URL("../docs/workshop/description.ja.txt", import.meta.url), "utf8"))
  );
});
