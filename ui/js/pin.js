(() => {
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;
  const win = window.__TAURI__.window.getCurrentWindow();

  const wrap = document.getElementById("wrap");
  const canvas = document.getElementById("view");
  const ctx = canvas.getContext("2d");
  const badge = document.getElementById("badge");

  let lang = "en";
  let img = null;
  let zoom = 1.0;
  let opacity = 1.0;
  let rot = 0; // 0, 90, 180, 270
  let flipH = false;
  let flipV = false;
  let locked = false;
  let topmost = true;
  let clickThrough = false;
  let border = true;
  let badgeTimer = null;

  const tr = (k) => window.t(lang, k);

  function showBadge(text) {
    badge.textContent = text;
    badge.classList.add("show");
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => badge.classList.remove("show"), 1300);
  }

  function orientedSize() {
    if (!img) return [100, 100];
    return rot % 180 === 0 ? [img.naturalWidth, img.naturalHeight] : [img.naturalHeight, img.naturalWidth];
  }

  function draw() {
    if (!img) return;
    const [ow, oh] = orientedSize();
    canvas.width = ow;
    canvas.height = oh;
    ctx.clearRect(0, 0, ow, oh);
    ctx.save();
    ctx.translate(ow / 2, oh / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();
    canvas.style.opacity = String(opacity);
    wrap.classList.toggle("locked", locked);
    wrap.classList.toggle("no-border", !border);
  }

  async function applySize(keepCenter = true) {
    const [ow, oh] = orientedSize();
    const w = Math.max(24, Math.round(ow * zoom));
    const h = Math.max(24, Math.round(oh * zoom));
    await invoke("pin_resize", { label: win.label, width: w, height: h, keepCenter });
  }

  function exportRGBA() {
    draw();
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    return { data, w: canvas.width, h: canvas.height };
  }

  async function copyImage() {
    const { data, w, h } = exportRGBA();
    await invoke("copy_rgba", data, { headers: { "x-w": String(w), "x-h": String(h) } });
    showBadge(tr("copied"));
  }

  async function saveImage() {
    const { data, w, h } = exportRGBA();
    await invoke("save_rgba", data, { headers: { "x-w": String(w), "x-h": String(h) } });
  }

  async function duplicatePin() {
    const { data, w, h } = exportRGBA();
    await invoke("pin_rgba", data, { headers: { "x-w": String(w), "x-h": String(h) } });
  }

  async function setOpacity(val) {
    opacity = Math.max(0.15, Math.min(1.0, Math.round(val * 100) / 100));
    canvas.style.opacity = String(opacity);
    showBadge(`${tr("opacity")} ${Math.round(opacity * 100)}%`);
  }

  async function runAction(act) {
    if (act === "copy") return copyImage();
    if (act === "save") return saveImage();
    if (act === "dup") return duplicatePin();
    if (act === "rot_cw") { rot = (rot + 90) % 360; draw(); await applySize(true); return; }
    if (act === "rot_ccw") { rot = (rot + 270) % 360; draw(); await applySize(true); return; }
    if (act === "flip_h") { flipH = !flipH; draw(); return; }
    if (act === "flip_v") { flipV = !flipV; draw(); return; }
    if (act === "reset") {
      zoom = 1.0; opacity = 1.0; rot = 0; flipH = false; flipV = false;
      draw(); await applySize(true); showBadge(tr("resetDone")); return;
    }
    if (act.startsWith("op:")) {
      const pct = parseInt(act.slice(3), 10) || 100;
      await setOpacity(pct / 100);
      return;
    }
    if (act === "topmost") {
      topmost = !topmost;
      await win.setAlwaysOnTop(topmost);
      showBadge(tr(topmost ? "topOn" : "topOff"));
      return;
    }
    if (act === "lock") {
      locked = !locked;
      wrap.classList.toggle("locked", locked);
      showBadge(tr(locked ? "lockedOn" : "lockedOff"));
      return;
    }
    if (act === "clickthrough") {
      clickThrough = !clickThrough;
      await win.setIgnoreCursorEvents(clickThrough);
      showBadge(tr(clickThrough ? "clickThroughOn" : "clickThroughOff"));
      return;
    }
    if (act === "border") {
      border = !border;
      wrap.classList.toggle("no-border", !border);
      return;
    }
    if (act === "close") {
      await win.destroy();
    }
  }

  wrap.addEventListener("mousedown", (e) => {
    if (e.button === 0 && e.detail === 1 && !locked) {
      win.startDragging();
    }
  });

  wrap.addEventListener("dblclick", () => {
    win.destroy();
  });

  wrap.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    invoke("pin_context_menu", {
      label: win.label,
      topmost,
      locked,
      clickThrough,
      border,
      opacityPct: Math.round(opacity * 100),
      zoomPct: Math.round(zoom * 100),
    });
  });

  window.addEventListener("wheel", (e) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    if (e.ctrlKey || e.metaKey) {
      setOpacity(opacity + dir * 0.05);
    } else {
      const factor = dir > 0 ? 1.1 : 1 / 1.1;
      zoom = Math.max(0.15, Math.min(5.0, zoom * factor));
      applySize(true);
      showBadge(`${tr("zoom")} ${Math.round(zoom * 100)}%`);
    }
  }, { passive: false });

  window.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (e.key === "Escape") { win.destroy(); return; }
    if (mod && k === "c") { e.preventDefault(); runAction("copy"); return; }
    if (mod && k === "s") { e.preventDefault(); runAction("save"); return; }
    if (mod && k === "d") { e.preventDefault(); runAction("dup"); return; }
    if (!mod && k === "r") { runAction(e.shiftKey ? "rot_ccw" : "rot_cw"); return; }
    if (!mod && k === "h") { runAction("flip_h"); return; }
    if (!mod && k === "v") { runAction("flip_v"); return; }
    if (!mod && k === "0") { runAction("reset"); return; }
    if (!mod && k === "l") { runAction("lock"); return; }
    if (!mod && k === "t") { runAction("topmost"); return; }
    if (!mod && k === "b") { runAction("border"); return; }
    if (!mod && k === "x") { runAction("clickthrough"); return; }
    if (!mod && (e.key === "+" || e.key === "=")) { zoom = Math.min(5, zoom * 1.1); applySize(true); showBadge(`${tr("zoom")} ${Math.round(zoom * 100)}%`); return; }
    if (!mod && e.key === "-") { zoom = Math.max(0.15, zoom / 1.1); applySize(true); showBadge(`${tr("zoom")} ${Math.round(zoom * 100)}%`); return; }

    if (!locked && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      invoke("pin_nudge", { label: win.label, dx, dy });
    }
  });

  async function boot() {
    lang = await invoke("get_lang");
    const pngBytes = await invoke("pin_image", { label: win.label });
    const blob = new Blob([pngBytes], { type: "image/png" });
    const url = URL.createObjectURL(blob);
    img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    URL.revokeObjectURL(url);
    draw();
    await win.show();

    listen("pin-action", (e) => runAction(e.payload));
    listen("pins-click-through-off", () => {
      if (clickThrough) {
        clickThrough = false;
        showBadge(tr("clickThroughOff"));
      }
    });
    listen("settings-changed", async () => {
      lang = await invoke("get_lang");
    });
  }

  boot().catch(() => win.destroy());
})();
