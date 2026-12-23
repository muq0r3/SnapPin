use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// "auto" | "zh" | "en"
    pub language: String,
    pub capture_hotkey: String,
    pub pin_hotkey: String,
    pub toggle_pins_hotkey: String,
    /// Empty = default (<app data>/history)
    pub history_directory: String,
    pub history_limit: u32,
    /// Empty = disabled
    pub auto_save_directory: String,
    /// chrono strftime pattern, without extension
    pub file_name_template: String,
    /// "pin" | "copy" | "save" — action for Enter / double click in the editor
    pub default_action: String,
    /// Also copy the image to the clipboard when pinning
    pub copy_on_pin: bool,
    pub show_magnifier: bool,
    pub detect_windows: bool,
}

pub fn default_hotkeys() -> (&'static str, &'static str, &'static str) {
    if cfg!(target_os = "macos") {
        ("Ctrl+Cmd+A", "Ctrl+Cmd+P", "Ctrl+Cmd+H")
    } else {
        ("Ctrl+Alt+A", "Ctrl+Alt+P", "Ctrl+Alt+H")
    }
}

impl Default for Settings {
    fn default() -> Self {
        let (c, p, t) = default_hotkeys();
        Settings {
            language: "auto".into(),
            capture_hotkey: c.into(),
            pin_hotkey: p.into(),
            toggle_pins_hotkey: t.into(),
            history_directory: String::new(),
            history_limit: 50,
            auto_save_directory: String::new(),
            file_name_template: "SnapPin_%Y%m%d_%H%M%S".into(),
            default_action: "pin".into(),
            copy_on_pin: true,
            show_magnifier: true,
            detect_windows: true,
        }
    }
}

pub fn config_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_config_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("SnapPin"))
}

pub fn settings_path(app: &AppHandle) -> PathBuf {
    config_dir(app).join("settings.json")
}

impl Settings {
    /// Returns the settings and whether this is the first run (no file yet).
    pub fn load(app: &AppHandle) -> (Settings, bool) {
        let path = settings_path(app);
        match std::fs::read_to_string(&path) {
            Ok(text) => {
                let mut s: Settings = serde_json::from_str(&text).unwrap_or_default();
                s.sanitize();
                (s, false)
            }
            Err(_) => (Settings::default(), true),
        }
    }

    pub fn save(&self, app: &AppHandle) -> Result<(), String> {
        let path = settings_path(app);
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let text = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        std::fs::write(&path, text).map_err(|e| e.to_string())
    }

    pub fn sanitize(&mut self) {
        let d = Settings::default();
        if self.capture_hotkey.trim().is_empty() {
            self.capture_hotkey = d.capture_hotkey;
        }
        if self.pin_hotkey.trim().is_empty() {
            self.pin_hotkey = d.pin_hotkey;
        }
        if self.file_name_template.trim().is_empty() {
            self.file_name_template = d.file_name_template;
        }
        if !matches!(self.language.as_str(), "auto" | "zh" | "en") {
            self.language = "auto".into();
        }
        if !matches!(self.default_action.as_str(), "pin" | "copy" | "save") {
            self.default_action = "pin".into();
        }
        self.history_limit = self.history_limit.min(1000);
    }

    /// Resolved UI language: "zh" or "en".
    pub fn lang(&self) -> &'static str {
        match self.language.as_str() {
            "zh" => "zh",
            "en" => "en",
            _ => {
                let loc = sys_locale::get_locale().unwrap_or_default().to_lowercase();
                if loc.starts_with("zh") {
                    "zh"
                } else {
                    "en"
                }
            }
        }
    }
}
