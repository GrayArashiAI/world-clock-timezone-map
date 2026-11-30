(function initWorldClockWallpaper() {
  const core = window.WorldClockCore;
  const labelLayout = window.WorldClockLabelLayout;
  const mapData = window.WorldMapData;

  const canvas = document.getElementById("mapCanvas");
  const connectorLayer = document.getElementById("connectorLayer");
  const labelLayer = document.getElementById("labelLayer");
  const ctx = canvas.getContext("2d", { alpha: true });
  const staticCanvas = document.createElement("canvas");
  const staticCtx = staticCanvas.getContext("2d", { alpha: true });
  const terminatorCanvas = document.createElement("canvas");
  const terminatorCtx = terminatorCanvas.getContext("2d", { alpha: true });

  const settings = {
    showCurrentCity: true,
    currentCityName: "",
    currentCityCoords: "",
    currentCityTimeZone: "",
    slots: ["los_angeles", "new_york", "london", "shanghai", "tokyo", "sydney"],
    customCities: "",
    layout: "atlantic",
    language: "en",
    labelSize: "medium",
    hourFormat: "24",
    showSeconds: true,
    showTerminator: true,
    terminatorPixelSize: core.TERMINATOR_PIXEL_LEVEL_DEFAULT
  };

  const runtime = {
    cities: [],
    cityViews: [],
    language: "en",
    locale: "en-US",
    dpr: 1,
    width: 0,
    height: 0,
    mapView: { x: 0, y: 0, width: 0, height: 0, north: 72, south: -60, usableHeight: 0 },
    lastCustomWarning: "",
    lastCurrentWarning: "",
    terminatorGridKey: "",
    terminatorGrid: null,
    terminatorPixels: null,
    avoidanceFieldKey: "",
    avoidanceField: null,
    animationFrame: 0,
    frameRequestedAt: 0,
    enginePaused: false,
    clockTimer: 0,
    lastTickAt: 0,
    terminatorTimer: 0,
    staticLayerDirty: true,
    terminatorLayerDirty: true,
    cityLayerDirty: true,
    sceneDirty: true
  };

  // 凍結が再発したときに原因を切り分けるための痕跡。
  // 開発者コンソールで __worldClockDiag を見れば、心拍が生きているのか
  // (= こちらの不具合)、止まっているのか(= 描画側がページごと停止)が分かる。
  const diagnostics = {
    startedAt: new Date().toISOString(),
    tickCount: 0,
    lastTickAt: "",
    renderCount: 0,
    lastRenderAt: "",
    wakeGaps: 0,
    layerRepairs: 0,
    frameStallRecoveries: 0,
    contextLosses: 0,
    contextRestores: 0,
    visibilityChanges: 0,
    pauseEvents: 0,
    snapshotFrames: 0,
    lastHiddenAt: "",
    resizes: 0,
    geometry: "",
    errors: [],
    // 凍結時の状態を一目で確認するための現在値。
    get state() {
      return {
        hidden: document.hidden,
        paused: runtime.enginePaused,
        clockRunning: Boolean(runtime.clockTimer),
        cityViews: runtime.cityViews.length,
        labelsInDom: labelLayer.childElementCount
      };
    }
  };
  window.__worldClockDiag = diagnostics;

  function recordDiagnosticError(stage, error) {
    diagnostics.errors.push({
      at: new Date().toISOString(),
      stage,
      message: error && error.message ? error.message : String(error)
    });
    if (diagnostics.errors.length > 20) {
      diagnostics.errors.shift();
    }
  }

  window.wallpaperPropertyListener = {
    applyUserProperties(properties) {
      applyWallpaperProperties(properties || {});
      rebuildCities();
      invalidateAllLayers();
      restartClock();
      scheduleTerminator();
      scheduleRender();
    },
    setPaused(paused) {
      diagnostics.pauseEvents += 1;
      runtime.enginePaused = Boolean(paused);
      if (runtime.enginePaused) {
        // 重い描画だけ止める。時計の心拍は止めない(復帰通知の欠落で凍結しないため)。
        stopTerminatorTimer();
        renderSnapshotFrame();
        return;
      }
      resumeRendering();
    }
  };

  function applyWallpaperProperties(properties) {
    if (properties.showcurrentcity) {
      settings.showCurrentCity = Boolean(properties.showcurrentcity.value);
    }
    if (properties.currentcityname) {
      settings.currentCityName = String(properties.currentcityname.value || "");
    }
    if (properties.currentcitycoords) {
      settings.currentCityCoords = String(properties.currentcitycoords.value || "");
    }
    if (properties.currentcitytimezone) {
      settings.currentCityTimeZone = String(properties.currentcitytimezone.value || "");
    }

    for (let index = 1; index <= 6; index += 1) {
      const key = `cityslot${index}`;
      if (properties[key]) {
        settings.slots[index - 1] = String(properties[key].value || "empty");
      }
    }

    if (properties.customcities) {
      settings.customCities = String(properties.customcities.value || "");
    }
    if (properties.maplayout) {
      settings.layout = properties.maplayout.value === "pacific" ? "pacific" : "atlantic";
    }
    if (properties.language) {
      settings.language = String(properties.language.value || "en");
    }
    if (properties.labelsize) {
      settings.labelSize = normalizeLabelSize(properties.labelsize.value);
    }
    if (properties.hourformat) {
      settings.hourFormat = properties.hourformat.value === "12" ? "12" : "24";
    }
    if (properties.showseconds) {
      settings.showSeconds = Boolean(properties.showseconds.value);
    }
    if (properties.showterminator) {
      settings.showTerminator = Boolean(properties.showterminator.value);
    }
    if (properties.terminatorpixelsize) {
      settings.terminatorPixelSize = core.normalizeTerminatorPixelLevel(
        properties.terminatorpixelsize.value
      );
    }

    runtime.language = core.resolveRuntimeLanguage(settings.language);
    runtime.locale = core.localeForLanguage(runtime.language);
    document.documentElement.dataset.labelSize = settings.labelSize;
  }

  function normalizeLabelSize(value) {
    return value === "medium" || value === "large" ? value : "small";
  }

  function rebuildCities() {
    const localTimeZone = core.detectLocalTimeZone();
    const parsed = core.parseCustomCities(settings.customCities);
    // 現在地を隠しているときは入力値を解釈せず、補正の警告も出しません。
    const current = settings.showCurrentCity
      ? core.resolveCurrentCity({
        name: settings.currentCityName,
        coords: settings.currentCityCoords,
        timeZone: settings.currentCityTimeZone,
        localTimeZone
      })
      : { city: null, errors: [] };
    runtime.cities = core.resolveSelectedCities({
      showCurrentCity: settings.showCurrentCity,
      currentCity: current.city,
      slots: settings.slots,
      customCities: parsed.cities,
      localTimeZone
    });
    runtime.cityLayerDirty = true;

    if (current.errors.length) {
      const warningKey = JSON.stringify(current.errors);
      if (runtime.lastCurrentWarning !== warningKey) {
        runtime.lastCurrentWarning = warningKey;
        console.warn("現在地設定の一部を既定値で補正しました。", current.errors);
      }
    } else {
      runtime.lastCurrentWarning = "";
    }

    if (parsed.errors.length) {
      const warningKey = JSON.stringify(parsed.errors);
      if (runtime.lastCustomWarning !== warningKey) {
        runtime.lastCustomWarning = warningKey;
        // カスタム都市の問題は壁紙上に出さず、開発者コンソールだけに記録します。
        console.warn("カスタム都市設定の一部を無視しました。", parsed.errors);
      }
    } else {
      runtime.lastCustomWarning = "";
    }
  }

  function invalidateAllLayers() {
    runtime.staticLayerDirty = true;
    runtime.terminatorLayerDirty = true;
    runtime.cityLayerDirty = true;
    runtime.sceneDirty = true;
  }

  function configureCanvas(targetCanvas, targetContext, pixelWidth, pixelHeight, scaleX, scaleY) {
    targetCanvas.width = pixelWidth;
    targetCanvas.height = pixelHeight;
    targetContext.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  }

  function resizeCanvas() {
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    const width = Math.max(1, Math.floor(document.documentElement.clientWidth));
    const height = Math.max(1, Math.floor(document.documentElement.clientHeight));
    if (runtime.width === width && runtime.height === height && runtime.dpr === dpr) {
      return false;
    }

    const backingWidth = core.canvasBackingSize(width, dpr);
    const backingHeight = core.canvasBackingSize(height, dpr);
    const scaleX = backingWidth.pixels / width;
    const scaleY = backingHeight.pixels / height;
    runtime.width = width;
    runtime.height = height;
    runtime.dpr = dpr;
    runtime.mapView = core.mapViewForViewport(width, height);

    configureCanvas(canvas, ctx, backingWidth.pixels, backingHeight.pixels, scaleX, scaleY);
    configureCanvas(staticCanvas, staticCtx, backingWidth.pixels, backingHeight.pixels, scaleX, scaleY);
    configureCanvas(terminatorCanvas, terminatorCtx, backingWidth.pixels, backingHeight.pixels, scaleX, scaleY);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    connectorLayer.setAttribute("viewBox", `0 0 ${width} ${height}`);
    connectorLayer.setAttribute("width", String(width));
    connectorLayer.setAttribute("height", String(height));
    diagnostics.resizes += 1;
    diagnostics.geometry = `${width}x${height}@${dpr}x`;
    invalidateAllLayers();
    return true;
  }

  // 待機復帰などで rAF コールバックが失われた場合に諦めるまでの時間。
  const FRAME_STALL_MS = 2000;
  // 実時間がこの分だけ余計に飛んだら、待機やセッション切替からの復帰とみなす。
  const WAKE_GAP_TOLERANCE_MS = 5000;

  function scheduleRender() {
    if (runtime.animationFrame) {
      return;
    }
    runtime.frameRequestedAt = Date.now();
    runtime.animationFrame = requestAnimationFrame(() => {
      runtime.animationFrame = 0;
      render();
    });
  }

  function recoverStalledFrame() {
    if (!runtime.animationFrame) {
      return;
    }
    if (Date.now() - runtime.frameRequestedAt < FRAME_STALL_MS) {
      return;
    }
    diagnostics.frameStallRecoveries += 1;
    cancelAnimationFrame(runtime.animationFrame);
    runtime.animationFrame = 0;
    render();
  }

  // 時計の心拍。可視状態や一時停止に関係なく動き続け、待機復帰後も
  // イベントを待たずに自力で回復する。ここが唯一の時刻更新源。
  function scheduleClock() {
    if (runtime.clockTimer) {
      return;
    }
    runtime.clockTimer = setTimeout(runClockTick, core.nextClockDelay(Date.now(), settings.showSeconds));
  }

  // showSeconds など tick 間隔に関わる設定が変わったときだけ、
  // 前景(ユーザー操作)経由で明示的に取り直す。
  function restartClock() {
    if (runtime.clockTimer) {
      clearTimeout(runtime.clockTimer);
      runtime.clockTimer = 0;
    }
    scheduleClock();
  }

  // 待機・セッション切替からの復帰を、イベントではなく実時間の飛びで検出する。
  function detectWakeGap(nowMs) {
    const previous = runtime.lastTickAt;
    runtime.lastTickAt = nowMs;
    if (!previous) {
      return false;
    }
    const expected = settings.showSeconds ? 1000 : 60000;
    return nowMs - previous > expected + WAKE_GAP_TOLERANCE_MS;
  }

  // 画面上のラベルと内部が保持するビューがずれていないかを確かめる。
  // 再構築が途中で失敗すると、更新先が画面から切り離されて時計が凍って見える。
  function needsCityLayerRepair() {
    const first = runtime.cityViews[0];
    if (first) {
      return !document.contains(first.label);
    }
    // ビューが空なのに画面へ古いラベルが残っている場合も不整合。
    return labelLayer.childElementCount > 0;
  }

  function runClockTick() {
    // 本体で何が起きても心拍が途切れないよう、先に次回を予約する。
    runtime.clockTimer = setTimeout(runClockTick, core.nextClockDelay(Date.now(), settings.showSeconds));
    diagnostics.tickCount += 1;
    try {
      const wokeFromGap = detectWakeGap(Date.now());
      const needsRepair = needsCityLayerRepair();
      if (wokeFromGap) {
        diagnostics.wakeGaps += 1;
        // 復帰後は継続性を仮定せず、全レイヤーを作り直す。
        invalidateAllLayers();
      }
      if (needsRepair) {
        diagnostics.layerRepairs += 1;
        runtime.cityLayerDirty = true;
      }

      // 時刻表示は rAF に依存せず常に更新する(描画が止まっても時計は進む)。
      updateClockTimes(new Date());

      // 重い再描画は可視かつ非停止のときだけ。停止した rAF はここで回収する。
      if (!document.hidden && !runtime.enginePaused) {
        recoverStalledFrame();
        if (wokeFromGap || needsRepair) {
          // 復旧は rAF の生存を当てにせず同期で行う。
          forceSynchronousRender();
        } else {
          scheduleRender();
        }
      }
      diagnostics.lastTickAt = new Date().toISOString();
    } catch (error) {
      // 一時的な失敗で心拍を止めない。次の tick で自然に回復する。
      recordDiagnosticError("clock-tick", error);
      console.error("時計更新中にエラーが発生しました。", error);
    }
  }

  function forceSynchronousRender() {
    if (runtime.animationFrame) {
      cancelAnimationFrame(runtime.animationFrame);
      runtime.animationFrame = 0;
    }
    render();
  }

  function scheduleTerminator() {
    if (runtime.terminatorTimer) {
      clearTimeout(runtime.terminatorTimer);
      runtime.terminatorTimer = 0;
    }
    if (document.hidden || runtime.enginePaused || !settings.showTerminator) {
      return;
    }
    runtime.terminatorTimer = setTimeout(runTerminatorTick, core.nextTerminatorDelay(Date.now()));
  }

  function runTerminatorTick() {
    runtime.terminatorTimer = 0;
    try {
      runtime.terminatorLayerDirty = true;
      scheduleRender();
    } catch (error) {
      console.error("昼夜境界の更新中にエラーが発生しました。", error);
    } finally {
      // 本体が失敗しても必ず次回を予約する。
      scheduleTerminator();
    }
  }

  function stopTerminatorTimer() {
    if (runtime.terminatorTimer) {
      clearTimeout(runtime.terminatorTimer);
      runtime.terminatorTimer = 0;
    }
  }

  function resumeRendering() {
    // 停止前から残っている rAF は発火しない可能性があるので捨てて取り直す。
    if (runtime.animationFrame) {
      cancelAnimationFrame(runtime.animationFrame);
      runtime.animationFrame = 0;
    }
    runtime.terminatorLayerDirty = true;
    scheduleClock(); // 万一心拍が止まっていても確実に動かす。
    scheduleRender();
    scheduleTerminator();
  }

  // Wallpaper Engine のロック画面差し替えは壁紙を静止画として取り込むため、
  // 隠れる/停止する直前に必ず最新の一枚を描いてから止まる。
  function renderSnapshotFrame() {
    try {
      updateClockTimes(new Date());
      runtime.terminatorLayerDirty = true;
      forceSynchronousRender();
      diagnostics.snapshotFrames += 1;
    } catch (error) {
      recordDiagnosticError("snapshot-frame", error);
      console.error("スナップショット用の描画に失敗しました。", error);
    }
  }

  function handleVisibilityChange() {
    diagnostics.visibilityChanges += 1;
    if (document.hidden) {
      diagnostics.lastHiddenAt = new Date().toISOString();
      // 時計は動かしたまま、重い描画だけ止める。
      stopTerminatorTimer();
      renderSnapshotFrame();
      return;
    }
    resumeRendering();
  }

  // RDP と実機の切替などで GPU が付け替わると 2D コンテキストが失われ、
  // 描いた内容が消える。復帰通知を受けたら全レイヤーを描き直す。
  function handleContextLost(event) {
    // 既定動作のままだとコンテキストが復元されない。
    event.preventDefault();
    diagnostics.contextLosses += 1;
  }

  function handleContextRestored() {
    diagnostics.contextRestores += 1;
    invalidateAllLayers();
    scheduleRender();
  }

  function watchContextLoss(targetCanvas) {
    targetCanvas.addEventListener("contextlost", handleContextLost);
    targetCanvas.addEventListener("contextrestored", handleContextRestored);
  }

  function render() {
    diagnostics.renderCount += 1;
    diagnostics.lastRenderAt = new Date().toISOString();
    resizeCanvas();
    const now = new Date();
    const sun = core.solarPosition(now);

    if (runtime.staticLayerDirty) {
      drawStaticLayer();
      runtime.staticLayerDirty = false;
      runtime.sceneDirty = true;
    }
    if (runtime.terminatorLayerDirty) {
      drawTerminatorLayer(sun);
      runtime.terminatorLayerDirty = false;
      runtime.sceneDirty = true;
    }
    if (runtime.sceneDirty) {
      composeScene();
      runtime.sceneDirty = false;
    }

    if (runtime.cityLayerDirty) {
      rebuildCityLayer(now, sun);
      runtime.cityLayerDirty = false;
    } else {
      updateCityLayer(now, sun);
    }
  }

  function drawStaticLayer() {
    staticCtx.clearRect(0, 0, runtime.width, runtime.height);
    drawBackdrop(staticCtx);
    drawMapFrame(staticCtx);
    drawLand(staticCtx);
  }

  function drawBackdrop(ctx) {
    const gradient = ctx.createLinearGradient(0, 0, 0, runtime.height);
    gradient.addColorStop(0, "#05080d");
    gradient.addColorStop(0.56, "#07111c");
    gradient.addColorStop(1, "#03050a");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, runtime.width, runtime.height);
  }

  function drawMapFrame(ctx) {
    const rect = core.viewportFillRect(runtime.width, runtime.height);
    ctx.save();
    ctx.fillStyle = "rgba(7, 16, 27, 0.58)";
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.restore();
  }

  function projectToScreen(lat, lon) {
    const projected = core.projectMercator({
      lat,
      lon,
      view: runtime.mapView,
      layout: settings.layout
    });
    return {
      x: runtime.mapView.x + projected.x,
      y: runtime.mapView.y + projected.y
    };
  }

  function forEachRing(geometry, callback) {
    forEachPolygon(geometry, (polygon) => polygon.forEach(callback));
  }

  function forEachPolygon(geometry, callback) {
    if (!geometry) {
      return;
    }
    if (geometry.type === "Polygon") {
      callback(geometry.coordinates);
    }
    if (geometry.type === "MultiPolygon") {
      geometry.coordinates.forEach(callback);
    }
  }

  function appendProjectedPolygonPath(targetContext, polygon, horizontalShift) {
    polygon.forEach((ring) => {
      const projected = labelLayout.unwrapProjectedRing(
        ring.map((coordinate) => projectToScreen(
          Math.max(core.landSouthLimit(runtime.mapView), Math.min(runtime.mapView.north, coordinate[1])),
          coordinate[0]
        )),
        runtime.mapView.width
      );
      if (projected.length < 3) {
        return;
      }
      targetContext.moveTo(projected[0].x + horizontalShift, projected[0].y);
      for (let index = 1; index < projected.length; index += 1) {
        targetContext.lineTo(projected[index].x + horizontalShift, projected[index].y);
      }
      targetContext.closePath();
    });
  }

  function drawAvoidancePolygon(targetContext, polygon, mode) {
    targetContext.beginPath();
    appendProjectedPolygonPath(targetContext, polygon, 0);
    if (mode === "land") {
      targetContext.fill("evenodd");
    } else {
      targetContext.stroke();
    }
  }

  function alphaMaskFromCanvas(targetContext, columns, rows) {
    const pixels = targetContext.getImageData(0, 0, columns, rows).data;
    const mask = new Uint8Array(columns * rows);
    for (let index = 0; index < mask.length; index += 1) {
      mask[index] = pixels[index * 4 + 3];
    }
    return mask;
  }

  function createAvoidanceMaskContext(columns, rows, cellSize, mode) {
    const targetCanvas = document.createElement("canvas");
    targetCanvas.width = columns;
    targetCanvas.height = rows;
    const targetContext = targetCanvas.getContext("2d", {
      alpha: true,
      willReadFrequently: true
    });
    targetContext.setTransform(1 / cellSize, 0, 0, 1 / cellSize, 0, 0);
    if (mode === "land") {
      targetContext.fillStyle = "#fff";
    } else {
      targetContext.strokeStyle = "#fff";
      targetContext.lineWidth = mode === "coast" ? 16 : 4;
      targetContext.lineJoin = "round";
      targetContext.lineCap = "round";
    }
    return targetContext;
  }

  function buildMapAvoidanceField() {
    const cellSize = 4;
    const columns = Math.ceil(runtime.width / cellSize);
    const rows = Math.ceil(runtime.height / cellSize);
    const maskContexts = {
      land: createAvoidanceMaskContext(columns, rows, cellSize, "land"),
      coast: createAvoidanceMaskContext(columns, rows, cellSize, "coast"),
      geometry: createAvoidanceMaskContext(columns, rows, cellSize, "geometry")
    };

    if (mapData && Array.isArray(mapData.features)) {
      mapData.features.forEach((feature) => {
        if (feature.bbox && feature.bbox[3] < core.landSouthLimit(runtime.mapView)) {
          return;
        }
        forEachPolygon(feature.geometry, (polygon) => {
          drawAvoidancePolygon(maskContexts.land, polygon, "land");
          drawAvoidancePolygon(maskContexts.coast, polygon, "coast");
          drawAvoidancePolygon(maskContexts.geometry, polygon, "coast");
        });
      });
    }

    return labelLayout.createAvoidanceField({
      width: runtime.width,
      height: runtime.height,
      cellSize,
      landMask: alphaMaskFromCanvas(maskContexts.land, columns, rows),
      coastMask: alphaMaskFromCanvas(maskContexts.coast, columns, rows),
      coastGeometryMask: alphaMaskFromCanvas(maskContexts.geometry, columns, rows),
      mapWorldWidth: runtime.mapView.width,
      coastGeometryRadius: 2
    });
  }

  function getMapAvoidanceField() {
    const key = [
      runtime.width,
      runtime.height,
      runtime.mapView.x,
      runtime.mapView.y,
      runtime.mapView.width,
      runtime.mapView.height,
      runtime.mapView.north,
      runtime.mapView.south,
      settings.layout
    ].join(":");
    if (runtime.avoidanceFieldKey !== key) {
      runtime.avoidanceFieldKey = key;
      runtime.avoidanceField = buildMapAvoidanceField();
    }
    return runtime.avoidanceField;
  }

  function drawLand(ctx) {
    if (!mapData || !Array.isArray(mapData.features)) {
      return;
    }

    ctx.save();
    ctx.strokeStyle = "rgba(132, 166, 181, 0.58)";
    // 画面が大きいほど地図も拡大されるため、線幅も高さに合わせて太らせます。
    ctx.lineWidth = core.coastlineWidth(runtime.height);

    mapData.features.forEach((feature) => {
      forEachRing(feature.geometry, (ring) => {
        ctx.beginPath();
        let started = false;
        let previous = null;
        let visiblePoints = 0;

        ring.forEach((coord) => {
          const lon = coord[0];
          const lat = coord[1];
          if (lat < core.landSouthLimit(runtime.mapView) || lat > runtime.mapView.north) {
            started = false;
            previous = null;
            return;
          }
          const projected = projectToScreen(lat, lon);
          const current = { lon, lat, x: projected.x, y: projected.y };
          if (!started || core.shouldBreakLandSegment({ previous, current, width: runtime.mapView.width })) {
            ctx.moveTo(projected.x, projected.y);
            started = true;
          } else {
            ctx.lineTo(projected.x, projected.y);
          }
          previous = current;
          visiblePoints += 1;
        });

        if (visiblePoints > 2) {
          ctx.stroke();
        }
      });
    });
    ctx.restore();
  }

  function getTerminatorGrid(cellSize) {
    const key = [
      runtime.width,
      runtime.height,
      runtime.mapView.x,
      runtime.mapView.y,
      runtime.mapView.width,
      runtime.mapView.height,
      runtime.mapView.north,
      runtime.mapView.south,
      settings.layout,
      cellSize
    ].join(":");
    if (runtime.terminatorGridKey !== key) {
      runtime.terminatorGridKey = key;
      runtime.terminatorGrid = core.terminatorGridCoordinates({
        width: runtime.width,
        height: runtime.height,
        view: runtime.mapView,
        layout: settings.layout,
        cellSize
      });
    }
    return runtime.terminatorGrid;
  }

  // 塗り分けは 2×256 通りしかないので、色文字列は一度作れば使い回せます。
  const terminatorStyles = new Map();

  function terminatorStyle(paintKey) {
    let style = terminatorStyles.get(paintKey);
    if (style === undefined) {
      style = core.terminatorPaintStyle(paintKey);
      terminatorStyles.set(paintKey, style);
    }
    return style;
  }

  // 画面の大きさが変わるまで同じ入れ物を使い回します(4K では 1 つ 33MB あるため)。
  function terminatorPixelBuffer() {
    const cached = runtime.terminatorPixels;
    if (cached && cached.width === terminatorCanvas.width && cached.height === terminatorCanvas.height) {
      return cached;
    }
    runtime.terminatorPixels = terminatorCtx.createImageData(terminatorCanvas.width, terminatorCanvas.height);
    return runtime.terminatorPixels;
  }

  // セル 1 つが端末ピクセル 1 つに重なるときだけ通れる経路です。列と行がそのまま
  // 画素の並びになるので、塗り命令を画素の数だけ出さずに 1 回の貼り付けで済みます。
  function paintTerminatorPixels(solarFactors, fades) {
    const image = terminatorPixelBuffer();
    if (!core.writeTerminatorPixels(image.data, {
      rows: solarFactors.rows,
      columns: solarFactors.columns,
      fades
    })) {
      return false;
    }
    // putImageData は変換行列を通らないため、端末ピクセルの座標のまま貼ります。
    terminatorCtx.putImageData(image, 0, 0);
    return true;
  }

  // セルが 2 端末ピクセル以上あるときの塗り方。1 つずつ塗ると命令が増えすぎるので、
  // 同じ濃さが続く区間をひとまとめにしてから塗ります。
  function paintTerminatorCells(solarFactors, fades, cellSize) {
    const columns = solarFactors.columns;
    const rightEdge = columns[columns.length - 1].x + cellSize;

    terminatorCtx.save();
    terminatorCtx.imageSmoothingEnabled = false;
    for (const row of solarFactors.rows) {
      let runKey = 0;
      let runStart = 0;
      for (let index = 0; index < columns.length; index += 1) {
        const cosine = row.constant + row.amplitude * columns[index].hourCosine;
        const paintKey = core.terminatorPaintKey(cosine, fades[index]);
        if (paintKey === runKey) {
          continue;
        }
        if (runKey) {
          terminatorCtx.fillStyle = terminatorStyle(runKey);
          terminatorCtx.fillRect(columns[runStart].x, row.y, columns[index].x - columns[runStart].x, cellSize);
        }
        runKey = paintKey;
        runStart = index;
      }
      if (runKey) {
        terminatorCtx.fillStyle = terminatorStyle(runKey);
        terminatorCtx.fillRect(columns[runStart].x, row.y, rightEdge - columns[runStart].x, cellSize);
      }
    }
    terminatorCtx.restore();
  }

  function drawTerminatorLayer(sun) {
    terminatorCtx.clearRect(0, 0, runtime.width, runtime.height);
    if (!settings.showTerminator) {
      return;
    }

    // 拡大率も渡し、セル境界が端末ピクセルの途中に落ちて格子状の筋が出るのを防ぎます。
    const pixelLevel = settings.terminatorPixelSize;
    const cellSize = core.terminatorCellSize(runtime.height, runtime.dpr, pixelLevel);
    const grid = getTerminatorGrid(cellSize);
    const solarFactors = core.terminatorSolarFactors(grid, sun);
    if (!solarFactors.columns.length || !solarFactors.rows.length) {
      return;
    }
    // 端の淡さは列だけで決まるため、行ごとに数え直さず先にまとめて求めます。
    const fades = solarFactors.columns.map(
      (column) => core.terminatorFadeAlpha(column.x + cellSize / 2, runtime.mapView, runtime.width)
    );

    const devicePixels = core.terminatorCellDevicePixels(runtime.height, runtime.dpr, pixelLevel);
    if (devicePixels === 1 && paintTerminatorPixels(solarFactors, fades)) {
      return;
    }
    paintTerminatorCells(solarFactors, fades, cellSize);
  }

  function composeScene() {
    ctx.clearRect(0, 0, runtime.width, runtime.height);
    ctx.drawImage(
      staticCanvas,
      0,
      0,
      staticCanvas.width,
      staticCanvas.height,
      0,
      0,
      runtime.width,
      runtime.height
    );
    if (settings.showTerminator) {
      ctx.drawImage(
        terminatorCanvas,
        0,
        0,
        terminatorCanvas.width,
        terminatorCanvas.height,
        0,
        0,
        runtime.width,
        runtime.height
      );
    }
  }

  function rebuildCityLayer(date, sun) {
    const fragment = document.createDocumentFragment();
    const visibleCities = [];
    runtime.cityViews = [];

    runtime.cities.forEach((city) => {
      if (city.lat < runtime.mapView.south || city.lat > runtime.mapView.north) {
        return;
      }
      const point = projectToScreen(city.lat, city.lon);
      if (point.x < 0 || point.x > runtime.width || point.y < 0 || point.y > runtime.height) {
        return;
      }
      visibleCities.push({ city, point });
    });

    visibleCities.forEach(({ city, point }) => {
      const marker = createCityMarker(point);
      const labelView = createCityLabel(city);
      const view = {
        city,
        point,
        marker,
        label: labelView.label,
        icon: labelView.icon,
        time: labelView.time
      };

      updateCityView(view, date, sun);
      view.label.classList.add("is-measuring");
      fragment.append(marker, view.label);
      runtime.cityViews.push(view);
    });

    labelLayer.replaceChildren(fragment);
    const labels = runtime.cityViews.map((view) => {
      const bounds = view.label.getBoundingClientRect();
      return {
        id: String(view.city.id),
        markerId: String(view.city.id),
        width: bounds.width,
        height: bounds.height,
        priority: view.city.current ? 2 : 0
      };
    });
    const markers = runtime.cityViews.map((view) => ({
      id: String(view.city.id),
      x: view.point.x,
      y: view.point.y
    }));
    const labelViewport = core.labelViewportForMapView(runtime.width, runtime.height, runtime.mapView);
    const placements = labelLayout.planLabelLayout({
      labels,
      markers,
      viewport: labelViewport,
      avoidanceField: getMapAvoidanceField(),
      seed: [
        settings.layout,
        settings.labelSize,
        runtime.language,
        runtime.width,
        runtime.height,
        labels.map((label) => `${label.id}:${label.width.toFixed(2)}:${label.height.toFixed(2)}`).sort().join("|")
      ].join(":")
    });
    const placementById = new Map(placements.map((placement) => [placement.id, placement]));

    runtime.cityViews.forEach((view) => {
      const placement = placementById.get(String(view.city.id));
      if (!placement) {
        return;
      }
      view.label.style.left = `${placement.centerX}px`;
      view.label.style.top = `${placement.centerY}px`;
      view.label.style.zIndex = view.city.current ? "4" : "2";
      view.marker.style.zIndex = view.city.current ? "5" : "3";
      view.label.classList.remove("is-measuring");
    });
    renderConnectors(placements);
  }

  function trimConnector(connector) {
    const deltaX = connector.to.x - connector.from.x;
    const deltaY = connector.to.y - connector.from.y;
    const length = Math.hypot(deltaX, deltaY);
    if (length <= 10) {
      return connector;
    }
    const unitX = deltaX / length;
    const unitY = deltaY / length;
    const startPadding = Math.min(6, length * 0.25);
    const endPadding = Math.min(2, length * 0.1);
    return {
      from: {
        x: connector.from.x + unitX * startPadding,
        y: connector.from.y + unitY * startPadding
      },
      to: {
        x: connector.to.x - unitX * endPadding,
        y: connector.to.y - unitY * endPadding
      }
    };
  }

  function renderConnectors(placements) {
    const fragment = document.createDocumentFragment();
    const cityById = new Map(runtime.cityViews.map((view) => [String(view.city.id), view.city]));
    placements.forEach((placement) => {
      if (!placement.connector) {
        return;
      }
      const connector = trimConnector(placement.connector);
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", String(connector.from.x));
      line.setAttribute("y1", String(connector.from.y));
      line.setAttribute("x2", String(connector.to.x));
      line.setAttribute("y2", String(connector.to.y));
      const city = cityById.get(placement.id);
      line.setAttribute("class", `city-connector${city && city.current ? " is-current" : ""}`);
      fragment.appendChild(line);
    });
    connectorLayer.replaceChildren(fragment);
  }

  function updateCityLayer(date, sun) {
    runtime.cityViews.forEach((view) => updateCityView(view, date, sun));
  }

  // rAF に依存せず時刻表示だけを書き換える(描画が止まっても時計は進める)。
  function updateClockTimes(date) {
    runtime.cityViews.forEach((view) => updateCityTime(view, date));
  }

  function updateCityTime(view, date) {
    view.time.textContent = core.formatZonedTime(
      date,
      view.city.timeZone,
      settings.hourFormat === "24",
      settings.showSeconds,
      runtime.locale
    );
  }

  function updateCityView(view, date, sun) {
    const daylight = core.solarCosineFromPosition(view.city.lat, view.city.lon, sun) > 0;
    view.marker.className = `city-marker ${daylight ? "is-day" : "is-night"}${view.city.current ? " is-current" : ""}`;

    view.label.className = `city-label ${daylight ? "is-day" : "is-night"}${view.city.current ? " is-current" : ""}`;
    view.icon.textContent = daylight ? "☀" : "☾";
    updateCityTime(view, date);
  }

  function createCityLabel(city) {
    const label = document.createElement("div");
    label.dataset.cityId = String(city.id);

    const cityName = document.createElement("div");
    cityName.className = "city-name";
    const name = document.createElement("span");
    name.textContent = core.getCityName(city, runtime.language);
    const icon = document.createElement("span");
    icon.className = "city-icon";
    cityName.append(name, icon);

    const time = document.createElement("div");
    time.className = "city-time";

    label.append(cityName, time);
    return { label, icon, time };
  }

  function createCityMarker(point) {
    const marker = document.createElement("div");
    marker.style.left = `${point.x}px`;
    marker.style.top = `${point.y}px`;
    return marker;
  }

  function boot() {
    runtime.language = core.resolveRuntimeLanguage(settings.language);
    runtime.locale = core.localeForLanguage(runtime.language);
    document.documentElement.dataset.labelSize = settings.labelSize;
    rebuildCities();
    window.addEventListener("resize", scheduleRender, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    [canvas, staticCanvas, terminatorCanvas].forEach(watchContextLoss);
    scheduleClock();
    scheduleTerminator();
    scheduleRender();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
}());
