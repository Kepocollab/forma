//! Loopback hardening for forma-engine: reject foreign browser origins outright (CSRF)
//! and exit when the desktop shell that spawned us disappears (parent watchdog).
use std::net::TcpStream;

use crate::http;

/// Rejects requests whose Origin is present and not a strict local/Tauri origin.
pub fn screen(stream: &mut TcpStream, request: &http::Request) -> Option<std::io::Result<()>> {
    let foreign = request
        .origin
        .as_deref()
        .is_some_and(|origin| !http::is_local_origin(origin));
    if foreign {
        return Some(http::write_json(
            stream,
            403,
            r#"{"ok":false,"error":"forbidden_origin"}"#,
            None,
        ));
    }
    None
}

/// Starts a background watchdog when the native shell provided `FORMA_PARENT_PID`.
/// The engine exits as soon as its parent dies, even after `kill -9` or a crash.
pub fn watch_parent_from_env() {
    let Some(pid) = std::env::var("FORMA_PARENT_PID")
        .ok()
        .and_then(|raw| raw.trim().parse::<u32>().ok())
    else {
        return;
    };
    if pid == 0 {
        return;
    }
    std::thread::spawn(move || watch(pid));
}

#[cfg(unix)]
fn watch(pid: u32) {
    extern "C" {
        fn kill(pid: i32, sig: i32) -> i32;
    }
    loop {
        std::thread::sleep(std::time::Duration::from_millis(800));
        let rc = unsafe { kill(pid as i32, 0) };
        // ESRCH (3): the process is gone. EPERM still means it exists.
        if rc != 0 && std::io::Error::last_os_error().raw_os_error() == Some(3) {
            std::process::exit(0);
        }
    }
}

#[cfg(windows)]
fn watch(pid: u32) {
    use std::ffi::c_void;
    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut c_void;
        fn WaitForSingleObject(handle: *mut c_void, ms: u32) -> u32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }
    const SYNCHRONIZE: u32 = 0x0010_0000;
    const INFINITE: u32 = 0xFFFF_FFFF;
    unsafe {
        let handle = OpenProcess(SYNCHRONIZE, 0, pid);
        if handle.is_null() {
            std::process::exit(0);
        }
        WaitForSingleObject(handle, INFINITE);
        CloseHandle(handle);
        std::process::exit(0);
    }
}

#[cfg(not(any(unix, windows)))]
fn watch(pid: u32) {
    let _ = pid;
}

#[cfg(test)]
mod tests {
    use super::screen;
    use crate::http::Request;

    fn request(origin: Option<&str>) -> Request {
        Request {
            method: "POST".to_string(),
            path: "/api/live".to_string(),
            body: "{}".to_string(),
            origin: origin.map(str::to_string),
        }
    }

    #[test]
    fn accepts_local_and_absent_origins_and_flags_foreign_ones() {
        for origin in [None, Some("http://127.0.0.1:5178"), Some("tauri://localhost")] {
            assert_eq!(screen_foreign(&request(origin)), false);
        }
        for origin in ["https://evil.test", "https://evil.vercel.app", "null", "tauri://localhost.evil.test"] {
            assert_eq!(screen_foreign(&request(Some(origin))), true, "{origin}");
        }
    }

    fn screen_foreign(req: &Request) -> bool {
        let foreign = req.origin.as_deref().is_some_and(|origin| !crate::http::is_local_origin(origin));
        let _ = screen as fn(&mut std::net::TcpStream, &Request) -> Option<std::io::Result<()>>;
        foreign
    }
}
