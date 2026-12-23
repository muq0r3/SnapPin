(() => {
  const { invoke } = window.__TAURI__.core;
  const win = window.__TAURI__.window.getCurrentWindow();

  const HK_FIELDS = ["captureHotkey", "pinHotkey", "togglePinsHotkey"];
  const isMac = /mac/i.test(navigator.platform || navigator.userAgent);

  let lang = "en";
  let defaults = null;
  let state = null;
  let failedHotkeys = new Set();
  let dupFields = new Set();
  let recordingField = null;
  let saveTimer = null;

  const tr = (k) => window.t(lang, k);
  const $ = (id) => document.getElementById(id);

  function getPresets() {
    const def = defaults || {
      captureHotkey: isMac ? "Ctrl+Cmd+A" : "Ctrl+Alt+A",
      pinHotkey: isMac ? "Ctrl+Cmd+P" : "Ctrl+Alt+P",
      togglePinsHotkey: isMac ? "Ctrl+Cmd+H" : "Ctrl+Alt+H",
    };
    return [
      { id: "snipaste", labelKey: "hkPresetSnipaste", values: { captureHotkey: "F1", pinHotkey: "F3", togglePinsHotkey: "Shift+F3" } },
      { id: "default", labelKey: "hkPresetDefault", values: { captureHotkey: def.captureHotkey, pinHotkey: def.pinHotkey, togglePinsHotkey: def.togglePinsHotkey } },
      { id: "alt", labelKey: "hkPresetAlt", values: { captureHotkey: "Alt+A", pinHotkey: "Alt+P", togglePinsHotkey: "Alt+H" } },
    ];
  }

  function displayToken(tok) {
    if (isMac) {
      if (tok === "Super" || tok === "Cmd" || tok === "Command") return "⌘";
      if (tok === "Alt") return "⌥";
      if (tok === "Shift") return "⇧";
      if (tok === "Ctrl") return "⌃";
    } else if (tok === "Super") {
      return "Win";
    }
    return tok;
  }

  function renderCaps(box, shortcut, liveMods) {
    box.innerHTML = "";
    if (liveMods !== null) {
      if (liveMods.length) {
        liveMods.forEach((m) => {
          const cap = document.createElement("span");
          cap.className = "cap";
          cap.textContent = displayToken(m);
          box.appendChild(cap);
          const plus = document.createElement("span");
          plus.className = "plus";
          plus.textContent = "+";
          box.appendChild(plus);
        });
      }
      const ph = document.createElement("span");
      ph.className = "placeholder";
      ph.textContent = tr("hkRecording");
      box.appendChild(ph);
      return;
    }

    if (!shortcut) {
      const ph = document.createElement("span");
      ph.className = "placeholder";
      ph.textContent = tr("hkNotSet");
      box.appendChild(ph);
      return;
    }

    const parts = shortcut.split("+").filter(Boolean);
    parts.forEach((p, i) => {
      if (i > 0) {
        const plus = document.createElement("span");
        plus.className = "plus";
        plus.textContent = "+";
        box.appendChild(plus);
      }
      const cap = document.createElement("span");
      cap.className = "cap";
      cap.textContent = displayToken(p);
      box.appendChild(cap);
    });
  }

  function renderHotkeys() {
    if (!state) return;
    // Detect local duplicates
    dupFields.clear();
    const seen = new Map();
    for (const f of HK_FIELDS) {
      const v = (state[f] || "").trim().toLowerCase();
      if (!v) continue;
      if (seen.has(v)) {
        dupFields.add(seen.get(v));
        dupFields.add(f);
      } else {
        seen.set(v, f);
      }
    }

    for (const f of HK_FIELDS) {
      const val = state[f] || "";
      const box = $(`hk-${f}`);
      const stEl = document.querySelector(`[data-status="${f}"]`);
      const isRec = recordingField === f;
      const isDup = dupFields.has(f);
      const isFail = val && failedHotkeys.has(val);

      box.classList.toggle("recording", isRec);
      box.classList.toggle("conflict", !isRec && (isDup || isFail));
      if (!isRec) renderCaps(box, val, null);

      if (isRec) {
        stEl.className = "hk-status off";
        stEl.textContent = tr("hkRecording");
      } else if (!val) {
        stEl.className = "hk-status off";
        stEl.textContent = tr("hkStatusOff");
      } else if (isDup) {
        stEl.className = "hk-status err";
        stEl.textContent = `✕ ${tr("hkStatusDup")}`;
      } else if (isFail) {
        stEl.className = "hk-status err";
        stEl.textContent = `✕ ${tr("hkStatusConflict")}`;
      } else {
        stEl.className = "hk-status ok";
        stEl.textContent = `✓ ${tr("hkStatusOk")}`;
      }
    }

    // Highlight active preset
    const presetsEl = $("presets");
    presetsEl.innerHTML = "";
    for (const p of getPresets()) {
      const match = HK_FIELDS.every((f) => (state[f] || "").toLowerCase() === p.values[f].toLowerCase());
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-btn" + (match ? " active" : "");
      btn.textContent = tr(p.labelKey);
      btn.addEventListener("click", () => {
        stopRecording(false);
        Object.assign(state, p.values);
        persist(true);
      });
      presetsEl.appendChild(btn);
    }
  }

  function setSaveState(cls, msg) {
    const el = $("saveState");
    el.className = cls || "";
    el.textContent = msg || "";
  }

  async function persist(immediate = false) {
    clearTimeout(saveTimer);
    const run = async () => {
      readNonHotkeyFields();
      renderHotkeys();
      if (dupFields.size > 0) {
        setSaveState("err", tr("hkStatusDup"));
        return;
      }
      try {
        const failed = await invoke("save_settings", { settings: state });
        failedHotkeys = new Set(failed || []);
        lang = await invoke("get_lang");
        applyI18n();
        renderHotkeys();
        if (failedHotkeys.size > 0) {
          setSaveState("err", tr("hkStatusConflict"));
        } else {
          setSaveState("ok", `✓ ${tr("savedOk")}`);
        }
      } catch (err) {
        setSaveState("err", tr("saveFailed") + String(err));
      }
    };
    if (immediate) await run();
    else saveTimer = setTimeout(run, 300);
  }

  function applyI18n() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = tr(el.dataset.i18n);
    });
    $("historyDirectory").placeholder = tr("historyDirPlaceholder");
    $("autoSaveDirectory").placeholder = tr("autoSaveDirPlaceholder");
    document.querySelectorAll("[data-reset]").forEach((b) => (b.title = tr("hkResetOne")));
    document.querySelectorAll("[data-clear]").forEach((b) => (b.title = tr("hkClear")));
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
    state = { ...s };
    $("language").value = s.language || "auto";
    $("autostart").checked = !!autostartOn;
    $("defaultAction").value = s.defaultAction || "pin";
    $("copyOnPin").checked = !!s.copyOnPin;
    $("showMagnifier").checked = !!s.showMagnifier;
    $("detectWindows").checked = !!s.detectWindows;
    $("historyDirectory").value = s.historyDirectory || "";
    $("historyLimit").value = String(s.historyLimit ?? 50);
    $("autoSaveDirectory").value = s.autoSaveDirectory || "";
    $("fileNameTemplate").value = s.fileNameTemplate || "SnapPin_%Y%m%d_%H%M%S";
    updateTemplatePreview();
    renderHotkeys();
  }

  function readNonHotkeyFields() {
    state.language = $("language").value;
    state.defaultAction = $("defaultAction").value;
    state.copyOnPin = $("copyOnPin").checked;
    state.showMagnifier = $("showMagnifier").checked;
    state.detectWindows = $("detectWindows").checked;
    state.historyDirectory = $("historyDirectory").value.trim();
    state.historyLimit = Math.max(0, Math.min(1000, parseInt($("historyLimit").value, 10) || 0));
    state.autoSaveDirectory = $("autoSaveDirectory").value.trim();
    state.fileNameTemplate = $("fileNameTemplate").value.trim() || "SnapPin_%Y%m%d_%H%M%S";
  }

  // Hotkey recording (suspends OS global shortcuts while recording!)
  function keyNameFromEvent(e) {
    const code = e.code || "";
    if (code.startsWith("Key")) return code.slice(3);
    if (code.startsWith("Digit")) return code.slice(5);
    if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    const special = {
      Space: "Space", Tab: "Tab", Enter: "Enter", Insert: "Insert",
      Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
      PrintScreen: "PrintScreen",
      ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
      Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
      Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backquote: "`",
    };
    return special[code] || null;
  }

  function modsFromEvent(e) {
    const mods = [];
    if (e.ctrlKey) mods.push("Ctrl");
    if (e.altKey) mods.push("Alt");
    if (e.shiftKey) mods.push("Shift");
    if (e.metaKey) mods.push(isMac ? "Cmd" : "Super");
    return mods;
  }

  async function startRecording(field) {
    if (recordingField === field) {
      await stopRecording(true);
      return;
    }
    recordingField = field;
    await invoke("suspend_hotkeys");
    renderHotkeys();
    renderCaps($(`hk-${field}`), "", []);
  }

  async function stopRecording(resume) {
    if (!recordingField) return;
    recordingField = null;
    if (resume) {
      const failed = await invoke("resume_hotkeys");
      failedHotkeys = new Set(failed || []);
    }
    renderHotkeys();
  }

  for (const f of HK_FIELDS) {
    $(`hk-${f}`).addEventListener("click", () => startRecording(f));
  }

  document.querySelectorAll("[data-clear]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const f = btn.dataset.clear;
      if (recordingField === f) recordingField = null;
      state[f] = "";
      await persist(true);
    });
  });

  document.querySelectorAll("[data-reset]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const f = btn.dataset.reset;
      if (recordingField === f) recordingField = null;
      if (defaults) state[f] = defaults[f];
      await persist(true);
    });
  });

  window.addEventListener("keydown", async (e) => {
    if (!recordingField) return;
    e.preventDefault();
    e.stopPropagation();

    const field = recordingField;
    if (e.key === "Escape") {
      await stopRecording(true);
      return;
    }
    if ((e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      recordingField = null;
      state[field] = "";
      await persist(true);
      return;
    }

    const mods = modsFromEvent(e);
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) {
      renderCaps($(`hk-${field}`), "", mods);
      return;
    }

    const k = keyNameFromEvent(e);
    if (!k) return;
    const isSingleAllowed = /^F([1-9]|1[0-2])$/.test(k) || k === "PrintScreen";
    if (!mods.length && !isSingleAllowed) return;

    recordingField = null;
    state[field] = [...mods, k].join("+");
    await persist(true);
  });

  window.addEventListener("keyup", (e) => {
    if (!recordingField) return;
    renderCaps($(`hk-${recordingField}`), "", modsFromEvent(e));
  });

  window.addEventListener("blur", () => {
    if (recordingField) stopRecording(true);
  });

  // Auto-save other settings immediately on change
  ["language", "defaultAction", "copyOnPin", "showMagnifier", "detectWindows"].forEach((id) => {
    $(id).addEventListener("change", () => persist(true));
  });
  ["historyDirectory", "historyLimit", "autoSaveDirectory", "fileNameTemplate"].forEach((id) => {
    $(id).addEventListener("input", () => {
      if (id === "fileNameTemplate") updateTemplatePreview();
      persist(false);
    });
  });

  $("autostart").addEventListener("change", async () => {
    try {
      await invoke("set_autostart", { enabled: $("autostart").checked });
      setSaveState("ok", `✓ ${tr("savedOk")}`);
    } catch (err) {
      setSaveState("err", String(err));
    }
  });

  $("browseHist").addEventListener("click", async () => {
    const dir = await invoke("pick_folder", { initial: $("historyDirectory").value || null });
    if (dir) { $("historyDirectory").value = dir; persist(true); }
  });
  $("openHist").addEventListener("click", () => invoke("open_dir", { which: "history" }));

  $("browseAuto").addEventListener("click", async () => {
    const dir = await invoke("pick_folder", { initial: $("autoSaveDirectory").value || null });
    if (dir) { $("autoSaveDirectory").value = dir; persist(true); }
  });
  $("openAuto").addEventListener("click", () => invoke("open_dir", { which: "autosave" }).catch(() => {}));

  $("btnDefaults").addEventListener("click", async () => {
    await stopRecording(false);
    fillForm(defaults, $("autostart").checked);
    await persist(true);
  });
  $("btnCapture").addEventListener("click", () => invoke("start_capture"));
  $("btnHistory").addEventListener("click", () => invoke("open_history"));

  async function boot() {
    const [l, s, d, auto, ver] = await Promise.all([
      invoke("get_lang"),
      invoke("get_settings"),
      invoke("default_settings"),
      invoke("get_autostart"),
      invoke("app_version"),
    ]);
    lang = l;
    defaults = d;
    $("ver").textContent = `v${ver}`;
    applyI18n();
    fillForm(s, auto);
    await win.show();
    await win.setFocus();
  }

  boot();
})();
