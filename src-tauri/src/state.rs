use crate::{capture::MonitorCapture, imaging::Clip, settings::Settings};
use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicBool, AtomicU32},
    Arc, Mutex,
};

pub struct PinData {
    pub png: Arc<Vec<u8>>,
}

pub struct AppState {
    pub settings: Mutex<Settings>,
    pub captures: Mutex<Vec<MonitorCapture>>,
    pub pins: Mutex<HashMap<u32, PinData>>,
    pub next_pin: AtomicU32,
    pub busy: AtomicBool,
    pub pins_hidden: AtomicBool,
    pub clip: Clip,
}

impl AppState {
    pub fn new(settings: Settings) -> Self {
        AppState {
            settings: Mutex::new(settings),
            captures: Mutex::new(Vec::new()),
            pins: Mutex::new(HashMap::new()),
            next_pin: AtomicU32::new(1),
            busy: AtomicBool::new(false),
            pins_hidden: AtomicBool::new(false),
            clip: Clip::new(),
        }
    }

    pub fn lang(&self) -> String {
        self.settings.lock().unwrap().lang().to_string()
    }
}
