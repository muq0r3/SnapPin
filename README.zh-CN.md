<p align="center">
  <img src="assets/icon.svg" width="96" height="96" alt="SnapPin 图标" />
</p>

<h1 align="center">SnapPin</h1>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="https://muq0r3.github.io/SnapPin/">项目主页</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Rust-Tauri%202-F74C00?style=for-the-badge&logo=rust&logoColor=white" alt="Rust + Tauri 2" />
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows" />
  <img src="https://img.shields.io/badge/macOS-Universal-000000?style=for-the-badge&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Linux-deb%20%7C%20rpm%20%7C%20AppImage-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="Linux" />
  <img src="https://img.shields.io/github/license/muq0r3/SnapPin?style=for-the-badge" alt="MIT License" />
</p>

轻量跨平台桌面截图与贴图工具：框选屏幕区域或窗口，随手标注，一键把参考图贴在所有窗口最前。全面支持 **Windows**、**macOS** 与 **Linux**，安装包仅约 5 MB。

## 核心特性

- **三平台原生应用，支持标准安装与卸载**：提供 Windows（`.exe` / `.msi`）、macOS（Universal `.dmg`）、Linux（`.deb` / `.rpm` / `.AppImage`）安装包。
- **智能选区与放大镜取色**：悬停自动吸附窗口边界（按住 `Alt` / `Option` 临时忽略），物理像素精准截取；内置实时像素放大镜与取色器，按 `C` 复制 `#RRGGBB`，`Shift+C` 复制 `rgb(...)`。
- **10 种轻量标注工具**：选择/移动、矩形、椭圆、直线、箭头、画笔、荧光笔、可撤销马赛克、自动递增序号标注、行内文字，支持撤销/重做（`Ctrl/Cmd+Z` / `Ctrl/Cmd+Y`）。
- **灵活的置顶贴图**：
  - 拖动移动、滚轮缩放、`Ctrl/Cmd+滚轮` 调节不透明度（`15%–100%`）。
  - 顺/逆时针旋转 90°（`R` / `Shift+R`）、水平/垂直翻转（`H` / `V`）、一键重置（`0`）。
  - 锁定位置（`L`）、置顶开关（`T`）、边框开关（`B`）、**鼠标穿透**（`X`，可在托盘一键恢复）。
  - 全局快捷键一键隐藏 / 显示全部贴图；支持从剪贴板或本地图片文件直接贴图。
- **缩略图历史窗口**：独立的历史记录画廊，支持日期筛选、大图预览、重新贴图/复制/另存/删除；支持延时 3 秒截图与可选的自动保存目录（含 `strftime` 文件名模板）。
- **中英双语界面**：默认跟随系统语言，可在设置中自由切换。

## 常用快捷键

| 操作 / 快捷键 | 效果 |
| --- | --- |
| `Ctrl+Alt+A`（macOS：`⌃⌘A`） | 区域截图 / 窗口捕捉 |
| `Ctrl+Alt+P`（macOS：`⌃⌘P`） | 将剪贴板图片贴图置顶 |
| `Ctrl+Alt+H`（macOS：`⌃⌘H`） | 隐藏 / 显示全部贴图 |
| `C` / `Shift+C`（选区时） | 复制当前像素 HEX / RGB 色值 |
| `Enter` / `Ctrl+C`（`⌘C`） / `Ctrl+S`（`⌘S`） | 贴图 / 复制 / 保存 |
| 滚轮 / `Ctrl+滚轮`（`⌘+滚轮`） | 缩放贴图 / 调节不透明度 |
| `R` · `H` · `V` · `L` · `T` · `X` · `B` · `0` | 旋转、翻转、锁定、置顶、鼠标穿透、边框、重置 |
| 双击 / `Esc` | 关闭贴图或取消截图 |

## 安装与卸载

前往 [Releases](https://github.com/muq0r3/SnapPin/releases/latest) 下载对应系统的安装包：

- **Windows**：运行 `SnapPin_*_x64-setup.exe` 或 `.msi` 安装；卸载可在「设置 → 应用」中直接移除。
- **macOS**：打开 `SnapPin_*_universal.dmg`（同时兼容 Apple Silicon 与 Intel），将 `SnapPin.app` 拖入「应用程序」；首次截图需在「系统设置 → 隐私与安全性 → 录屏」中授权；卸载只需将应用移入废纸篓。
- **Linux**：
  - Ubuntu / Debian：`sudo apt install ./SnapPin_*_amd64.deb`（卸载：`sudo apt remove snap-pin`）
  - Fedora / openSUSE：`sudo dnf install ./SnapPin-*.rpm`（卸载：`sudo dnf remove snap-pin`）
  - 便携版：赋予 `SnapPin_*.AppImage` 可执行权限后直接运行。

## 从源码构建

需要 [Rust](https://rustup.rs)（1.77+）和 [Node.js](https://nodejs.org)（18+）。Linux 需安装以下开发库：

```bash
# Ubuntu / Debian
sudo apt install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
  librsvg2-dev libxdo-dev libssl-dev libpipewire-0.3-dev libspa-0.2-dev \
  libgbm-dev libxcb-randr0-dev libclang-dev patchelf build-essential pkg-config

npm install
npm run build
```

生成的安装包位于 `src-tauri/target/release/bundle/`。

## 开源协议

MIT © 2026 muq0r3
