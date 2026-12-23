//! Screen capture session and the full-screen selection overlays.

use crate::state::AppState;
use image::RgbaImage;
use serde::Serialize;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

#[derive(Serialize, Clone, Copy, Debug)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

pub struct MonitorCapture {
    pub image: RgbaImage,
    /// Physical position / size of the monitor in the desktop (Tauri coordinates).
    pub pos: PhysicalPosition<i32>,
    pub size: PhysicalSize<u32>,
    pub scale: f64,
    /// Visible windows in image-pixel coordinates relative to this monitor, top-most first.
    pub windows: Vec<Rect>,
}

pub const OVERLAY_PREFIX: &str = "overlay-";

pub fn overlays(app: &AppHandle) -> Vec<tauri::WebviewWindow> {
    app.webview_windows()
        .into_iter()
        .filter(|(l, _)| l.starts_with(OVERLAY_PREFIX))
        .map(|(_, w)| w)
        .collect()
}

pub fn close_overlays(app: &AppHandle) {
    for w in overlays(app) {
        let _ = w.destroy();
    }
    let state = app.state::<AppState>();
    state.captures.lock().unwrap().clear();
    state.busy.store(false, Ordering::SeqCst);
}

fn match_monitor(xm: &xcap::Monitor, tms: &[tauri::Monitor]) -> Option<tauri::Monitor> {
    let (x, y) = (xm.x().unwrap_or(0), xm.y().unwrap_or(0));
    tms.iter()
        .min_by_key(|tm| {
            let p = tm.position();
            let s = tm.scale_factor();
            let d_phys = (p.x - x).abs() + (p.y - y).abs();
            let d_log = ((p.x as f64 / s) as i32 - x).abs() + ((p.y as f64 / s) as i32 - y).abs();
            d_phys.min(d_log)
        })
        .cloned()
}

struct WinInfo {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    z: i32,
}

fn list_windows() -> Vec<WinInfo> {
    let mut out: Vec<WinInfo> = xcap::Window::all()
        .unwrap_or_default()
        .into_iter()
        .filter(|w| !w.is_minimized().unwrap_or(true))
        .filter_map(|w| {
            let info = WinInfo {
                x: w.x().ok()?,
                y: w.y().ok()?,
                w: w.width().ok()? as i32,
                h: w.height().ok()? as i32,
                z: w.z().unwrap_or(0),
            };
            (info.w >= 24 && info.h >= 24).then_some(info)
        })
        .collect();
    out.sort_by(|a, b| b.z.cmp(&a.z));
    out
}

/// Capture all monitors and open one selection overlay per monitor.
pub fn start(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.busy.swap(true, Ordering::SeqCst) {
        // Already capturing: bring overlays to front instead.
        for w in overlays(app) {
            let _ = w.set_focus();
        }
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = do_capture(&app) {
            close_overlays(&app);
            let lang = app.state::<AppState>().lang();
            crate::notify_error(&app, &format!("{}{}", crate::i18n::tr(&lang, "capture_failed"), e));
        }
    });
}

fn do_capture(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let detect = state.settings.lock().unwrap().detect_windows;
    let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    if monitors.is_empty() {
        return Err("no monitor found".into());
    }
    let tauri_monitors = app.available_monitors().map_err(|e| e.to_string())?;
    let windows = if detect { list_windows() } else { Vec::new() };

    let mut caps = Vec::new();
    for xm in &monitors {
        let image = xm.capture_image().map_err(|e| e.to_string())?;
        let (pos, size, scale) = match match_monitor(xm, &tauri_monitors) {
            Some(tm) => (*tm.position(), *tm.size(), tm.scale_factor()),
            None => (
                PhysicalPosition::new(xm.x().unwrap_or(0), xm.y().unwrap_or(0)),
                PhysicalSize::new(image.width(), image.height()),
                1.0,
            ),
        };
        let (mx, my) = (xm.x().unwrap_or(0), xm.y().unwrap_or(0));
        let k = image.width() as f64 / xm.width().unwrap_or(image.width()).max(1) as f64;
        let (iw, ih) = (image.width() as i32, image.height() as i32);
        let rects = windows
            .iter()
            .filter_map(|w| {
                let r = Rect {
                    x: ((w.x - mx) as f64 * k).round() as i32,
                    y: ((w.y - my) as f64 * k).round() as i32,
                    w: (w.w as f64 * k).round() as i32,
                    h: (w.h as f64 * k).round() as i32,
                };
                // clip to the monitor
                let x0 = r.x.max(0);
                let y0 = r.y.max(0);
                let x1 = (r.x + r.w).min(iw);
                let y1 = (r.y + r.h).min(ih);
                (x1 - x0 > 8 && y1 - y0 > 8).then_some(Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
            })
            .collect();
        caps.push(MonitorCapture { image, pos, size, scale, windows: rects });
    }

    let geometry: Vec<_> = caps.iter().map(|c| (c.pos, c.size, c.scale)).collect();
    *state.captures.lock().unwrap() = caps;

    for (i, (pos, size, scale)) in geometry.into_iter().enumerate() {
        let label = format!("{OVERLAY_PREFIX}{i}");
        #[allow(unused_mut)]
        let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("overlay.html".into()))
            .title("SnapPin")
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .focused(true)
            .shadow(false)
            .position(pos.x as f64 / scale, pos.y as f64 / scale)
            .inner_size(size.width as f64 / scale, size.height as f64 / scale);
        #[cfg(target_os = "linux")]
        {
            builder = builder.fullscreen(true);
        }
        let win = builder.build().map_err(|e| e.to_string())?;
        #[cfg(not(target_os = "linux"))]
        {
            let _ = win.set_position(pos);
            let _ = win.set_size(size);
        }
        #[cfg(target_os = "macos")]
        crate::platform::raise_overlay(app, &win);
        let _ = win;
    }
    Ok(())
}
