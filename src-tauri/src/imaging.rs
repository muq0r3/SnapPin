//! Image helpers: encoding, decoding, clipboard and file output.

use image::{codecs::png::{CompressionType, FilterType, PngEncoder}, ImageEncoder, RgbaImage};
use std::path::Path;
use std::sync::Mutex;

pub fn encode_png(img: &RgbaImage, fast: bool) -> Vec<u8> {
    let mut out = Vec::with_capacity(img.as_raw().len() / 4);
    let (comp, filter) = if fast {
        (CompressionType::Fast, FilterType::Adaptive)
    } else {
        (CompressionType::Default, FilterType::Adaptive)
    };
    let _ = PngEncoder::new_with_quality(&mut out, comp, filter).write_image(
        img.as_raw(),
        img.width(),
        img.height(),
        image::ExtendedColorType::Rgba8,
    );
    out
}

pub fn decode(bytes: &[u8]) -> Result<RgbaImage, String> {
    image::load_from_memory(bytes)
        .map(|i| i.to_rgba8())
        .map_err(|e| e.to_string())
}

pub fn save_to(img: &RgbaImage, path: &Path) -> Result<(), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    match ext.as_str() {
        "jpg" | "jpeg" | "bmp" => {
            // Formats without (good) alpha support: flatten onto white.
            let mut rgb = image::RgbImage::new(img.width(), img.height());
            for (x, y, p) in img.enumerate_pixels() {
                let a = p[3] as u32;
                let blend = |c: u8| ((c as u32 * a + 255 * (255 - a)) / 255) as u8;
                rgb.put_pixel(x, y, image::Rgb([blend(p[0]), blend(p[1]), blend(p[2])]));
            }
            rgb.save(path).map_err(|e| e.to_string())
        }
        "webp" => img.save(path).map_err(|e| e.to_string()),
        _ => std::fs::write(path, encode_png(img, false)).map_err(|e| e.to_string()),
    }
}

/// A long-lived clipboard handle. On Linux the clipboard content is served by
/// the owning process, so we keep one instance alive for the app lifetime.
pub struct Clip(pub Mutex<Option<arboard::Clipboard>>);

impl Clip {
    pub fn new() -> Self {
        Clip(Mutex::new(arboard::Clipboard::new().ok()))
    }

    fn with<T>(&self, f: impl FnOnce(&mut arboard::Clipboard) -> Result<T, arboard::Error>) -> Result<T, String> {
        let mut guard = self.0.lock().unwrap();
        if guard.is_none() {
            *guard = arboard::Clipboard::new().ok();
        }
        match guard.as_mut() {
            Some(c) => f(c).map_err(|e| e.to_string()),
            None => Err("clipboard unavailable".into()),
        }
    }

    pub fn set_image(&self, img: &RgbaImage) -> Result<(), String> {
        self.with(|c| {
            c.set_image(arboard::ImageData {
                width: img.width() as usize,
                height: img.height() as usize,
                bytes: std::borrow::Cow::Borrowed(img.as_raw()),
            })
        })
    }

    pub fn get_image(&self) -> Option<RgbaImage> {
        self.with(|c| c.get_image())
            .ok()
            .and_then(|d| RgbaImage::from_raw(d.width as u32, d.height as u32, d.bytes.into_owned()))
    }

    pub fn get_text(&self) -> Option<String> {
        self.with(|c| c.get_text()).ok()
    }

    pub fn set_text(&self, text: &str) -> Result<(), String> {
        self.with(|c| c.set_text(text.to_string()))
    }
}
