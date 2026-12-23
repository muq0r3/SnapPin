mod capture;
mod history;
mod i18n;
mod imaging;
mod pins;
mod platform;
mod settings;
mod state;
mod tray;

use image::RgbaImage;
use serde::Serialize;
use settings::Settings;
use state::AppState;
use std::path::PathBuf;
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Emitter, Listener, Manager, PhysicalPosition, RunEvent, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

// ---------------------------------------------------------------------------
// helpers

pub fn notify_error(app: &AppHandle, msg: &str) {
    app.dialog()
        .message(msg.to_string())
        .title("SnapPin")
        .kind(MessageDialogKind::Warning)
        .show(|_| {});
}

pub fn open_window(app: &AppHandle, which: &str) {
    if let Some(w) = app.get_webview_window(which) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let lang = app.state::<AppState>().lang();
    let (title, w, h) = match which {
        "history" => (i18n::tr(&lang, "history_title"), 920.0, 640.0),
        _ => (i18n::tr(&lang, "settings_title"), 620.0, 720.0),
    };
    let _ = WebviewWindowBuilder::new(app, which, WebviewUrl::App(format!("{which}.html").into()))
        .title(title)
        .inner_size(w, h)
        .min_inner_size(480.0, 420.0)
        .center()
        .visible(false)
        .build();
}

pub fn pick_and_pin_file(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let lang = app.state::<AppState>().lang();
        let picked = app
            .dialog()
            .file()
            .add_filter(
                i18n::tr(&lang, "images"),
                &["png", "jpg", "jpeg", "bmp", "gif", "webp"],
            )
            .blocking_pick_file();
        if let Some(path) = picked.and_then(|p| p.into_path().ok()) {
            pins::from_file(&app, &path);
        }
    });
}

fn file_stem(template: &str) -> String {
    use std::fmt::Write;
    let mut s = String::new();
    if write!(s, "{}", chrono::Local::now().format(template)).is_err() || s.trim().is_empty() {
        s = chrono::Local::now().format("SnapPin_%Y%m%d_%H%M%S").to_string();
    }
    s.chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .collect()
}

fn save_with_dialog(app: &AppHandle, img: &RgbaImage) -> Result<bool, String> {
    let template = app
        .state::<AppState>()
        .settings
        .lock()
        .unwrap()
        .file_name_template
        .clone();
    let mut dialog = app
        .dialog()
        .file()
        .set_file_name(format!("{}.png", file_stem(&template)))
        .add_filter("PNG", &["png"])
        .add_filter("JPEG", &["jpg", "jpeg"])
        .add_filter("WebP", &["webp"])
        .add_filter("BMP", &["bmp"]);
    if let Ok(dir) = app.path().picture_dir() {
        dialog = dialog.set_directory(dir);
    }
    let Some(path) = dialog
        .blocking_save_file()
        .and_then(|p| p.into_path().ok())
    else {
        return Ok(false);
    };
    let path = if path.extension().is_none() {
        path.with_extension("png")
    } else {
        path
    };
    imaging::save_to(img, &path)?;
    Ok(true)
}

fn header(req: &Request<'_>, key: &str) -> Option<String> {
    req.headers().get(key)?.to_str().ok().map(|s| s.to_string())
}

fn header_i32(req: &Request<'_>, key: &str) -> i32 {
    header(req, key).and_then(|v| v.parse().ok()).unwrap_or(0)
}

/// Raw RGBA pixels sent from the web UI with `x-w` / `x-h` headers.
fn rgba_from_request(req: &Request<'_>) -> Result<RgbaImage, String> {
    let InvokeBody::Raw(bytes) = req.body() else {
        return Err("expected raw body".into());
    };
    let w = header_i32(req, "x-w").max(0) as u32;
    let h = header_i32(req, "x-h").max(0) as u32;
    RgbaImage::from_raw(w, h, bytes.clone()).ok_or_else(|| "bad image size".into())
}

fn record_history(app: &AppHandle, img: &RgbaImage) {
    let settings = app.state::<AppState>().settings.lock().unwrap().clone();
    let dir = history::dir(app, &settings);
    let app2 = app.clone();
    history::add(dir, settings.history_limit, img.clone(), move || {
        tray::refresh(&app2)
    });
    let auto = settings.auto_save_directory.trim().to_string();
    if !auto.is_empty() {
        let img = img.clone();
        let stem = file_stem(&settings.file_name_template);
        std::thread::spawn(move || {
            let dir = PathBuf::from(auto);
            let mut path = dir.join(format!("{stem}.png"));
            let mut n = 1;
            while path.exists() {
                path = dir.join(format!("{stem}_{n}.png"));
                n += 1;
            }
            let _ = imaging::save_to(&img, &path);
        });
    }
}

