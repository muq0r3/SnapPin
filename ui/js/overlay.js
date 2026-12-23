(() => {
  const { invoke } = window.__TAURI__.core;
  const win = window.__TAURI__.window.getCurrentWindow();

  const canvas = document.getElementById("view");
  const ctx = canvas.getContext("2d");
  const hintEl = document.getElementById("hint");
  const dimEl = document.getElementById("dim");
  const magEl = document.getElementById("mag");
  const magCanvas = document.getElementById("magCanvas");
  const magCtx = magCanvas.getContext("2d");
  const magPos = document.getElementById("magPos");
  const magSwatch = document.getElementById("magSwatch");
  const magHex = document.getElementById("magHex");
  const magRgb = document.getElementById("magRgb");
  const toolbarEl = document.getElementById("toolbar");
  const subBarEl = document.getElementById("subBar");
  const textEditor = document.getElementById("textEditor");
  const toastEl = document.getElementById("toast");

  const COLORS = ["#ff453a", "#ff9f0a", "#ffd60a", "#30d158", "#0a84ff", "#bf5af2", "#ffffff", "#111111"];
  const SIZES = [
    { stroke: 2, font: 16, dot: 5 },
    { stroke: 4, font: 22, dot: 8 },
    { stroke: 7, font: 30, dot: 11 },
    { stroke: 12, font: 40, dot: 14 },
  ];
  const TOOL_TIPS = {
    select: "toolSelect", rect: "toolRect", ellipse: "toolEllipse", line: "toolLine",
    arrow: "toolArrow", pen: "toolPen", highlight: "toolHighlight", mosaic: "toolMosaic",
    step: "toolStep", text: "toolText",
  };

  let index = 0;
  let info = null;
  let lang = "en";
  let W = 0, H = 0, scale = 1;

  // Base screenshot & pre-pixelated version for crisp reversible mosaic brush
  let baseCanvas = null, baseCtx = null, basePixels = null;
  let mosaicCanvas = null, mosaicMask = null;

  // Selection & annotation state
  let sel = null;          // { x, y, w, h } in image pixels
  let hoverWin = null;     // detected window rect
  let tool = "select";
  let color = COLORS[0];
  let sizeIdx = 1;
  let items = [];
  let undoStack = [];
  let redoStack = [];
  let selectedIdx = -1;
  let stepCounter = 1;

  // Interaction state
  let mode = null;         // 'select-new' | 'move-sel' | 'resize-sel' | 'draw' | 'move-item'
  let resizeHandle = null; // 'nw','n','ne','e','se','s','sw','w'
  let startPt = null;
  let startSel = null;
  let draftItem = null;
  let dragStartItem = null;
  let cursorImg = { x: 0, y: 0 };
  let cursorCss = { x: 0, y: 0 };
  let altDown = false;
  let shiftDown = false;
  let editingTextPos = null;
  let toastTimer = null;
  let finishing = false;

  const tr = (k) => window.t(lang, k);

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  function toImg(clientX, clientY) {
    const rw = window.innerWidth || 1;
    const rh = window.innerHeight || 1;
    return {
      x: Math.max(0, Math.min(W, Math.round((clientX * W) / rw))),
      y: Math.max(0, Math.min(H, Math.round((clientY * H) / rh))),
    };
  }
  function toCssX(ix) { return (ix * (window.innerWidth || 1)) / (W || 1); }
  function toCssY(iy) { return (iy * (window.innerHeight || 1)) / (H || 1); }

  function normRect(x1, y1, x2, y2) {
    const x = Math.max(0, Math.min(x1, x2));
    const y = Math.max(0, Math.min(y1, y2));
    const xEnd = Math.min(W, Math.max(x1, x2));
    const yEnd = Math.min(H, Math.max(y1, y2));
    return { x, y, w: xEnd - x, h: yEnd - y };
  }

  function pushUndo() {
    undoStack.push(JSON.stringify(items));
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(JSON.stringify(items));
    items = JSON.parse(undoStack.pop());
    selectedIdx = -1;
    recalcStepCounter();
    render();
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(JSON.stringify(items));
    items = JSON.parse(redoStack.pop());
    selectedIdx = -1;
    recalcStepCounter();
    render();
  }

  function recalcStepCounter() {
    let max = 0;
    for (const it of items) if (it.type === "step" && it.num > max) max = it.num;
    stepCounter = max + 1;
  }

  function buildMosaicSource() {
    const block = Math.max(10, Math.round(12 * scale));
    const sw = Math.max(1, Math.ceil(W / block));
    const sh = Math.max(1, Math.ceil(H / block));
    const small = document.createElement("canvas");
    small.width = sw; small.height = sh;
    const sctx = small.getContext("2d");
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(baseCanvas, 0, 0, sw, sh);

    mosaicCanvas = document.createElement("canvas");
    mosaicCanvas.width = W; mosaicCanvas.height = H;
    const mctx = mosaicCanvas.getContext("2d");
    mctx.imageSmoothingEnabled = false;
    mctx.drawImage(small, 0, 0, W, H);

    mosaicMask = document.createElement("canvas");
    mosaicMask.width = W; mosaicMask.height = H;
  }

  function drawArrow(c, x1, y1, x2, y2, width, col) {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const angle = Math.atan2(dy, dx);
    const headLen = Math.max(12 * scale, width * 4.2);
    const headAngle = Math.PI / 7;

    c.save();
    c.strokeStyle = col;
    c.fillStyle = col;
    c.lineWidth = width;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2 - Math.cos(angle) * headLen * 0.65, y2 - Math.sin(angle) * headLen * 0.65);
    c.stroke();

    c.beginPath();
    c.moveTo(x2, y2);
    c.lineTo(x2 - headLen * Math.cos(angle - headAngle), y2 - headLen * Math.sin(angle - headAngle));
    c.lineTo(x2 - headLen * 0.72 * Math.cos(angle), y2 - headLen * 0.72 * Math.sin(angle));
    c.lineTo(x2 - headLen * Math.cos(angle + headAngle), y2 - headLen * Math.sin(angle + headAngle));
    c.closePath();
    c.fill();
    c.restore();
  }

  function drawAnnotations(c, list, ox = 0, oy = 0) {
    // Pass 1: mosaic strokes (drawn directly over the screenshot before vector annotations)
    const mosaics = list.filter((it) => it.type === "mosaic" && it.points.length);
    if (mosaics.length && mosaicCanvas) {
      const mctx = mosaicMask.getContext("2d");
      mctx.clearRect(0, 0, W, H);
      mctx.save();
      mctx.globalCompositeOperation = "source-over";
      mctx.lineCap = "round";
      mctx.lineJoin = "round";
      mctx.strokeStyle = "#fff";
      for (const it of mosaics) {
        mctx.lineWidth = it.size * 3.8 * scale;
        mctx.beginPath();
        mctx.moveTo(it.points[0][0], it.points[0][1]);
        for (let i = 1; i < it.points.length; i++) mctx.lineTo(it.points[i][0], it.points[i][1]);
        if (it.points.length === 1) mctx.lineTo(it.points[0][0] + 0.1, it.points[0][1]);
        mctx.stroke();
      }
      mctx.globalCompositeOperation = "source-in";
      mctx.drawImage(mosaicCanvas, 0, 0);
      mctx.restore();
      c.drawImage(mosaicMask, -ox, -oy);
    }

    // Pass 2: all other annotations
    for (const it of list) {
      if (it.type === "mosaic") continue;
      c.save();
      c.translate(-ox, -oy);
      const sw = it.size * scale;
      c.strokeStyle = it.color;
      c.fillStyle = it.color;
      c.lineWidth = sw;
      c.lineCap = "round";
      c.lineJoin = "round";

      if (it.type === "pen" || it.type === "highlight") {
        if (it.type === "highlight") {
          c.globalAlpha = 0.38;
          c.lineWidth = sw * 4.2;
        }
        if (it.points.length) {
          c.beginPath();
          c.moveTo(it.points[0][0], it.points[0][1]);
          for (let i = 1; i < it.points.length; i++) c.lineTo(it.points[i][0], it.points[i][1]);
          if (it.points.length === 1) c.lineTo(it.points[0][0] + 0.1, it.points[0][1]);
          c.stroke();
        }
      } else if (it.type === "line") {
        c.beginPath();
        c.moveTo(it.x1, it.y1);
        c.lineTo(it.x2, it.y2);
        c.stroke();
      } else if (it.type === "arrow") {
        drawArrow(c, it.x1, it.y1, it.x2, it.y2, sw, it.color);
      } else if (it.type === "rect") {
        c.strokeRect(it.x, it.y, it.w, it.h);
      } else if (it.type === "ellipse") {
        c.beginPath();
        c.ellipse(it.x + it.w / 2, it.y + it.h / 2, Math.abs(it.w) / 2, Math.abs(it.h) / 2, 0, 0, Math.PI * 2);
        c.stroke();
      } else if (it.type === "step") {
        const r = Math.max(12, (it.size + 11)) * scale;
        c.shadowColor = "rgba(0,0,0,0.45)";
        c.shadowBlur = 6 * scale;
        c.shadowOffsetY = 2 * scale;
        c.beginPath();
        c.arc(it.x, it.y, r, 0, Math.PI * 2);
        c.fill();
        c.shadowColor = "transparent";
        c.lineWidth = 2 * scale;
        c.strokeStyle = "#fff";
        c.stroke();
        c.fillStyle = it.color === "#ffffff" || it.color === "#ffd60a" ? "#111" : "#fff";
        c.font = `700 ${Math.round(r * 1.15)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(String(it.num), it.x, it.y + scale * 0.5);
      } else if (it.type === "text") {
        const fs = it.fontSize * scale;
        c.font = `600 ${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
        c.textBaseline = "top";
        c.shadowColor = "rgba(0,0,0,0.65)";
        c.shadowBlur = 4 * scale;
        const lines = it.text.split("\n");
        const lh = fs * 1.25;
        for (let i = 0; i < lines.length; i++) {
          c.fillText(lines[i], it.x, it.y + i * lh);
        }
      }
      c.restore();
    }
  }

  function itemBounds(it) {
    const pad = 8 * scale;
    if (it.type === "pen" || it.type === "highlight" || it.type === "mosaic") {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [x, y] of it.points) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
    }
    if (it.type === "line" || it.type === "arrow") {
      return {
        x: Math.min(it.x1, it.x2) - pad,
        y: Math.min(it.y1, it.y2) - pad,
        w: Math.abs(it.x2 - it.x1) + pad * 2,
        h: Math.abs(it.y2 - it.y1) + pad * 2,
      };
    }
    if (it.type === "rect" || it.type === "ellipse") {
      return { x: it.x - pad, y: it.y - pad, w: it.w + pad * 2, h: it.h + pad * 2 };
    }
    if (it.type === "step") {
      const r = Math.max(12, it.size + 11) * scale + 4;
      return { x: it.x - r, y: it.y - r, w: r * 2, h: r * 2 };
    }
    if (it.type === "text") {
      const fs = it.fontSize * scale;
      ctx.save();
      ctx.font = `600 ${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
      const lines = it.text.split("\n");
      let mw = 20;
      for (const l of lines) mw = Math.max(mw, ctx.measureText(l).width);
      ctx.restore();
      return { x: it.x - 4, y: it.y - 4, w: mw + 8, h: lines.length * fs * 1.25 + 8 };
    }
    return { x: 0, y: 0, w: 0, h: 0 };
  }

  function hitItem(pt) {
    for (let i = items.length - 1; i >= 0; i--) {
      const b = itemBounds(items[i]);
      if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) return i;
    }
    return -1;
  }

  function moveItem(it, orig, dx, dy) {
    if (it.points) {
      it.points = orig.points.map(([x, y]) => [x + dx, y + dy]);
    } else if ("x1" in it) {
      it.x1 = orig.x1 + dx; it.y1 = orig.y1 + dy;
      it.x2 = orig.x2 + dx; it.y2 = orig.y2 + dy;
    } else {
      it.x = orig.x + dx; it.y = orig.y + dy;
    }
  }

  function handlePositions(r) {
    const mx = r.x + r.w / 2, my = r.y + r.h / 2;
    return [
      ["nw", r.x, r.y], ["n", mx, r.y], ["ne", r.x + r.w, r.y],
      ["e", r.x + r.w, my], ["se", r.x + r.w, r.y + r.h],
      ["s", mx, r.y + r.h], ["sw", r.x, r.y + r.h], ["w", r.x, my],
    ];
  }

  function hitHandle(pt) {
    if (!sel) return null;
    const tol = 8 * scale;
    for (const [name, hx, hy] of handlePositions(sel)) {
      if (Math.abs(pt.x - hx) <= tol && Math.abs(pt.y - hy) <= tol) return name;
    }
    return null;
  }

  function insideRect(pt, r) {
    return r && pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h;
  }

  function render() {
    if (!baseCanvas) return;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(baseCanvas, 0, 0);

    const activeRect = sel || (!altDown ? hoverWin : null);

    // Dim outside active selection
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.48)";
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    if (activeRect && activeRect.w > 0 && activeRect.h > 0) {
      ctx.rect(activeRect.x, activeRect.y, activeRect.w, activeRect.h);
    }
    ctx.fill("evenodd");
    ctx.restore();

    if (sel && sel.w > 0 && sel.h > 0) {
      // Clip annotations to selection
      ctx.save();
      ctx.beginPath();
      ctx.rect(sel.x, sel.y, sel.w, sel.h);
      ctx.clip();
      const all = draftItem ? [...items, draftItem] : items;
      drawAnnotations(ctx, all, 0, 0);

      // Selected item highlight box
      if (tool === "select" && selectedIdx >= 0 && items[selectedIdx]) {
        const b = itemBounds(items[selectedIdx]);
        ctx.strokeStyle = "#3b82f6";
        ctx.lineWidth = 1.5 * scale;
        ctx.setLineDash([5 * scale, 4 * scale]);
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        ctx.setLineDash([]);
      }
      ctx.restore();

      // Selection border & 8 handles
      ctx.save();
      ctx.strokeStyle = "#4c8dff";
      ctx.lineWidth = Math.max(1.5, 1.5 * scale);
      ctx.strokeRect(sel.x + 0.5, sel.y + 0.5, sel.w - 1, sel.h - 1);
      const hs = 4.5 * scale;
      for (const [, hx, hy] of handlePositions(sel)) {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#4c8dff";
        ctx.lineWidth = 1.5 * scale;
        ctx.fillRect(hx - hs, hy - hs, hs * 2, hs * 2);
        ctx.strokeRect(hx - hs, hy - hs, hs * 2, hs * 2);
      }
      ctx.restore();

      // Size pill
      dimEl.style.display = "block";
      dimEl.textContent = `${Math.round(sel.w)} × ${Math.round(sel.h)} px`;
      const lx = Math.max(8, Math.min(window.innerWidth - 130, toCssX(sel.x)));
      let ly = toCssY(sel.y) - 28;
      if (ly < 8) ly = toCssY(sel.y) + 8;
      dimEl.style.left = `${lx}px`;
      dimEl.style.top = `${ly}px`;
    } else if (activeRect && activeRect.w > 0 && activeRect.h > 0) {
      // Hovered auto-detected window outline
      ctx.save();
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2.5 * scale;
      ctx.strokeRect(activeRect.x + 1, activeRect.y + 1, activeRect.w - 2, activeRect.h - 2);
      ctx.restore();
      dimEl.style.display = "block";
      dimEl.textContent = `${Math.round(activeRect.w)} × ${Math.round(activeRect.h)} px`;
      dimEl.style.left = `${Math.max(8, toCssX(activeRect.x) + 8)}px`;
      dimEl.style.top = `${Math.max(8, toCssY(activeRect.y) + 8)}px`;
    } else {
      dimEl.style.display = "none";
    }

    positionToolbar();
    updateMagnifier();
  }

  function positionToolbar() {
    if (!sel || sel.w < 4 || sel.h < 4 || mode === "select-new") {
      toolbarEl.style.display = "none";
      return;
    }
    toolbarEl.style.display = "flex";
    const needSub = tool !== "select";
    subBarEl.style.display = needSub ? "flex" : "none";

    const tbRect = toolbarEl.getBoundingClientRect();
    const sx = toCssX(sel.x), sy = toCssY(sel.y);
    const sw = toCssX(sel.w), sh = toCssY(sel.h);
    const vw = window.innerWidth, vh = window.innerHeight;

    let left = sx + sw - tbRect.width;
    if (left < 10) left = Math.max(10, sx);
    if (left + tbRect.width > vw - 10) left = Math.max(10, vw - tbRect.width - 10);

    let top = sy + sh + 10;
    if (top + tbRect.height > vh - 10) {
      top = sy - tbRect.height - 10;
    }
    if (top < 10) {
      top = Math.min(vh - tbRect.height - 10, sy + sh - tbRect.height - 10);
    }
    toolbarEl.style.left = `${Math.round(left)}px`;
    toolbarEl.style.top = `${Math.round(Math.max(10, top))}px`;
  }

  function getPixelRGB(ix, iy) {
    if (!basePixels) return [0, 0, 0];
    const x = Math.max(0, Math.min(W - 1, Math.floor(ix)));
    const y = Math.max(0, Math.min(H - 1, Math.floor(iy)));
    const o = (y * W + x) * 4;
    return [basePixels[o], basePixels[o + 1], basePixels[o + 2]];
  }

  function rgbToHex(r, g, b) {
    return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
  }

  function updateMagnifier() {
    const show = info?.showMagnifier && (!sel || mode === "select-new" || mode === "resize-sel");
    if (!show || !baseCanvas) {
      magEl.style.display = "none";
      return;
    }
    magEl.style.display = "block";
    const mw = 148, mh = 185;
    let mx = cursorCss.x + 22;
    let my = cursorCss.y + 22;
    if (mx + mw > window.innerWidth - 10) mx = cursorCss.x - mw - 22;
    if (my + mh > window.innerHeight - 10) my = cursorCss.y - mh - 22;
    magEl.style.left = `${Math.max(8, mx)}px`;
    magEl.style.top = `${Math.max(8, my)}px`;

    const gridW = 15, gridH = 11;
    const halfW = Math.floor(gridW / 2), halfH = Math.floor(gridH / 2);
    magCtx.fillStyle = "#000";
    magCtx.fillRect(0, 0, magCanvas.width, magCanvas.height);
    magCtx.imageSmoothingEnabled = false;
    magCtx.drawImage(
      baseCanvas,
      cursorImg.x - halfW, cursorImg.y - halfH, gridW, gridH,
      0, 0, magCanvas.width, magCanvas.height
    );

    const cw = magCanvas.width / gridW, ch = magCanvas.height / gridH;
    // Crosshair lines & center box
    magCtx.strokeStyle = "rgba(255,255,255,0.28)";
    magCtx.lineWidth = 1;
    magCtx.beginPath();
    magCtx.moveTo(0, (halfH + 0.5) * ch); magCtx.lineTo(magCanvas.width, (halfH + 0.5) * ch);
    magCtx.moveTo((halfW + 0.5) * cw, 0); magCtx.lineTo((halfW + 0.5) * cw, magCanvas.height);
    magCtx.stroke();
    magCtx.strokeStyle = "#4c8dff";
    magCtx.lineWidth = 1.5;
    magCtx.strokeRect(halfW * cw, halfH * ch, cw, ch);

    const [r, g, b] = getPixelRGB(cursorImg.x, cursorImg.y);
    const hex = rgbToHex(r, g, b);
    magPos.textContent = `(${cursorImg.x}, ${cursorImg.y})`;
    magSwatch.style.background = hex;
    magHex.textContent = hex;
    magRgb.textContent = `RGB(${r}, ${g}, ${b})`;
  }

  function findHoveredWindow(pt) {
    if (!info?.windows?.length) return null;
    for (const r of info.windows) {
      if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
        return r;
      }
    }
    return null;
  }

  function commitTextEditor() {
    if (!editingTextPos) return;
    const txt = textEditor.value.replace(/\s+$/, "");
    if (txt) {
      pushUndo();
      items.push({
        type: "text",
        color,
        fontSize: SIZES[sizeIdx].font,
        x: editingTextPos.x,
        y: editingTextPos.y,
        text: txt,
      });
    }
    editingTextPos = null;
    textEditor.style.display = "none";
    textEditor.value = "";
    render();
  }

  function openTextEditor(pt) {
    commitTextEditor();
    editingTextPos = { x: pt.x, y: pt.y };
    const fs = SIZES[sizeIdx].font;
    textEditor.style.display = "block";
    textEditor.style.left = `${toCssX(pt.x)}px`;
    textEditor.style.top = `${toCssY(pt.y)}px`;
    textEditor.style.fontSize = `${fs}px`;
    textEditor.style.color = color;
    textEditor.placeholder = tr("textPlaceholder");
    textEditor.value = "";
    textEditor.style.width = "140px";
    textEditor.style.height = `${Math.round(fs * 1.45)}px`;
    setTimeout(() => textEditor.focus(), 0);
  }

  textEditor.addEventListener("input", () => {
    textEditor.style.width = "10px";
    textEditor.style.height = "10px";
    textEditor.style.width = `${Math.max(110, textEditor.scrollWidth + 14)}px`;
    textEditor.style.height = `${Math.max(30, textEditor.scrollHeight + 4)}px`;
  });
  textEditor.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      editingTextPos = null;
      textEditor.style.display = "none";
      textEditor.value = "";
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      commitTextEditor();
    }
  });
  textEditor.addEventListener("blur", () => commitTextEditor());

  function setTool(t) {
    commitTextEditor();
    tool = t;
    if (t !== "select") selectedIdx = -1;
    document.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === t));
    canvas.style.cursor = t === "select" ? "default" : t === "text" ? "text" : "crosshair";
    render();
  }

  async function finish(action) {
    if (finishing || !sel || sel.w < 2 || sel.h < 2) return;
    commitTextEditor();
    finishing = true;
    const x = Math.round(sel.x), y = Math.round(sel.y);
    const w = Math.max(1, Math.round(sel.w)), h = Math.max(1, Math.round(sel.h));

    const out = document.createElement("canvas");
    out.width = w; out.height = h;
    const octx = out.getContext("2d");
    octx.drawImage(baseCanvas, x, y, w, h, 0, 0, w, h);
    drawAnnotations(octx, items, x, y);
    const bytes = octx.getImageData(0, 0, w, h).data;

    try {
      await invoke("overlay_finish", bytes, {
        headers: {
          "x-w": String(w),
          "x-h": String(h),
          "x-x": String(x),
          "x-y": String(y),
          "x-index": String(index),
          "x-action": action,
        },
      });
    } catch (err) {
      finishing = false;
      showToast(String(err));
    }
  }

  function cancel() {
    invoke("overlay_cancel");
  }

  // Pointer events
  canvas.addEventListener("mousedown", (e) => {
    if (e.button === 2) {
      if (editingTextPos) { commitTextEditor(); return; }
      if (sel) {
        sel = null; items = []; undoStack = []; redoStack = []; selectedIdx = -1; stepCounter = 1;
        setTool("select");
        hintEl.textContent = tr("tipSelect");
        render();
      } else {
        cancel();
      }
      return;
    }
    if (e.button !== 0) return;
    if (editingTextPos) { commitTextEditor(); return; }

    const pt = toImg(e.clientX, e.clientY);
    startPt = pt;

    if (!sel) {
      mode = "select-new";
      return;
    }

    const h = hitHandle(pt);
    if (h) {
      mode = "resize-sel";
      resizeHandle = h;
      startSel = { ...sel };
      return;
    }

    if (!insideRect(pt, sel)) {
      if (tool === "select") {
        // Start a brand-new selection if no annotations yet
        if (!items.length) {
          sel = null;
          mode = "select-new";
          render();
        }
      }
      return;
    }

    if (tool === "select") {
      const idx = hitItem(pt);
      if (idx >= 0) {
        selectedIdx = idx;
        mode = "move-item";
        dragStartItem = JSON.parse(JSON.stringify(items[idx]));
        pushUndo();
        render();
      } else {
        selectedIdx = -1;
        mode = "move-sel";
        startSel = { ...sel };
        render();
      }
      return;
    }

    if (tool === "text") {
      openTextEditor(pt);
      return;
    }

    if (tool === "step") {
      pushUndo();
      items.push({ type: "step", color, size: SIZES[sizeIdx].stroke, x: pt.x, y: pt.y, num: stepCounter++ });
      render();
      return;
    }

    mode = "draw";
    const sw = SIZES[sizeIdx].stroke;
    if (tool === "pen" || tool === "highlight" || tool === "mosaic") {
      draftItem = { type: tool, color, size: sw, points: [[pt.x, pt.y]] };
    } else if (tool === "line" || tool === "arrow") {
      draftItem = { type: tool, color, size: sw, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
    } else if (tool === "rect" || tool === "ellipse") {
      draftItem = { type: tool, color, size: sw, x: pt.x, y: pt.y, w: 0, h: 0 };
    }
    render();
  });

  window.addEventListener("mousemove", (e) => {
    cursorCss = { x: e.clientX, y: e.clientY };
    const pt = toImg(e.clientX, e.clientY);
    cursorImg = pt;

    if (!mode) {
      if (!sel) {
        hoverWin = findHoveredWindow(pt);
        canvas.style.cursor = "crosshair";
        render();
      } else {
        const h = hitHandle(pt);
        const curMap = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };
        if (h) canvas.style.cursor = curMap[h];
        else if (tool === "select" && insideRect(pt, sel)) canvas.style.cursor = hitItem(pt) >= 0 ? "move" : "grab";
        else if (tool === "text") canvas.style.cursor = "text";
        else canvas.style.cursor = "crosshair";
      }
      return;
    }

    if (mode === "select-new") {
      sel = normRect(startPt.x, startPt.y, pt.x, pt.y);
      render();
    } else if (mode === "move-sel") {
      const dx = pt.x - startPt.x, dy = pt.y - startPt.y;
      sel = {
        x: Math.max(0, Math.min(W - startSel.w, startSel.x + dx)),
        y: Math.max(0, Math.min(H - startSel.h, startSel.y + dy)),
        w: startSel.w, h: startSel.h,
      };
      render();
    } else if (mode === "resize-sel") {
      let x1 = startSel.x, y1 = startSel.y, x2 = startSel.x + startSel.w, y2 = startSel.y + startSel.h;
      if (resizeHandle.includes("w")) x1 = pt.x;
      if (resizeHandle.includes("e")) x2 = pt.x;
      if (resizeHandle.includes("n")) y1 = pt.y;
      if (resizeHandle.includes("s")) y2 = pt.y;
      sel = normRect(x1, y1, x2, y2);
      render();
    } else if (mode === "move-item" && selectedIdx >= 0) {
      moveItem(items[selectedIdx], dragStartItem, pt.x - startPt.x, pt.y - startPt.y);
      render();
    } else if (mode === "draw" && draftItem) {
      if (draftItem.points) {
        const last = draftItem.points[draftItem.points.length - 1];
        if (Math.hypot(pt.x - last[0], pt.y - last[1]) >= 2) draftItem.points.push([pt.x, pt.y]);
      } else if ("x1" in draftItem) {
        let tx = pt.x, ty = pt.y;
        if (shiftDown) {
          const ang = Math.round(Math.atan2(ty - draftItem.y1, tx - draftItem.x1) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(tx - draftItem.x1, ty - draftItem.y1);
          tx = Math.round(draftItem.x1 + Math.cos(ang) * len);
          ty = Math.round(draftItem.y1 + Math.sin(ang) * len);
        }
        draftItem.x2 = tx; draftItem.y2 = ty;
      } else {
        let tx = pt.x, ty = pt.y;
        if (shiftDown) {
          const d = Math.max(Math.abs(tx - startPt.x), Math.abs(ty - startPt.y));
          tx = startPt.x + Math.sign(tx - startPt.x || 1) * d;
          ty = startPt.y + Math.sign(ty - startPt.y || 1) * d;
        }
        const r = normRect(startPt.x, startPt.y, tx, ty);
        draftItem.x = r.x; draftItem.y = r.y; draftItem.w = r.w; draftItem.h = r.h;
      }
      render();
    }
  });

  window.addEventListener("mouseup", () => {
    if (!mode) return;
    if (mode === "select-new") {
      if (!sel || sel.w < 4 || sel.h < 4) {
        // Click without dragging: snap to detected window if available
        if (!altDown && hoverWin) {
          sel = { ...hoverWin };
        } else {
          sel = null;
        }
      }
      if (sel) hintEl.textContent = tr("tipEdit");
    } else if (mode === "draw" && draftItem) {
      const keep = draftItem.points
        ? draftItem.points.length > 0
        : "x1" in draftItem
          ? Math.hypot(draftItem.x2 - draftItem.x1, draftItem.y2 - draftItem.y1) > 3
          : draftItem.w > 3 && draftItem.h > 3;
      if (keep) {
        pushUndo();
        items.push(draftItem);
      }
      draftItem = null;
    }
    mode = null;
    resizeHandle = null;
    dragStartItem = null;
    render();
  });

  canvas.addEventListener("dblclick", (e) => {
    if (sel && tool === "select" && insideRect(toImg(e.clientX, e.clientY), sel)) {
      finish(info?.defaultAction || "pin");
    }
  });

  window.addEventListener("contextmenu", (e) => e.preventDefault());

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (editingTextPos) return;
    if (e.key === "Alt") { altDown = true; render(); return; }
    if (e.key === "Shift") { shiftDown = true; return; }

    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Escape") { cancel(); return; }

    // Copy color under cursor when magnifier is active (no Ctrl/Cmd)
    if (!mod && (e.key === "c" || e.key === "C") && (!sel || mode === "select-new")) {
      const [r, g, b] = getPixelRGB(cursorImg.x, cursorImg.y);
      const val = e.shiftKey ? `rgb(${r}, ${g}, ${b})` : rgbToHex(r, g, b);
      invoke("copy_text", { text: val });
      showToast(`${tr("colorCopied")}: ${val}`);
      return;
    }

    if (mod && e.key.toLowerCase() === "a") {
      e.preventDefault();
      sel = { x: 0, y: 0, w: W, h: H };
      hintEl.textContent = tr("tipEdit");
      render();
      return;
    }
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === "c" && sel) { e.preventDefault(); finish("copy"); return; }
    if (mod && e.key.toLowerCase() === "s" && sel) { e.preventDefault(); finish("save"); return; }
    if (e.key === "Enter" && sel) { e.preventDefault(); finish(info?.defaultAction || "pin"); return; }

    if ((e.key === "Delete" || e.key === "Backspace") && selectedIdx >= 0) {
      e.preventDefault();
      pushUndo();
      items.splice(selectedIdx, 1);
      selectedIdx = -1;
      recalcStepCounter();
      render();
      return;
    }

    // Nudge selection with arrow keys
    if (sel && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1;
      if (e.key === "ArrowLeft") sel.x = Math.max(0, sel.x - d);
      if (e.key === "ArrowRight") sel.x = Math.min(W - sel.w, sel.x + d);
      if (e.key === "ArrowUp") sel.y = Math.max(0, sel.y - d);
      if (e.key === "ArrowDown") sel.y = Math.min(H - sel.h, sel.y + d);
      render();
      return;
    }

    if (!mod && sel) {
      const map = { v: "select", r: "rect", o: "ellipse", l: "line", a: "arrow", p: "pen", h: "highlight", m: "mosaic", n: "step", t: "text" };
      const k = e.key.toLowerCase();
      if (map[k]) setTool(map[k]);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === "Alt") { altDown = false; render(); }
    if (e.key === "Shift") { shiftDown = false; }
  });

  // Wire toolbar controls
  function initToolbar() {
    document.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.title = tr(TOOL_TIPS[btn.dataset.tool]);
      btn.addEventListener("click", () => setTool(btn.dataset.tool));
    });
    document.getElementById("btnUndo").title = tr("undo");
    document.getElementById("btnRedo").title = tr("redo");
    document.getElementById("btnCancel").title = tr("btnCancel");
    document.getElementById("btnUndo").addEventListener("click", undo);
    document.getElementById("btnRedo").addEventListener("click", redo);
    document.getElementById("btnPin").addEventListener("click", () => finish("pin"));
    document.getElementById("btnCopy").addEventListener("click", () => finish("copy"));
    document.getElementById("btnSave").addEventListener("click", () => finish("save"));
    document.getElementById("btnCancel").addEventListener("click", cancel);

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = tr(el.dataset.i18n);
    });

    const sizesEl = document.getElementById("sizes");
    SIZES.forEach((s, i) => {
      const b = document.createElement("button");
      b.className = "szbtn" + (i === sizeIdx ? " active" : "");
      b.innerHTML = `<i style="width:${s.dot}px;height:${s.dot}px"></i>`;
      b.addEventListener("click", () => {
        sizeIdx = i;
        sizesEl.querySelectorAll(".szbtn").forEach((x, j) => x.classList.toggle("active", j === i));
      });
      sizesEl.appendChild(b);
    });

    const colorsEl = document.getElementById("colors");
    COLORS.forEach((col, i) => {
      const b = document.createElement("button");
      b.className = "swatch" + (i === 0 ? " active" : "");
      b.style.background = col;
      b.addEventListener("click", () => {
        color = col;
        colorsEl.querySelectorAll(".swatch").forEach((x, j) => x.classList.toggle("active", j === i));
        if (editingTextPos) textEditor.style.color = col;
      });
      colorsEl.appendChild(b);
    });
  }

  async function boot() {
    index = parseInt(win.label.replace("overlay-", ""), 10) || 0;
    info = await invoke("capture_info", { index });
    lang = info.lang || "en";
    W = info.width;
    H = info.height;
    scale = info.scale || window.devicePixelRatio || 1;

    const raw = await invoke("capture_image", { index });
    basePixels = new Uint8ClampedArray(raw);
    baseCanvas = document.createElement("canvas");
    baseCanvas.width = W;
    baseCanvas.height = H;
    baseCtx = baseCanvas.getContext("2d");
    baseCtx.putImageData(new ImageData(basePixels, W, H), 0, 0);
    buildMosaicSource();

    canvas.width = W;
    canvas.height = H;

    hintEl.textContent = tr("tipSelect");
    initToolbar();
    render();

    await win.show();
    await win.setFocus();
  }

  boot().catch(() => cancel());
})();
