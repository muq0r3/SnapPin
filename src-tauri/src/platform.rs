//! Platform-specific tweaks.

#[cfg(target_os = "macos")]
pub fn raise_overlay(app: &tauri::AppHandle, win: &tauri::WebviewWindow) {
    let win = win.clone();
    let _ = app.run_on_main_thread(move || {
        use objc2::runtime::AnyObject;
        if let Ok(ptr) = win.ns_window() {
            unsafe {
                let obj = &*(ptr as *mut AnyObject);
                // NSScreenSaverWindowLevel: above the menu bar and the Dock.
                let _: () = objc2::msg_send![obj, setLevel: 1000isize];
                // canJoinAllSpaces | fullScreenAuxiliary
                let _: () = objc2::msg_send![obj, setCollectionBehavior: (1usize << 0) | (1usize << 8)];
            }
        }
    });
}

#[cfg(target_os = "macos")]
pub fn pin_on_all_spaces(app: &tauri::AppHandle, win: &tauri::WebviewWindow) {
    let win = win.clone();
    let _ = app.run_on_main_thread(move || {
        use objc2::runtime::AnyObject;
        if let Ok(ptr) = win.ns_window() {
            unsafe {
                let obj = &*(ptr as *mut AnyObject);
                let _: () = objc2::msg_send![obj, setCollectionBehavior: (1usize << 0) | (1usize << 8)];
            }
        }
    });
}
