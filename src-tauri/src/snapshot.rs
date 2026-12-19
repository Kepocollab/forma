//! Diagnostics + native reveal cover: PNG snapshots of our own WKWebViews (no Screen Recording
//! permission needed) and the main-app snapshot handed to the overlay before it hides main.
#![allow(clippy::missing_safety_doc)]

use serde_json::{json, Value};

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

    /// Converts a `takeSnapshotWithConfiguration` result into PNG (`4`) or JPEG (`3`) bytes.
    pub unsafe fn encode_image(
        image: *mut objc2::runtime::AnyObject,
        error: *mut objc2::runtime::AnyObject,
        file_type: usize,
    ) -> Result<Vec<u8>, String> {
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
        let encoded = send_id_2(rep, b"representationUsingType:properties:\0", file_type, empty);
        if encoded.is_null() {
            return Err("no image data".to_string());
        }
        let len = send_usize(encoded, b"length\0");
        let ptr = send_ptr(encoded, b"bytes\0");
        if ptr.is_null() || len == 0 {
            return Err("empty image data".to_string());
        }
        Ok(std::slice::from_raw_parts(ptr, len).to_vec())
    }
}

/// Captures any of our own webviews (`main`, `overlay`) into PNG (`4`) or JPEG (`3`) bytes.
#[cfg(target_os = "macos")]
pub async fn capture_image(
    app: &tauri::AppHandle,
    label: &str,
    timeout_ms: u64,
    file_type: usize,
) -> Result<Vec<u8>, String> {
    use crate::snapshot::mac::*;
    use block2::RcBlock;
    use objc2::runtime::AnyObject;
    use std::ffi::c_void;
    use std::time::Duration;
    use tauri::Manager;

    let window = app
        .get_webview_window(label)
        .ok_or_else(|| format!("no {label} window"))?;
    let (tx, rx) = std::sync::mpsc::channel::<Result<Vec<u8>, String>>();
    window
        .with_webview(move |webview| {
            let tx = tx.clone();
            let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| unsafe {
                let wk = webview.inner() as Id;
                let bt = tx.clone();
                let block = RcBlock::new(move |image: *mut AnyObject, error: *mut AnyObject| {
                    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        encode_image(image, error, file_type)
                    }))
                    .unwrap_or_else(|_| Err("snapshot callback panic".to_string()));
                    let _ = bt.send(result);
                });
                let msg: unsafe extern "C" fn() = objc_msgSend;
                let take: extern "C" fn(Id, *mut c_void, Id, *mut c_void) = std::mem::transmute(msg);
                // Null configuration = default snapshot; RcBlock is a transparent pointer wrapper.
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
    let waited = tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_millis(timeout_ms))
    })
    .await;
    match waited {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("snapshot timeout".to_string()),
        Err(_) => Err("snapshot join error".to_string()),
    }
}

#[cfg(not(target_os = "macos"))]
pub async fn capture_image(
    _app: &tauri::AppHandle,
    _label: &str,
    _timeout_ms: u64,
    _file_type: usize,
) -> Result<Vec<u8>, String> {
    Err("snapshot is macOS-only".to_string())
}

