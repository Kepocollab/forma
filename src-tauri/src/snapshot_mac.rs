//! macOS WKWebView PNG/JPEG capture via `takeSnapshotWithConfiguration:completionHandler:`.
#![allow(clippy::missing_safety_doc)]

use std::ffi::{c_char, c_void};
use std::time::Duration;

use block2::RcBlock;
use objc2::runtime::AnyObject;
use tauri::Manager;

type Id = *mut c_void;

extern "C" {
    fn objc_getClass(name: *const c_char) -> Id;
    fn sel_registerName(name: *const c_char) -> *mut c_void;
    fn objc_msgSend();
}

unsafe fn sel(name: &[u8]) -> *mut c_void {
    sel_registerName(name.as_ptr() as *const c_char)
}

unsafe fn send_id(obj: Id, name: &[u8]) -> Id {
    let msg: unsafe extern "C" fn() = objc_msgSend;
    let f: extern "C" fn(Id, *mut c_void) -> Id = std::mem::transmute(msg);
    f(obj, sel(name))
}

unsafe fn send_id_arg(obj: Id, name: &[u8], arg: Id) -> Id {
    let msg: unsafe extern "C" fn() = objc_msgSend;
    let f: extern "C" fn(Id, *mut c_void, Id) -> Id = std::mem::transmute(msg);
    f(obj, sel(name), arg)
}

unsafe fn send_id_2(obj: Id, name: &[u8], a: usize, b: Id) -> Id {
    let msg: unsafe extern "C" fn() = objc_msgSend;
    let f: extern "C" fn(Id, *mut c_void, usize, Id) -> Id = std::mem::transmute(msg);
    f(obj, sel(name), a, b)
}

unsafe fn send_usize(obj: Id, name: &[u8]) -> usize {
    let msg: unsafe extern "C" fn() = objc_msgSend;
    let f: extern "C" fn(Id, *mut c_void) -> usize = std::mem::transmute(msg);
    f(obj, sel(name))
}

unsafe fn send_ptr(obj: Id, name: &[u8]) -> *const u8 {
    let msg: unsafe extern "C" fn() = objc_msgSend;
    let f: extern "C" fn(Id, *mut c_void) -> *const u8 = std::mem::transmute(msg);
    f(obj, sel(name))
}

/// Converts a `takeSnapshotWithConfiguration` result into PNG (`4`) or JPEG (`3`) bytes.
unsafe fn encode_image(
    image: *mut AnyObject,
    error: *mut AnyObject,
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

/// Captures any of our own webviews (`main`, `overlay`) into PNG (`4`) or JPEG (`3`) bytes.
pub async fn capture_image(
    app: &tauri::AppHandle,
    label: &str,
    timeout_ms: u64,
    file_type: usize,
) -> Result<Vec<u8>, String> {
    let window = app
        .get_webview_window(label)
        .ok_or_else(|| format!("no {label} window"))?;
    let (tx, rx) = std::sync::mpsc::channel::<Result<Vec<u8>, String>>();
    window
        .with_webview(move |webview| unsafe {
            let wk = webview.inner() as Id;
            let block = RcBlock::new(move |image: *mut AnyObject, error: *mut AnyObject| {
                let _ = tx.send(encode_image(image, error, file_type));
            });
            let msg: unsafe extern "C" fn() = objc_msgSend;
            let take: extern "C" fn(Id, *mut c_void, Id, *mut c_void) = std::mem::transmute(msg);
            // Null configuration = default snapshot; ObjC copies the escaping block synchronously
            // before returning, so dropping `block` releases only our local strong ref cleanly.
            take(
                wk,
                sel(b"takeSnapshotWithConfiguration:completionHandler:\0"),
                std::ptr::null_mut(),
                RcBlock::as_ptr(&block) as *mut c_void,
            );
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
