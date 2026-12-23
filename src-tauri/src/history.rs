//! Screenshot history stored as PNG files.

use crate::{imaging, settings::Settings};
use image::RgbaImage;
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub name: String,
    pub modified: i64,
    pub size: u64,
}

pub fn dir(app: &AppHandle, settings: &Settings) -> PathBuf {
    let custom = settings.history_directory.trim();
    if !custom.is_empty() {
        return PathBuf::from(custom);
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("SnapPin"))
        .join("history")
}

fn is_image(p: &Path) -> bool {
    matches!(
        p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(),
        Some("png")
    )
}

pub fn list(dir: &Path) -> Vec<HistoryItem> {
    let mut items: Vec<HistoryItem> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| is_image(&e.path()) && e.file_name().to_string_lossy().starts_with("snap_"))
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            let modified = meta
                .modified()
                .ok()?
                .duration_since(std::time::UNIX_EPOCH)
                .ok()?
                .as_millis() as i64;
            Some(HistoryItem { name: e.file_name().to_string_lossy().into_owned(), modified, size: meta.len() })
        })
        .collect();
    items.sort_by(|a, b| b.name.cmp(&a.name));
    items
}

/// Resolve a history file name safely (no path traversal).
pub fn path_of(dir: &Path, name: &str) -> Option<PathBuf> {
    if name.is_empty() || name.contains(['/', '\\']) || name.contains("..") {
        return None;
    }
    let p = dir.join(name);
    p.is_file().then_some(p)
}

pub fn add(dir: PathBuf, limit: u32, img: RgbaImage, on_done: impl FnOnce() + Send + 'static) {
    if limit == 0 {
        return;
    }
    std::thread::spawn(move || {
        if std::fs::create_dir_all(&dir).is_err() {
            return;
        }
        let name = format!("snap_{}.png", chrono::Local::now().format("%Y%m%d_%H%M%S_%3f"));
        let _ = std::fs::write(dir.join(name), imaging::encode_png(&img, false));
        prune(&dir, limit);
        on_done();
    });
}

pub fn prune(dir: &Path, limit: u32) {
    for item in list(dir).into_iter().skip(limit as usize) {
        let _ = std::fs::remove_file(dir.join(item.name));
    }
}

pub fn clear(dir: &Path) {
    for item in list(dir) {
        let _ = std::fs::remove_file(dir.join(item.name));
    }
}
