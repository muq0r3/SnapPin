//! Always-on-top pin windows.

use crate::{i18n::tr, imaging, state::{AppState, PinData}};
use image::RgbaImage;
use std::sync::{atomic::Ordering, Arc};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder,
};

pub const PIN_PREFIX: &str = "pin-";

pub fn windows(app: &AppHandle) -> Vec<tauri::WebviewWindow> {
    app.webview_windows()
        .into_iter()
        .filter(|(l, _)| l.starts_with(PIN_PREFIX))
        .map(|(_, w)| w)
        .collect()
}

/// Create a pin. `pos` is the desired physical top-left; when `None` the pin is
/// centred on the monitor under the cursor.
pub fn create(app: &AppHandle, img: &RgbaImage, pos: Option<PhysicalPosition<i32>>) -> Result<(), String> {
    let state = app.state::<AppState>();
    let id = state.next_pin.fetch_add(1, Ordering::SeqCst);
    let png = Arc::new(imaging::encode_png(img, true));
    state.pins.lock().unwrap().insert(id, PinData { png });

    let (w, h) = (img.width().max(1), img.height().max(1));
    let pos = pos.unwrap_or_else(|| centred_position(app, w, h));

    let label = format!("{PIN_PREFIX}{id}");
    let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("pin.html".into()))
        .title("SnapPin")
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .visible(false)
        .focused(true)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = win.set_size(PhysicalSize::new(w, h));
    let _ = win.set_position(pos);
    #[cfg(target_os = "macos")]
    crate::platform::pin_on_all_spaces(app, &win);

    if state.pins_hidden.swap(false, Ordering::SeqCst) {
        for p in windows(app) {
            let _ = p.show();
        }
    }
    let _ = app.emit("pins-changed", ());
    Ok(())
}

fn centred_position(app: &AppHandle, w: u32, h: u32) -> PhysicalPosition<i32> {
    let cursor = app.cursor_position().ok();
    let monitors = app.available_monitors().unwrap_or_default();
    let mon = cursor
        .and_then(|c| {
            monitors.iter().find(|m| {
                let p = m.position();
                let s = m.size();
                c.x >= p.x as f64 && c.y >= p.y as f64 && c.x < (p.x + s.width as i32) as f64 && c.y < (p.y + s.height as i32) as f64
            })
        })
        .or(monitors.first())
        .cloned();
    match mon {
        Some(m) => {
            let p = m.position();
            let s = m.size();
            PhysicalPosition::new(
                p.x + (s.width as i32 - w as i32).max(0) / 2,
                p.y + (s.height as i32 - h as i32).max(0) / 2,
            )
        }
        None => PhysicalPosition::new(100, 100),
    }
}

pub fn close_all(app: &AppHandle) {
    for w in windows(app) {
        let _ = w.destroy();
    }
    app.state::<AppState>().pins.lock().unwrap().clear();
    let _ = app.emit("pins-changed", ());
}

pub fn toggle_visibility(app: &AppHandle) {
    let state = app.state::<AppState>();
    let hide = !state.pins_hidden.load(Ordering::SeqCst);
    let wins = windows(app);
    if wins.is_empty() {
        state.pins_hidden.store(false, Ordering::SeqCst);
        return;
    }
    for w in wins {
        let _ = if hide { w.hide() } else { w.show() };
    }
    state.pins_hidden.store(hide, Ordering::SeqCst);
}

pub fn disable_click_through(app: &AppHandle) {
    for w in windows(app) {
        let _ = w.set_ignore_cursor_events(false);
    }
    let _ = app.emit("pins-click-through-off", ());
}

pub fn from_clipboard(app: &AppHandle) {
    let state = app.state::<AppState>();
    let img = state.clip.get_image().or_else(|| {
        // A copied file path (e.g. from a terminal) that points to an image.
        let text = state.clip.get_text()?;
        let path = text.trim().trim_start_matches("file://").to_string();
        std::fs::read(&path).ok().and_then(|b| imaging::decode(&b).ok())
    });
    match img {
        Some(img) => {
            if let Err(e) = create(app, &img, None) {
                crate::notify_error(app, &e);
            }
        }
        None => {
            let lang = state.lang();
            crate::notify_error(app, crate::i18n::tr(&lang, "clipboard_empty"));
        }
    }
}

pub fn from_file(app: &AppHandle, path: &std::path::Path) {
    let lang = app.state::<AppState>().lang();
    match std::fs::read(path).map_err(|e| e.to_string()).and_then(|b| imaging::decode(&b)) {
        Ok(img) => {
            if let Err(e) = create(app, &img, None) {
                crate::notify_error(app, &e);
            }
        }
        Err(e) => crate::notify_error(app, &format!("{}{}", crate::i18n::tr(&lang, "open_failed"), e)),
    }
}

