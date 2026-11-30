# ICUタイムゾーンデータ

Node内蔵ICUのtzdbは更新が遅れるため、生成時だけこのディレクトリのデータでICUを上書きします。
`scripts/with-tzdata.mjs`が`ICU_TIMEZONE_FILES_DIR`にこのディレクトリを指定して子プロセスを起動します。

壁紙の実行時には使いません。表示時刻のオフセットは生成済みの`src/timezone-offsets.js`から引くため、
Wallpaper Engine側のtzdbの版には左右されません(表の期間外だけ実行環境のtzdbに戻ります)。
`data/iana/`がオフセットの正本で、こちらはその版に合わせた読み取り用のコンパイル済みデータです。

- 取得元: <https://github.com/unicode-org/icu-data/tree/main/tzdata/icunew>
- 版: tzdata `2026f` / ICUデータ形式`44` / リトルエンディアン(`le`)
- ライセンス: Unicode License v3。全文は[`data/cldr/LICENSE`](../cldr/LICENSE)にあります。

## 更新手順

1. `data/iana/`のIANAファイルを目的の版に差し替え、`version.txt`を更新します。
2. 同じ版が[icunew](https://github.com/unicode-org/icu-data/tree/main/tzdata/icunew)にあるか確認します。
   IANAの公開からICUの反映まで数週間かかることがあります。
3. `icunew/<版>/44/le/`から4ファイルを取得してこのディレクトリに上書きします。

   ```
   metaZones.res  timezoneTypes.res  windowsZones.res  zoneinfo64.res
   ```

4. `npm run generate`を実行します。`process.versions.tz`と`data/iana/version.txt`が
   一致しない場合は`assertRuntimeTzdb`が失敗するので、版ずれはそこで検出できます。

ICU側の版がIANAより古い場合でも、採用都市のオフセットに差が出ないなら
そのまま使えます。差が出ないことは生成結果の差分で確認してください。

## 過去の版上げで詰まった点

- `backward`の`Zone`行: 2026dで`EST5EDT`などがLinkから独立したZoneに戻り、
  `zone.tab`にも載らないため座標が取れなくなりました。`timezone-generator-lib.mjs`の
  `BACKWARD_ZONE_LOCATIONS`で旧Link先の都市から座標を借りています。新しいZoneが増えると
  生成が止まるので、対応先をここに足してください。
- 同国重複の検出: 恒久時制への移行で同じ国の都市が同じ規則になると、
  `findDuplicateCountryRules`が生成を止めます(2026cでwhitehorseとreginaを削除)。
  プリセットIDを消すと選んでいたユーザーの枠は黙って空になるので、残す都市は慎重に選びます。
- 北米の恒久時制は11月1日の切り替えとして暫定的に表現されるため、
  オフセットのラベルは版の翌年を基準に計算しています。
