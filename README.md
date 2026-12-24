<p align="center">
  <img src="assets/icon.svg" width="96" height="96" alt="SnapPin Icon" />
</p>

<h1 align="center">SnapPin</h1>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="https://muq0r3.github.io/SnapPin/">Homepage</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Rust-Tauri%202-F74C00?style=for-the-badge&logo=rust&logoColor=white" alt="Rust + Tauri 2" />
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows" />
  <img src="https://img.shields.io/badge/macOS-Universal-000000?style=for-the-badge&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Linux-deb%20%7C%20rpm%20%7C%20AppImage-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="Linux" />
  <img src="https://img.shields.io/github/license/muq0r3/SnapPin?style=for-the-badge" alt="MIT License" />
</p>

Keep a screenshot in front of you while you work. Capture a region or window, mark it up, and pin it above everything else — now natively on **Windows**, **macOS**, and **Linux** with a ~5 MB footprint.

## Highlights

- **Cross-platform & installable**: Native installers for Windows (`.exe` / `.msi`), macOS (Universal `.dmg`), and Linux (`.deb` / `.rpm` / `.AppImage`) — install and uninstall cleanly like any native app.
- **Smart region capture**: Auto-detects window bounds on hover (hold `Alt` / `Option` to ignore), supports multi-monitor physical-pixel captures, and offers a **3-second delayed capture** from the tray.
- **Pixel magnifier & color picker**: Live 15×11 zoomed preview while selecting; press `C` to copy `#RRGGBB` or `Shift+C` to copy `rgb(...)`.
- **10 lightweight annotation tools**: Select/move, rectangle, ellipse, line, arrow, pen, highlighter, reversible mosaic brush, auto-incrementing numbered step badges, and inline text — with undo/redo (`Ctrl/Cmd+Z` / `Ctrl/Cmd+Y`).
- **Flexible floating pins**:
  - Drag to move, scroll to zoom, `Ctrl/Cmd+Scroll` to adjust opacity (`15%–100%`).
  - Rotate 90° (`R` / `Shift+R`), flip horizontally/vertically (`H` / `V`), reset (`0`).
  - Lock position (`L`), toggle always-on-top (`T`), toggle border (`B`), and **click-through mode** (`X`, undo from tray).
  - Global shortcut to hide/show all pins at once.
  - Pin images from the clipboard or from local files.
- **Thumbnail history window**: Filterable thumbnail gallery with lightbox preview to re-pin, copy, save, or delete captures, plus optional auto-save folder with `strftime` filename templates.
- **Bilingual UI**: English and Simplified Chinese, automatically following system language.

## Shortcuts

| Shortcut / Action | Result |
| --- | --- |
| `Ctrl+Alt+A` (macOS: `⌃⌘A`) | Capture region / window |
| `Ctrl+Alt+P` (macOS: `⌃⌘P`) | Pin image from clipboard |
| `Ctrl+Alt+H` (macOS: `⌃⌘H`) | Hide / show all pins |
| `C` / `Shift+C` (while selecting) | Copy hovered pixel HEX / RGB color |
| `Enter` / `Ctrl+C` (`⌘C`) / `Ctrl+S` (`⌘S`) | Pin / Copy / Save in editor |
| `Scroll` / `Ctrl+Scroll` (`⌘+Scroll`) | Zoom / adjust pin opacity |
| `R` · `H` · `V` · `L` · `T` · `X` · `B` · `0` | Rotate, flip, lock, topmost, click-through, border, reset |
| Double-click / `Esc` | Close pin or cancel capture |

## Install & Uninstall

Download the latest installer from [Releases](https://github.com/muq0r3/SnapPin/releases/latest):

- **Windows**: Run `SnapPin_*_x64-setup.exe` or `.msi`. Uninstall via *Settings → Apps*.
- **macOS**: Open `SnapPin_*_universal.dmg` and drag `SnapPin.app` into `/Applications`. Grant *Screen Recording* permission on first capture. Uninstall by moving `SnapPin.app` to Trash.
- **Linux**:
  - Debian / Ubuntu: `sudo apt install ./SnapPin_*_amd64.deb` (uninstall: `sudo apt remove snap-pin`)
  - Fedora / openSUSE: `sudo dnf install ./SnapPin-*.rpm` (uninstall: `sudo dnf remove snap-pin`)
  - Portable: make `SnapPin_*.AppImage` executable and run it.

## Build from Source

Requires [Rust](https://rustup.rs) (1.77+) and [Node.js](https://nodejs.org) (18+). On Linux, install the WebKitGTK / GTK3 / PipeWire development headers:

```bash
# Ubuntu / Debian
sudo apt install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
  librsvg2-dev libxdo-dev libssl-dev libpipewire-0.3-dev libspa-0.2-dev \
  libgbm-dev libxcb-randr0-dev libclang-dev patchelf build-essential pkg-config

npm install
npm run build
```

Installers are generated in `src-tauri/target/release/bundle/`.

## License

MIT © 2026 muq0r3