fn register_hotkeys(app: &AppHandle, s: &Settings) -> Vec<String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut failed = Vec::new();
    let entries: [(&str, u8); 3] = [
        (&s.capture_hotkey, 0),
        (&s.pin_hotkey, 1),
        (&s.toggle_pins_hotkey, 2),
    ];
    for (key, action) in entries {
        if key.trim().is_empty() {
            continue;
        }
        let res = gs.on_shortcut(key, move |app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            match action {
                0 => capture::start(app),
                1 => pins::from_clipboard(app),
                _ => pins::toggle_visibility(app),
            }
        });
        if res.is_err() {
            failed.push(key.to_string());
        }
    }
    failed
}

fn handle_args(app: &AppHandle, args: Vec<String>, cwd: Option<String>, first: bool) {
    let mut handled = false;
    for arg in args.iter().skip(1) {
        match arg.as_str() {
            "--capture" => capture::start(app),
            "--pin-clipboard" => pins::from_clipboard(app),
            "--settings" => open_window(app, "settings"),
            "--history" => open_window(app, "history"),
            "--toggle-pins" => pins::toggle_visibility(app),
            "--autostart" => {}
            a if !a.starts_with("--") => {
                let mut p = PathBuf::from(a.trim_start_matches("file://"));
                if p.is_relative() {
                    if let Some(c) = &cwd {
                        p = PathBuf::from(c).join(p);
                    }
                }
                if p.is_file() {
                    pins::from_file(app, &p);
                }
            }
            _ => continue,
        }
        handled = true;
    }
    if !handled && !first {
        // Launching the app again while it runs starts a capture.
        capture::start(app);
    }
}

// ---------------------------------------------------------------------------
// commands

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CaptureInfo {
    width: u32,
    height: u32,
    scale: f64,
    windows: Vec<capture::Rect>,
    show_magnifier: bool,
    default_action: String,
    lang: String,
}