#[allow(clippy::too_many_arguments)]
pub fn show_context_menu(
    app: &AppHandle,
    label: &str,
    topmost: bool,
    locked: bool,
    click_through: bool,
    border: bool,
    opacity_pct: u32,
    zoom_pct: u32,
) -> Result<(), String> {
    let win = app.get_webview_window(label).ok_or("pin window not found")?;
    let lang = app.state::<AppState>().lang();
    let l = lang.as_str();
    let id = |act: &str| format!("pinctx:{label}:{act}");

    let copy = MenuItem::with_id(app, id("copy"), tr(l, "ctx_copy"), true, None::<&str>).map_err(|e| e.to_string())?;
    let save = MenuItem::with_id(app, id("save"), tr(l, "ctx_save"), true, None::<&str>).map_err(|e| e.to_string())?;
    let dup = MenuItem::with_id(app, id("dup"), tr(l, "ctx_dup"), true, None::<&str>).map_err(|e| e.to_string())?;

    let rot_cw = MenuItem::with_id(app, id("rot_cw"), tr(l, "ctx_rot_cw"), true, None::<&str>).map_err(|e| e.to_string())?;
    let rot_ccw = MenuItem::with_id(app, id("rot_ccw"), tr(l, "ctx_rot_ccw"), true, None::<&str>).map_err(|e| e.to_string())?;
    let flip_h = MenuItem::with_id(app, id("flip_h"), tr(l, "ctx_flip_h"), true, None::<&str>).map_err(|e| e.to_string())?;
    let flip_v = MenuItem::with_id(app, id("flip_v"), tr(l, "ctx_flip_v"), true, None::<&str>).map_err(|e| e.to_string())?;
    let reset = MenuItem::with_id(
        app,
        id("reset"),
        format!("{} ({zoom_pct}%)", tr(l, "ctx_reset")),
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let transform = Submenu::with_items(
        app,
        tr(l, "ctx_transform"),
        true,
        &[&rot_cw, &rot_ccw, &PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?, &flip_h, &flip_v, &PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?, &reset],
    )
    .map_err(|e| e.to_string())?;

    let op100 = CheckMenuItem::with_id(app, id("op:100"), "100%", true, opacity_pct >= 95, None::<&str>).map_err(|e| e.to_string())?;
    let op80 = CheckMenuItem::with_id(app, id("op:80"), "80%", true, (75..95).contains(&opacity_pct), None::<&str>).map_err(|e| e.to_string())?;
    let op60 = CheckMenuItem::with_id(app, id("op:60"), "60%", true, (50..75).contains(&opacity_pct), None::<&str>).map_err(|e| e.to_string())?;
    let op40 = CheckMenuItem::with_id(app, id("op:40"), "40%", true, (30..50).contains(&opacity_pct), None::<&str>).map_err(|e| e.to_string())?;
    let op20 = CheckMenuItem::with_id(app, id("op:20"), "20%", true, opacity_pct < 30, None::<&str>).map_err(|e| e.to_string())?;
    let opacity = Submenu::with_items(
        app,
        format!("{} ({opacity_pct}%)", tr(l, "ctx_opacity")),
        true,
        &[&op100, &op80, &op60, &op40, &op20],
    )
    .map_err(|e| e.to_string())?;

    let m_top = CheckMenuItem::with_id(app, id("topmost"), tr(l, "ctx_topmost"), true, topmost, None::<&str>).map_err(|e| e.to_string())?;
    let m_lock = CheckMenuItem::with_id(app, id("lock"), tr(l, "ctx_lock"), true, locked, None::<&str>).map_err(|e| e.to_string())?;
    let m_ct = CheckMenuItem::with_id(app, id("clickthrough"), tr(l, "ctx_clickthrough"), true, click_through, None::<&str>).map_err(|e| e.to_string())?;
    let m_border = CheckMenuItem::with_id(app, id("border"), tr(l, "ctx_border"), true, border, None::<&str>).map_err(|e| e.to_string())?;
    let close = MenuItem::with_id(app, id("close"), tr(l, "ctx_close"), true, None::<&str>).map_err(|e| e.to_string())?;
    let close_all = MenuItem::with_id(app, id("close_all"), tr(l, "ctx_close_all"), true, None::<&str>).map_err(|e| e.to_string())?;

    let sep1 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let sep3 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;

    let menu = Menu::with_items(
        app,
        &[
            &copy, &save, &dup, &sep1, &transform, &opacity, &sep2, &m_top, &m_lock, &m_ct, &m_border, &sep3, &close, &close_all,
        ],
    )
    .map_err(|e| e.to_string())?;

    win.popup_menu(&menu).map_err(|e| e.to_string())
}

pub fn handle_menu_event(app: &AppHandle, id: &str) {
    let Some(rest) = id.strip_prefix("pinctx:") else {
        return;
    };
    let Some((label, action)) = rest.split_once(':') else {
        return;
    };
    if action == "close_all" {
        close_all(app);
        return;
    }
    if let Some(win) = app.get_webview_window(label) {
        let _ = win.emit("pin-action", action.to_string());
    }
}
