//! System tray icon and menu.

use crate::{history, i18n::tr, pins, state::AppState};
use tauri::{
    menu::{CheckMenuItem, IsMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};
use tauri_plugin_autostart::ManagerExt as _;

const TRAY_ID: &str = "snappin-tray";

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_menu(app)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("SnapPin")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu_event)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                crate::capture::start(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

pub fn refresh(app: &AppHandle) {
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let (Some(tray), Ok(menu)) = (app2.tray_by_id(TRAY_ID), build_menu(&app2)) {
            let _ = tray.set_menu(Some(menu));
        }
    });
}

fn with_hotkey(label: &str, hotkey: &str) -> String {
    if hotkey.trim().is_empty() {
        label.to_string()
    } else {
        format!("{label}    {hotkey}")
    }
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let state = app.state::<AppState>();
    let settings = state.settings.lock().unwrap().clone();
    let l = settings.lang();

    let capture = MenuItem::with_id(app, "capture", with_hotkey(tr(l, "capture"), &settings.capture_hotkey), true, None::<&str>)?;
    let capture_delay = MenuItem::with_id(app, "capture_delay", tr(l, "capture_delay"), true, None::<&str>)?;
    let pin_clip = MenuItem::with_id(app, "pin_clipboard", with_hotkey(tr(l, "pin_clipboard"), &settings.pin_hotkey), true, None::<&str>)?;
    let pin_file = MenuItem::with_id(app, "pin_file", tr(l, "pin_file"), true, None::<&str>)?;

    let pin_count = pins::windows(app).len();
    let pins_menu = Submenu::with_items(
        app,
        format!("{} ({pin_count})", tr(l, "pins")),
        true,
        &[
            &MenuItem::with_id(app, "pins_toggle", with_hotkey(tr(l, "pins_toggle"), &settings.toggle_pins_hotkey), pin_count > 0, None::<&str>)?,
            &MenuItem::with_id(app, "pins_unclick", tr(l, "pins_unclick"), pin_count > 0, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "pins_close", tr(l, "pins_close"), pin_count > 0, None::<&str>)?,
        ],
    )?;

    let hist_dir = history::dir(app, &settings);
    let items = history::list(&hist_dir);
    let mut hist_entries: Vec<MenuItem<Wry>> = Vec::new();
    for item in items.iter().take(10) {
        // snap_YYYYmmdd_HHMMSS_mmm.png -> "YYYY-mm-dd HH:MM:SS"
        let n = &item.name;
        let label = if n.len() >= 20 {
            format!("{}-{}-{} {}:{}:{}", &n[5..9], &n[9..11], &n[11..13], &n[14..16], &n[16..18], &n[18..20])
        } else {
            n.clone()
        };
        hist_entries.push(MenuItem::with_id(app, format!("hist:{n}"), label, true, None::<&str>)?);
    }
    let none_item = MenuItem::with_id(app, "noop", tr(l, "history_none"), false, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let hist_window = MenuItem::with_id(app, "history_window", tr(l, "history_window"), true, None::<&str>)?;
    let hist_clear = MenuItem::with_id(app, "history_clear", tr(l, "history_clear"), !items.is_empty(), None::<&str>)?;
    let mut hist_refs: Vec<&dyn IsMenuItem<Wry>> = Vec::new();
    if hist_entries.is_empty() {
        hist_refs.push(&none_item);
    } else {
        for e in &hist_entries {
            hist_refs.push(e);
        }
    }
    hist_refs.push(&sep1);
    hist_refs.push(&hist_window);
    hist_refs.push(&hist_clear);
    let history_menu = Submenu::with_items(app, tr(l, "history"), true, &hist_refs)?;

    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let settings_item = MenuItem::with_id(app, "settings", tr(l, "settings"), true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", tr(l, "autostart"), true, autostart_on, None::<&str>)?;
    let about = MenuItem::with_id(app, "about", format!("{} v{}", tr(l, "about"), env!("CARGO_PKG_VERSION")), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", tr(l, "quit"), true, None::<&str>)?;

    Menu::with_items(
        app,
        &[
            &capture,
            &capture_delay,
            &pin_clip,
            &pin_file,
            &PredefinedMenuItem::separator(app)?,
            &pins_menu,
            &history_menu,
            &PredefinedMenuItem::separator(app)?,
            &settings_item,
            &autostart,
            &about,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    match id {
        "capture" => crate::capture::start(app),
        "capture_delay" => {
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(3));
                crate::capture::start(&app);
            });
        }
        "pin_clipboard" => pins::from_clipboard(app),
        "pin_file" => crate::pick_and_pin_file(app),
        "pins_toggle" => pins::toggle_visibility(app),
        "pins_unclick" => pins::disable_click_through(app),
        "pins_close" => pins::close_all(app),
        "history_window" => crate::open_window(app, "history"),
        "history_clear" => {
            let state = app.state::<AppState>();
            let dir = history::dir(app, &state.settings.lock().unwrap());
            history::clear(&dir);
            refresh(app);
        }
        "settings" => crate::open_window(app, "settings"),
        "autostart" => {
            let al = app.autolaunch();
            let on = al.is_enabled().unwrap_or(false);
            let _ = if on { al.disable() } else { al.enable() };
            refresh(app);
        }
        "about" => {
            use tauri_plugin_opener::OpenerExt;
            let _ = app.opener().open_url("https://muq0r3.github.io/SnapPin/", None::<&str>);
        }
        "quit" => app.exit(0),
        other => {
            if let Some(name) = other.strip_prefix("hist:") {
                let state = app.state::<AppState>();
                let dir = history::dir(app, &state.settings.lock().unwrap());
                if let Some(p) = history::path_of(&dir, name) {
                    pins::from_file(app, &p);
                }
            }
        }
    }
}