#[tauri::command]
fn get_lang(state: State<'_, AppState>) -> String {
    state.lang()
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
fn default_settings() -> Settings {
    Settings::default()
}

#[tauri::command]
fn suspend_hotkeys(app: AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

#[tauri::command]
fn resume_hotkeys(app: AppHandle, state: State<'_, AppState>) -> Vec<String> {
    let s = state.settings.lock().unwrap().clone();
    register_hotkeys(&app, &s)
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    mut settings: Settings,
) -> Result<Vec<String>, String> {
    settings.sanitize();
    let failed = register_hotkeys(&app, &settings);
    settings.save(&app)?;
    let dir = history::dir(&app, &settings);
    history::prune(&dir, settings.history_limit);
    *state.settings.lock().unwrap() = settings;
    tray::refresh(&app);
    let _ = app.emit("settings-changed", ());
    Ok(failed)
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    let al = app.autolaunch();
    let r = if enabled { al.enable() } else { al.disable() };
    tray::refresh(&app);
    r.map_err(|e| e.to_string())
}

#[tauri::command]
async fn pick_folder(app: AppHandle, initial: Option<String>) -> Option<String> {
    let mut dialog = app.dialog().file();
    if let Some(dir) = initial.filter(|s| !s.trim().is_empty()) {
        dialog = dialog.set_directory(PathBuf::from(dir));
    }
    dialog
        .blocking_pick_folder()
        .and_then(|p| p.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
fn capture_info(state: State<'_, AppState>, index: usize) -> Result<CaptureInfo, String> {
    let caps = state.captures.lock().unwrap();
    let cap = caps.get(index).ok_or("capture not found")?;
    let s = state.settings.lock().unwrap();
    Ok(CaptureInfo {
        width: cap.image.width(),
        height: cap.image.height(),
        scale: cap.scale,
        windows: cap.windows.clone(),
        show_magnifier: s.show_magnifier,
        default_action: s.default_action.clone(),
        lang: s.lang().to_string(),
    })
}

#[tauri::command]
fn capture_image(state: State<'_, AppState>, index: usize) -> Result<Response, String> {
    let caps = state.captures.lock().unwrap();
    let cap = caps.get(index).ok_or("capture not found")?;
    Ok(Response::new(cap.image.as_raw().clone()))
}

#[tauri::command]
fn overlay_cancel(app: AppHandle) {
    capture::close_overlays(&app);
}

#[tauri::command]
fn overlay_finish(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let img = rgba_from_request(&request)?;
    let action = header(&request, "x-action").unwrap_or_else(|| "pin".into());
    let index = header_i32(&request, "x-index").max(0) as usize;
    let (sx, sy) = (header_i32(&request, "x-x"), header_i32(&request, "x-y"));

    let state = app.state::<AppState>();
    let pin_pos = {
        let caps = state.captures.lock().unwrap();
        caps.get(index).map(|c| {
            let k = c.size.width as f64 / c.image.width().max(1) as f64;
            PhysicalPosition::new(
                c.pos.x + (sx as f64 * k).round() as i32,
                c.pos.y + (sy as f64 * k).round() as i32,
            )
        })
    };
    capture::close_overlays(&app);
    record_history(&app, &img);

    let copy_on_pin = state.settings.lock().unwrap().copy_on_pin;
    match action.as_str() {
        "copy" => state.clip.set_image(&img)?,
        "save" => {
            let app2 = app.clone();
            std::thread::spawn(move || {
                if let Err(e) = save_with_dialog(&app2, &img) {
                    notify_error(&app2, &e);
                }
            });
        }
        _ => {
            if copy_on_pin {
                let _ = state.clip.set_image(&img);
            }
            let app2 = app.clone();
            app.run_on_main_thread(move || {
                if let Err(e) = pins::create(&app2, &img, pin_pos) {
                    notify_error(&app2, &e);
                }
            })
            .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn pin_image(state: State<'_, AppState>, label: String) -> Result<Response, String> {
    let id: u32 = label
        .trim_start_matches(pins::PIN_PREFIX)
        .parse()
        .map_err(|_| "bad label")?;
    let pins = state.pins.lock().unwrap();
    let pin = pins.get(&id).ok_or("pin not found")?;
    Ok(Response::new(pin.png.as_ref().clone()))
}

#[tauri::command]
fn pin_context_menu(
    app: AppHandle,
    label: String,
    topmost: bool,
    locked: bool,
    click_through: bool,
    border: bool,
    opacity_pct: u32,
    zoom_pct: u32,
) -> Result<(), String> {
    pins::show_context_menu(&app, &label, topmost, locked, click_through, border, opacity_pct, zoom_pct)
}

#[tauri::command]
fn pin_resize(app: AppHandle, label: String, width: u32, height: u32, keep_center: bool) -> Result<(), String> {
    let win = app.get_webview_window(&label).ok_or("pin not found")?;
    let width = width.max(24);
    let height = height.max(24);
    if keep_center {
        if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
            let cx = pos.x + size.width as i32 / 2;
            let cy = pos.y + size.height as i32 / 2;
            let _ = win.set_size(tauri::PhysicalSize::new(width, height));
            let _ = win.set_position(PhysicalPosition::new(cx - width as i32 / 2, cy - height as i32 / 2));
            return Ok(());
        }
    }
    let _ = win.set_size(tauri::PhysicalSize::new(width, height));
    Ok(())
}

#[tauri::command]
fn pin_nudge(app: AppHandle, label: String, dx: i32, dy: i32) -> Result<(), String> {
    let win = app.get_webview_window(&label).ok_or("pin not found")?;
    if let Ok(pos) = win.outer_position() {
        let _ = win.set_position(PhysicalPosition::new(pos.x + dx, pos.y + dy));
    }
    Ok(())
}

#[tauri::command]
fn open_history(app: AppHandle) {
    open_window(&app, "history");
}

#[tauri::command]
fn copy_rgba(state: State<'_, AppState>, request: Request<'_>) -> Result<(), String> {
    let img = rgba_from_request(&request)?;
    state.clip.set_image(&img)
}

#[tauri::command]
fn save_rgba(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let img = rgba_from_request(&request)?;
    std::thread::spawn(move || {
        if let Err(e) = save_with_dialog(&app, &img) {
            notify_error(&app, &e);
        }
    });
    Ok(())
}

#[tauri::command]
fn pin_rgba(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let img = rgba_from_request(&request)?;
    let app2 = app.clone();
    app.run_on_main_thread(move || {
        if let Err(e) = pins::create(&app2, &img, None) {
            notify_error(&app2, &e);
        }
    })
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn copy_text(state: State<'_, AppState>, text: String) -> Result<(), String> {
    state.clip.set_text(&text)
}

#[tauri::command]
fn close_all_pins(app: AppHandle) {
    pins::close_all(&app);
}

#[derive(Serialize)]
struct HistoryList {
    dir: String,
    items: Vec<history::HistoryItem>,
}

fn history_dir(app: &AppHandle) -> PathBuf {
    let state = app.state::<AppState>();
    let s = state.settings.lock().unwrap();
    history::dir(app, &s)
}

fn history_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    history::path_of(&history_dir(app), name).ok_or_else(|| "not found".into())
}

#[tauri::command]
fn history_list(app: AppHandle) -> HistoryList {
    let dir = history_dir(&app);
    HistoryList {
        dir: dir.to_string_lossy().into_owned(),
        items: history::list(&dir),
    }
}

#[tauri::command]
async fn history_get(app: AppHandle, name: String) -> Result<Response, String> {
    let p = history_file(&app, &name)?;
    std::fs::read(p).map(Response::new).map_err(|e| e.to_string())
}

#[tauri::command]
fn history_pin(app: AppHandle, name: String) -> Result<(), String> {
    let p = history_file(&app, &name)?;
    pins::from_file(&app, &p);
    Ok(())
}

#[tauri::command]
async fn history_copy(app: AppHandle, name: String) -> Result<(), String> {
    let p = history_file(&app, &name)?;
    let img = imaging::decode(&std::fs::read(p).map_err(|e| e.to_string())?)?;
    app.state::<AppState>().clip.set_image(&img)
}

#[tauri::command]
async fn history_save(app: AppHandle, name: String) -> Result<bool, String> {
    let p = history_file(&app, &name)?;
    let img = imaging::decode(&std::fs::read(p).map_err(|e| e.to_string())?)?;
    save_with_dialog(&app, &img)
}

#[tauri::command]
fn history_delete(app: AppHandle, name: String) -> Result<(), String> {
    let p = history_file(&app, &name)?;
    std::fs::remove_file(p).map_err(|e| e.to_string())?;
    tray::refresh(&app);
    Ok(())
}

#[tauri::command]
fn history_clear(app: AppHandle) {
    history::clear(&history_dir(&app));
    tray::refresh(&app);
}

#[tauri::command]
fn open_dir(app: AppHandle, which: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = match which.as_str() {
        "history" => history_dir(&app),
        "autosave" => {
            let s = app
                .state::<AppState>()
                .settings
                .lock()
                .unwrap()
                .auto_save_directory
                .clone();
            if s.trim().is_empty() {
                return Err("auto-save directory not set".into());
            }
            PathBuf::from(s)
        }
        _ => settings::config_dir(&app),
    };
    let _ = std::fs::create_dir_all(&dir);
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn pick_pin_file(app: AppHandle) {
    pick_and_pin_file(&app);
}

#[tauri::command]
fn start_capture(app: AppHandle) {
    capture::start(&app);
}

#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            handle_args(app, argv, Some(cwd), false);
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let (settings, first_run) = Settings::load(&handle);
            if first_run {
                let _ = settings.save(&handle);
            }
            app.manage(AppState::new(settings.clone()));

            tray::create(&handle)?;
            let h = handle.clone();
            app.listen("pins-changed", move |_| tray::refresh(&h));

            let failed = register_hotkeys(&handle, &settings);
            if !failed.is_empty() {
                let lang = settings.lang();
                notify_error(
                    &handle,
                    &format!(
                        "{}\n{}\n\n{}",
                        i18n::tr(lang, "hotkey_failed"),
                        failed.join(", "),
                        settings::settings_path(&handle).display()
                    ),
                );
            }

            if first_run {
                open_window(&handle, "settings");
            }
            handle_args(
                &handle,
                std::env::args().collect(),
                std::env::current_dir()
                    .ok()
                    .map(|p| p.to_string_lossy().into_owned()),
                true,
            );
            Ok(())
        })
        .on_menu_event(|app, event| {
            pins::handle_menu_event(app, event.id().as_ref());
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event {
                let label = window.label();
                if label == "settings" {
                    let app = window.app_handle();
                    let s = app.state::<AppState>().settings.lock().unwrap().clone();
                    let _ = register_hotkeys(app, &s);
                } else if let Some(id) = label
                    .strip_prefix(pins::PIN_PREFIX)
                    .and_then(|s| s.parse::<u32>().ok())
                {
                    let app = window.app_handle();
                    app.state::<AppState>().pins.lock().unwrap().remove(&id);
                    let _ = app.emit("pins-changed", ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_lang,
            get_settings,
            default_settings,
            suspend_hotkeys,
            resume_hotkeys,
            save_settings,
            get_autostart,
            set_autostart,
            pick_folder,
            capture_info,
            capture_image,
            overlay_cancel,
            overlay_finish,
            pin_image,
            pin_context_menu,
            pin_resize,
            pin_nudge,
            open_history,
            copy_rgba,
            save_rgba,
            pin_rgba,
            copy_text,
            close_all_pins,
            history_list,
            history_get,
            history_pin,
            history_copy,
            history_save,
            history_delete,
            history_clear,
            open_dir,
            pick_pin_file,
            start_capture,
            app_version
        ])
        .build(tauri::generate_context!())
        .expect("error while building SnapPin");

    app.run(|_app, event| {
        // Keep running in the tray when the last window closes.
        if let RunEvent::ExitRequested {
            api, code: None, ..
        } = event
        {
            api.prevent_exit();
        }
    });
}
