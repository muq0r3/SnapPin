(() => {
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;
  const win = window.__TAURI__.window.getCurrentWindow();

  let lang = "en";
  let allItems = [];
  let blobCache = new Map();
  let activeName = null;
  let observer = null;
  let toastTimer = null;

  const tr = (k, vars) => window.t(lang, k, vars);
  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 1500);
  }

  function applyI18n() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = tr(el.dataset.i18n);
    });
    $("search").placeholder = tr("searchPlaceholder");
    document.title = tr("historyTitle");
    win.setTitle(`SnapPin — ${tr("historyTitle")}`);
  }

  function fmtSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function fmtName(name) {
    if (name.startsWith("snap_") && name.length >= 20) {
      return `${name.slice(5, 9)}-${name.slice(9, 11)}-${name.slice(11, 13)} ${name.slice(14, 16)}:${name.slice(16, 18)}:${name.slice(18, 20)}`;
    }
    return name;
  }

  async function loadUrl(name) {
    if (blobCache.has(name)) return blobCache.get(name);
    const bytes = await invoke("history_get", { name });
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
    blobCache.set(name, url);
    return url;
  }

  function clearCache() {
    for (const url of blobCache.values()) URL.revokeObjectURL(url);
    blobCache.clear();
  }

  function renderGrid() {
    const q = $("search").value.trim().toLowerCase();
    const list = allItems.filter((it) => {
      if (!q) return true;
      return it.name.toLowerCase().includes(q) || fmtName(it.name).toLowerCase().includes(q);
    });

    const totalBytes = list.reduce((acc, it) => acc + it.size, 0);
    $("meta").textContent = list.length ? tr("itemCount", { n: list.length, size: fmtSize(totalBytes) }) : "";
    $("empty").style.display = list.length ? "none" : "block";
    $("btnClear").disabled = !allItems.length;

    const grid = $("grid");
    grid.innerHTML = "";
    if (observer) observer.disconnect();
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const img = entry.target;
        observer.unobserve(img);
        loadUrl(img.dataset.name).then((u) => { img.src = u; }).catch(() => {});
      }
    }, { rootMargin: "200px" });

    for (const item of list) {
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = `
        <div class="thumb-wrap"><img data-name="${item.name}" alt="" /></div>
        <div class="card-info"><span>${fmtName(item.name)}</span><span>${fmtSize(item.size)}</span></div>
        <div class="card-acts">
          <button class="btn primary sm" data-act="pin">${tr("actPinShort")}</button>
          <button class="btn sm" data-act="copy">${tr("actCopyShort")}</button>
          <button class="btn sm" data-act="save">${tr("actSaveShort")}</button>
          <button class="btn sm danger" data-act="del">${tr("actDeleteShort")}</button>
        </div>
      `;
      const img = card.querySelector("img");
      observer.observe(img);
      card.querySelector(".thumb-wrap").addEventListener("click", () => openLightbox(item.name));
      card.querySelector("[data-act='pin']").addEventListener("click", () => invoke("history_pin", { name: item.name }));
      card.querySelector("[data-act='copy']").addEventListener("click", async () => {
        await invoke("history_copy", { name: item.name });
        showToast(tr("copied"));
      });
      card.querySelector("[data-act='save']").addEventListener("click", async () => {
        const ok = await invoke("history_save", { name: item.name });
        if (ok) showToast(tr("saved"));
      });
      card.querySelector("[data-act='del']").addEventListener("click", async () => {
        await invoke("history_delete", { name: item.name });
        allItems = allItems.filter((x) => x.name !== item.name);
        renderGrid();
      });
      grid.appendChild(card);
    }
  }

  async function openLightbox(name) {
    activeName = name;
    $("lbImg").src = await loadUrl(name);
    $("lightbox").classList.add("open");
  }

  function closeLightbox() {
    activeName = null;
    $("lightbox").classList.remove("open");
  }

  $("lightbox").addEventListener("click", (e) => {
    if (e.target === $("lightbox")) closeLightbox();
  });
  $("lbPin").addEventListener("click", () => activeName && invoke("history_pin", { name: activeName }));
  $("lbCopy").addEventListener("click", async () => {
    if (!activeName) return;
    await invoke("history_copy", { name: activeName });
    showToast(tr("copied"));
  });
  $("lbSave").addEventListener("click", async () => {
    if (!activeName) return;
    const ok = await invoke("history_save", { name: activeName });
    if (ok) showToast(tr("saved"));
  });
  $("lbDelete").addEventListener("click", async () => {
    if (!activeName) return;
    const n = activeName;
    closeLightbox();
    await invoke("history_delete", { name: n });
    allItems = allItems.filter((x) => x.name !== n);
    renderGrid();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (activeName) closeLightbox();
      else win.close();
    }
  });

  async function refresh() {
    clearCache();
    const res = await invoke("history_list");
    allItems = res.items || [];
    renderGrid();
  }

  $("search").addEventListener("input", renderGrid);
  $("btnRefresh").addEventListener("click", refresh);
  $("btnOpenDir").addEventListener("click", () => invoke("open_dir", { which: "history" }));
  $("btnPinFile").addEventListener("click", () => invoke("pick_pin_file"));
  $("btnClear").addEventListener("click", async () => {
    if (!allItems.length) return;
    if (!confirm(tr("confirmClear"))) return;
    await invoke("history_clear");
    allItems = [];
    clearCache();
    renderGrid();
  });

  async function boot() {
    lang = await invoke("get_lang");
    applyI18n();
    await refresh();
    await win.show();
    await win.setFocus();

    listen("settings-changed", async () => {
      lang = await invoke("get_lang");
      applyI18n();
      refresh();
    });
  }

  boot();
})();
