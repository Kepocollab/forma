//! Diagnostics: PNG snapshot of the real overlay WKWebView (no Screen Recording permission
//! needed because the app snapshots its own webview). Only used by the live proof harness.
#![allow(clippy::missing_safety_doc)]

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::{c_char, c_void};

    pub type Id = *mut c_void;

    extern "C" {
        pub fn objc_getClass(name: *const c_char) -> Id;
        pub fn sel_registerName(name: *const c_char) -> *mut c_void;
        pub fn objc_msgSend();
    }

    pub unsafe fn sel(name: &[u8]) -> *mut c_void {
        sel_registerName(name.as_ptr() as *const c_char)
    }

    pub unsafe fn send_id(obj: Id, name: &[u8]) -> Id {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let f: extern "C" fn(Id, *mut c_void) -> Id = std::mem::transmute(msg);
        f(obj, sel(name))
    }

    pub unsafe fn send_id_arg(obj: Id, name: &[u8], arg: Id) -> Id {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let f: extern "C" fn(Id, *mut c_void, Id) -> Id = std::mem::transmute(msg);
        f(obj, sel(name), arg)
    }

    pub unsafe fn send_id_2(obj: Id, name: &[u8], a: usize, b: Id) -> Id {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let f: extern "C" fn(Id, *mut c_void, usize, Id) -> Id = std::mem::transmute(msg);
        f(obj, sel(name), a, b)
    }

    pub unsafe fn send_usize(obj: Id, name: &[u8]) -> usize {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let f: extern "C" fn(Id, *mut c_void) -> usize = std::mem::transmute(msg);
        f(obj, sel(name))
    }

    pub unsafe fn send_ptr(obj: Id, name: &[u8]) -> *const u8 {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let f: extern "C" fn(Id, *mut c_void) -> *const u8 = std::mem::transmute(msg);
        f(obj, sel(name))
    }
}

/// Captures the overlay webview into a PNG file (transparent background preserved).
#[cfg(target_os = "macos")]
pub async fn snapshot(app: &tauri::AppHandle, path: String) -> Result<(), String> {
    use crate::snapshot::mac::*;
    use block2::RcBlock;
    use objc2::runtime::AnyObject;
    use std::ffi::{c_char, c_void};
    use std::time::Duration;
    use tauri::Manager;

    let window = app
        .get_webview_window("overlay")
        .ok_or_else(|| "no overlay window".to_string())?;
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    window
        .with_webview(move |webview| {
            let tx = tx.clone();
            let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| unsafe {
                let wk = webview.inner() as Id;
                let bt = tx.clone();
                let block = RcBlock::new(move |image: *mut AnyObject, error: *mut AnyObject| {
                    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        if !error.is_null() {
                            let desc = send_id(error.cast(), b"localizedDescription\0");
                            let cstr = send_ptr(desc, b"UTF8String\0") as *const c_char;
                            return Err(if cstr.is_null() {
                                "snapshot error".to_string()
                            } else {
                                std::ffi::CStr::from_ptr(cstr).to_string_lossy().into_owned()
                            });
                        }
                        if image.is_null() {
                            return Err("empty snapshot".to_string());
                        }
                        let tiff = send_id(image.cast(), b"TIFFRepresentation\0");
                        if tiff.is_null() {
                            return Err("no tiff".to_string());
                        }
                        let rep_cls = objc_getClass(c"NSBitmapImageRep".as_ptr());
                        let rep = send_id_arg(rep_cls, b"imageRepWithData:\0", tiff);
                        if rep.is_null() {
                            return Err("no bitmap rep".to_string());
                        }
                        let dict_cls = objc_getClass(c"NSDictionary".as_ptr());
                        let empty = send_id(dict_cls, b"dictionary\0");
                        let png = send_id_2(rep, b"representationUsingType:properties:\0", 4, empty);
                        if png.is_null() {
                            return Err("no png data".to_string());
                        }
                        let len = send_usize(png, b"length\0");
                        let ptr = send_ptr(png, b"bytes\0");
                        if ptr.is_null() || len == 0 {
                            return Err("empty png data".to_string());
                        }
                        let bytes = std::slice::from_raw_parts(ptr, len);
                        std::fs::write(&path, bytes).map_err(|e| e.to_string())
                    }));
                    let out = match result {
                        Ok(r) => r,
                        Err(_) => Err("snapshot callback panic".to_string()),
                    };
                    let _ = bt.send(out);
                });
                let msg: unsafe extern "C" fn() = objc_msgSend;
                let take: extern "C" fn(Id, *mut c_void, Id, *mut c_void) = std::mem::transmute(msg);
                // Null configuration = default snapshot; pass the real block pointer (RcBlock is
                // a transparent pointer wrapper, so as_ptr gives the Objective-C block object).
                take(
                    wk,
                    sel(b"takeSnapshotWithConfiguration:completionHandler:\0"),
                    std::ptr::null_mut(),
                    RcBlock::as_ptr(&block) as *mut c_void,
                );
                std::mem::forget(block);
            }));
            if outcome.is_err() {
                let _ = tx.send(Err("snapshot panic".to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
    let waited =
        tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(Duration::from_secs(4))).await;
    match waited {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("snapshot timeout".to_string()),
        Err(_) => Err("snapshot join error".to_string()),
    }
}

#[cfg(not(target_os = "macos"))]
pub async fn snapshot(_app: &tauri::AppHandle, _path: String) -> Result<(), String> {
    Err("snapshot is macOS-only".to_string())
}