/// Diagnostics only: captures the overlay webview into a PNG file (transparent background kept).
pub async fn snapshot(app: &tauri::AppHandle, path: String) -> Result<(), String> {
    let bytes = capture_image(app, crate::overlay::OVERLAY_LABEL, 4000, 4).await?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

/// Snapshot of the real app window + its rect in overlay CSS pixels (top-left origin).
#[derive(Clone)]
pub struct Cover {
    pub png: Vec<u8>,
    pub mime: &'static str,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub trait_x: Option<f64>,
    pub trait_y: Option<f64>,
}

impl Cover {
    pub fn to_json(&self) -> Value {
        let mut out = json!({ "png": base64_encode(&self.png), "mime": self.mime, "x": self.x, "y": self.y, "w": self.w, "h": self.h });
        if let (Some(tx), Some(ty), Some(map)) = (self.trait_x, self.trait_y, out.as_object_mut()) {
            map.insert("traitX".into(), json!(tx));
            map.insert("traitY".into(), json!(ty));
        }
        out
    }
}

/// Captures `main` while it is still visible as fast JPEG (`3`) and maps its rect into overlay CSS px.
pub async fn capture_main_cover(app: &tauri::AppHandle) -> Option<Cover> {
    use tauri::Manager;
    let main = app.get_webview_window(crate::overlay::MAIN_LABEL)?;
    if main.is_visible().ok() == Some(false) { eprintln!("[snapshot] main hidden"); return None; }
    let bytes = match capture_image(app, crate::overlay::MAIN_LABEL, 2000, 3).await {
        Ok(bytes) if !bytes.is_empty() => bytes,
        Ok(_) => { eprintln!("[snapshot] empty main image"); return None; }
        Err(err) => { eprintln!("[snapshot] main image error: {err}"); return None; }
    };
    let (x, y, w, h) = cover_rect(app)?;
    Some(Cover { png: bytes, mime: "image/jpeg", x, y, w, h, trait_x: None, trait_y: None })
}

fn cover_rect(app: &tauri::AppHandle) -> Option<(f64, f64, f64, f64)> {
    use tauri::Manager;
    let main = app.get_webview_window(crate::overlay::MAIN_LABEL)?;
    let overlay = app.get_webview_window(crate::overlay::OVERLAY_LABEL)?;
    let pos = main.inner_position().ok()?;
    let size = main.inner_size().ok()?;
    let origin = overlay.outer_position().ok()?;
    let scale = overlay.scale_factor().ok().filter(|s| *s > 0.0)?;
    let main_scale = main.scale_factor().ok().filter(|s| *s > 0.0)?;
    if size.width < 8 || size.height < 8 { eprintln!("[snapshot] main size {}x{}", size.width, size.height); return None; }
    let (x, y) = (pos.x as f64 / main_scale - origin.x as f64 / scale, pos.y as f64 / main_scale - origin.y as f64 / scale);
    let (w, h) = (size.width as f64 / main_scale, size.height as f64 / main_scale);
    if w < 8.0 || h < 8.0 || ![x, y, w, h].iter().all(|v| v.is_finite()) { eprintln!("[snapshot] bad rect ({x},{y},{w},{h})"); return None; }
    Some((x, y, w, h))
}

/// Waits briefly for the in-flight capture (`seq`) and returns its cover JSON for the overlay.
pub fn read_cover(app: &tauri::AppHandle, seq: Option<u64>) -> Option<Value> {
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};
    use tauri::Manager;

    let state = app.try_state::<crate::OverlayState>()?;
    let current = state.enter_seq.load(Ordering::SeqCst);
    let target = seq.unwrap_or(current);
    if target == 0 || target != current {
        return None;
    }
    let deadline = Instant::now() + Duration::from_millis(1800);
    while state.capture_done.load(Ordering::SeqCst) < target {
        if state.enter_seq.load(Ordering::SeqCst) != target || Instant::now() >= deadline {
            return None;
        }
        std::thread::sleep(Duration::from_millis(6));
    }
    let json = state.cover.lock().ok()?.as_ref().map(Cover::to_json);
    json
}

/// Sends the queued launch payload to the overlay page as a `forma-launch` CustomEvent.
pub fn dispatch_launch(app: &tauri::AppHandle, payload: &Value) {
    if let Some(window) = crate::overlay::overlay_window(app) {
        // Escape line separators so the JSON literal stays valid in every JS engine.
        let raw = payload.to_string().replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029");
        let script = format!("window.dispatchEvent(new CustomEvent('forma-launch',{{detail:{raw}}}));");
        if let Err(err) = window.eval(&script) {
            eprintln!("[overlay] launch dispatch failed: {err}");
        }
    }
}

pub fn cover_event_script(seq: u64) -> String {
    format!("window.dispatchEvent(new CustomEvent('forma-cover',{{detail:{{seq:{seq}}}}}));")
}

pub fn with_cover_seq(mut payload: Value, seq: u64) -> Value {
    if let Some(map) = payload.as_object_mut() {
        map.insert("coverSeq".into(), json!(seq));
        payload
    } else {
        json!({ "coverSeq": seq })
    }
}

pub fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let n = ((chunk[0] as u32) << 16)
            | ((*chunk.get(1).unwrap_or(&0) as u32) << 8)
            | (*chunk.get(2).unwrap_or(&0) as u32);
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::base64_encode;

    #[test]
    fn encodes_cover_payloads() {
        assert_eq!(base64_encode(b"PNG"), "UE5H");
        assert_eq!(base64_encode(b"hi"), "aGk=");
        assert_eq!(base64_encode(b""), "");
    }
}
