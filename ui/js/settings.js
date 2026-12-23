(() => {
  const { invoke } = window.__TAURI__.core;
  const win = window.__TAURI__.window.getCurrentWindow();

  let lang = "en";
  const tr = (k) => window.t(lang, k);
  const $ = (id) => document.getElementById(id);

  function applyI18n() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = tr(el.dataset.i18n);
    });
    $("historyDirectory").placeholder = tr("historyDirPlaceholder");
    $("autoSaveDirectory").placeholder = tr("autoSaveDirPlaceholder");
    document.querySelectorAll(".hk-input").forEach((el) => {
      el.placeholder = tr("hkPlaceholder");
    });
    document.title = tr("settingsTitle");
    win.setTitle(tr("settingsTitle"));
  }

  function updateTemplatePreview() {
    const tpl = $("fileNameTemplate").value || "SnapPin_%Y%m%d_%H%M%S";
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const out = tpl
      .replaceAll("%Y", String(d.getFullYear()))
      .replaceAll("%m", pad(d.getMonth() + 1))
      .replaceAll("%d", pad(d.getDate()))
      .replaceAll("%H", pad(d.getHours()))
      .replaceAll("%M", pad(d.getMinutes()))
      .replaceAll("%S", pad(d.getSeconds()));
    $("tplPreview").textContent = `${out}.png`;
  }

  function fillForm(s, autostartOn) {
    $("language").value = s.language || "auto";
    $("autostart").checked = !!autostartOn;
    $("defaultAction").value = s.defaultAction || "pin";
    $("copyOnPin").checked = !!s.copyOnPin;
    $("captureHotkey").value = s.captureHotkey || "";
    $("pinHotkey").value = s.pinHotkey || "";
    $("togglePinsHotkey").value = s.togglePinsHotkey || "";
    $("showMagnifier").checked = !!s.showMagnifier;
    $("detectWindows").checked = !!s.detectWindows;
    $("historyDirectory").value = s.historyDirectory || "";
    $("historyLimit").value = String(s.historyLimit ?? 50);
    $("autoSaveDirectory").value = s.autoSaveDirectory || "";
    $("fileNameTemplate").value = s.fileNameTemplate || "SnapPin_%Y%m%d_%H%M%S";
    updateTemplatePreview();
  }

  function readForm() {
    return {
      language: $("language").value,
      captureHotkey: $("captureHotkey").value.trim(),
      pinHotkey: $("pinHotkey").value.trim(),
      togglePinsHotkey: $("togglePinsHotkey").value.trim(),
      historyDirectory: $("historyDirectory").value.trim(),
      historyLimit: Math.max(0, Math.min(1000, parseInt($("historyLimit").value, 10) || 0)),
      autoSaveDirectory: $("autoSaveDirectory").value.trim(),
      fileNameTemplate: $("fileNameTemplate").value.trim(),
      defaultAction: $("defaultAction").value,
      copyOnPin: $("copyOnPin").checked,
      showMagnifier: $("showMagnifier").checked,
      detectWindows: $("detectWindows").checked,
    };
  }

  function showBanner(kind, msg) {
    const b = $("banner");
    b.className = kind;
    b.textContent = msg;
  }

  // Hotkey recorder
  function keyNameFromEvent(e) {
    const code = e.code || "";
    if (code.startsWith("Key")) return code.slice(3);
    if (code.startsWith("Digit")) return code.slice(5);
    if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    const special = {
      Space: "Space", Tab: "Tab", Enter: "Enter", Backspace: "Backspace",
      Delete: "Delete", Insert: "Insert", Home: "Home", End: "End",
      PageUp: "PageUp", PageDown: "PageDown", PrintScreen: "PrintScreen",
      ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
      Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
      Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backquote: "`",
    };
    return special[code] || null;
  }

  let recordingEl = null;
  let prevVal = "";

  function stopRecord(restore) {
    if (!recordingEl) return;
    if (restore) recordingEl.value = prevVal;
    recordingEl.classList.remove("recording");
    recordingEl.placeholder = tr("hkPlaceholder");
    recordingEl = null;
  }

  document.querySelectorAll(".hk-input").forEach((el) => {
    el.addEventListener("click", () => {
      stopRecord(true);
      recordingEl = el;
      prevVal = el.value;
      el.value = "";
      el.placeholder = tr("hkRecording");
      el.classList.add("recording");
    });
    el.addEventListener("blur", () => {
      if (recordingEl === el) stopRecord(true);
    });
  });

  window.addEventListener("keydown", (e) => {
    if (!recordingEl) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") { stopRecord(true); return; }
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    const k = keyNameFromEvent(e);
    if (!k) return;
    const mods = [];
    if (e.ctrlKey) mods.push("Ctrl");
    if (e.altKey) mods.push("Alt");
    if (e.shiftKey) mods.push("Shift");
    if (e.metaKey) mods.push("Super");
    if (!mods.length && !/^F([1-9]|1[0-2])$/.test(k) && k !== "PrintScreen") return;
    recordingEl.value = [...mods, k].join("+");
    stopRecord(false);
  });

  document.querySelectorAll("[data-clear]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = $(btn.dataset.clear);
      if (recordingEl === target) stopRecord(false);
      target.value = "";
    });
  });

  $("fileNameTemplate").addEventListener("input", updateTemplatePreview);

  $("browseHist").addEventListener("click", async () => {
    const dir = await invoke("pick_folder", { initial: $("historyDirectory").value || null });
    if (dir) $("historyDirectory").value = dir;
  });
  $("openHist").addEventListener("click", () => invoke("open_dir", { which: "history" }));

  $("browseAuto").addEventListener("click", async () => {
    const dir = await invoke("pick_folder", { initial: $("autoSaveDirectory").value || null });
    if (dir) $("autoSaveDirectory").value = dir;
  });
  $("openAuto").addEventListener("click", () => invoke("open_dir", { which: "autosave" }).catch(() => {}));

  $("btnDefaults").addEventListener("click", async () => {
    const d = await invoke("default_settings");
    fillForm(d, $("autostart").checked);
  });

  $("btnCapture").addEventListener("click", () => invoke("start_capture"));
  $("btnHistory").addEventListener("click", () => invoke("open_history"));

  $("btnSave").addEventListener("click", async () => {
    try {
      const s = readForm();
      const failed = await invoke("save_settings", { settings: s });
      await invoke("set_autostart", { enabled: $("autostart").checked }).catch(() => {});
      lang = await invoke("get_lang");
      applyI18n();
      if (failed && failed.length) {
        showBanner("warn", tr("hotkeyWarn") + failed.join(", "));
      } else {
        showBanner("ok", tr("savedOk"));
      }
    } catch (err) {
      showBanner("err", tr("saveFailed") + String(err));
    }
  });

  async function boot() {
    const [l, s, auto, ver] = await Promise.all([
      invoke("get_lang"),
      invoke("get_settings"),
      invoke("get_autostart"),
      invoke("app_version"),
    ]);
    lang = l;
    $("ver").textContent = `v${ver}`;
    applyI18n();
    fillForm(s, auto);
    await win.show();
    await win.setFocus();
  }

  boot();
})();
