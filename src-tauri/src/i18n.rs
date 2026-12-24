//! Strings used by the native tray menu and dialogs. Web UI strings live in ui/js/i18n.js.

pub fn tr(lang: &str, key: &str) -> &'static str {
    let zh = lang == "zh";
    match key {
        "capture" => if zh { "截图" } else { "Capture" },
        "capture_delay" => if zh { "延时 3 秒截图" } else { "Capture in 3 s" },
        "pin_clipboard" => if zh { "贴图（剪贴板）" } else { "Pin from clipboard" },
        "pin_file" => if zh { "贴图（打开文件…）" } else { "Pin image file…" },
        "pins" => if zh { "贴图管理" } else { "Pins" },
        "pins_toggle" => if zh { "隐藏 / 显示全部" } else { "Hide / show all" },
        "pins_unclick" => if zh { "取消所有鼠标穿透" } else { "Disable click-through on all" },
        "pins_close" => if zh { "关闭全部" } else { "Close all" },
        "pins_none" => if zh { "（暂无贴图）" } else { "(no pins)" },
        "history" => if zh { "历史记录" } else { "History" },
        "history_window" => if zh { "打开历史窗口…" } else { "Open history window…" },
        "history_none" => if zh { "（暂无记录）" } else { "(empty)" },
        "history_clear" => if zh { "清空历史" } else { "Clear history" },
        "settings" => if zh { "设置…" } else { "Settings…" },
        "autostart" => if zh { "开机自启" } else { "Launch at login" },
        "about" => if zh { "关于 SnapPin" } else { "About SnapPin" },
        "quit" => if zh { "退出" } else { "Quit" },
        "settings_title" => if zh { "SnapPin 设置" } else { "SnapPin Settings" },
        "history_title" => if zh { "SnapPin 历史记录" } else { "SnapPin History" },
        "clipboard_empty" => if zh { "剪贴板中没有图片。" } else { "There is no image in the clipboard." },
        "capture_failed" => if zh { "截图失败：" } else { "Screen capture failed: " },
        "hotkey_failed" => if zh { "部分快捷键注册失败（可能被其他程序占用），可在设置中修改：" } else { "Some hotkeys could not be registered (maybe used by another app). Change them in Settings: " },
        "open_failed" => if zh { "无法打开图片：" } else { "Could not open image: " },
        "images" => if zh { "图片" } else { "Images" },
        "ctx_copy" => if cfg!(target_os = "macos") {
            if zh { "复制图片    ⌘C" } else { "Copy image    ⌘C" }
        } else if zh { "复制图片    Ctrl+C" } else { "Copy image    Ctrl+C" },
        "ctx_save" => if cfg!(target_os = "macos") {
            if zh { "另存为…    ⌘S" } else { "Save as…    ⌘S" }
        } else if zh { "另存为…    Ctrl+S" } else { "Save as…    Ctrl+S" },
        "ctx_dup" => if cfg!(target_os = "macos") {
            if zh { "复制为新贴图    ⌘D" } else { "Duplicate pin    ⌘D" }
        } else if zh { "复制为新贴图    Ctrl+D" } else { "Duplicate pin    Ctrl+D" },
        "ctx_transform" => if zh { "旋转 / 翻转" } else { "Rotate / Flip" },
        "ctx_rot_cw" => if zh { "顺时针旋转 90°    R" } else { "Rotate 90° CW    R" },
        "ctx_rot_ccw" => if zh { "逆时针旋转 90°    Shift+R" } else { "Rotate 90° CCW    Shift+R" },
        "ctx_flip_h" => if zh { "水平翻转    H" } else { "Flip horizontal    H" },
        "ctx_flip_v" => if zh { "垂直翻转    V" } else { "Flip vertical    V" },
        "ctx_reset" => if zh { "重置缩放与变换    0" } else { "Reset zoom & transform    0" },
        "ctx_opacity" => if zh { "不透明度" } else { "Opacity" },
        "ctx_topmost" => if zh { "始终置顶    T" } else { "Always on top    T" },
        "ctx_lock" => if zh { "锁定位置    L" } else { "Lock position    L" },
        "ctx_clickthrough" => if zh { "鼠标穿透（从托盘取消）    X" } else { "Click-through (undo in tray)    X" },
        "ctx_border" => if zh { "显示边框    B" } else { "Show border    B" },
        "ctx_close" => if zh { "关闭    Esc" } else { "Close    Esc" },
        "ctx_close_all" => if zh { "关闭全部贴图" } else { "Close all pins" },
        _ => "",
    }
}
