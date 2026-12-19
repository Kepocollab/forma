use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager};

const ENGINE_ADDR: &str = "127.0.0.1:4319";

struct EngineState(Mutex<Option<Child>>);

#[cfg(unix)]
mod signals {
    use std::sync::atomic::{AtomicI32, Ordering};

    static ENGINE_PID: AtomicI32 = AtomicI32::new(0);

    const SIGHUP: i32 = 1;
    const SIGINT: i32 = 2;
    const SIGKILL: i32 = 9;
    const SIGTERM: i32 = 15;

    extern "C" {
        fn signal(signum: i32, handler: extern "C" fn(i32)) -> usize;
        fn kill(pid: i32, sig: i32) -> i32;
        fn _exit(status: i32) -> !;
    }

    extern "C" fn terminate(signal_number: i32) {
        let pid = ENGINE_PID.load(Ordering::SeqCst);
        if pid > 0 {
            unsafe {
                kill(pid, SIGKILL);
            }
        }
        unsafe { _exit(128 + signal_number) }
    }

    pub fn install() {
        unsafe {
            let _ = signal(SIGHUP, terminate);
            let _ = signal(SIGINT, terminate);
            let _ = signal(SIGTERM, terminate);
        }
    }

    pub fn set(pid: u32) {
        ENGINE_PID.store(pid as i32, Ordering::SeqCst);
    }

    pub fn clear() {
        ENGINE_PID.store(0, Ordering::SeqCst);
    }
}

pub fn listening() -> bool {
    engine_healthy()
}

/// Only reuse a listener on 4319 when it proves it is our engine (no port squatting).
fn engine_healthy() -> bool {
    let Ok(addr) = ENGINE_ADDR.parse::<SocketAddr>() else {
        return false;
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(250)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(250)));
    if stream
        .write_all(b"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
        .is_err()
    {
        return false;
    }
    let mut buf = [0u8; 512];
    let mut total = 0;
    while total < buf.len() {
        match stream.read(&mut buf[total..]) {
            Ok(0) | Err(_) => break,
            Ok(read) => total += read,
        }
    }
    String::from_utf8_lossy(&buf[..total]).contains("forma-rust")
}

fn binary_name() -> &'static str {
    if cfg!(windows) {
        "forma-engine.exe"
    } else {
        "forma-engine"
    }
}

fn candidate_paths() -> Vec<PathBuf> {
    let exe_name = binary_name();
    let mut paths = Vec::new();

    if cfg!(debug_assertions) {
        paths.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../engine-rs/target/release")
                .join(exe_name),
        );
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            paths.push(dir.join(exe_name));
        }
    }

    if cfg!(debug_assertions) {
        paths.push(PathBuf::from("engine-rs/target/release").join(exe_name));
        paths.push(PathBuf::from("../engine-rs/target/release").join(exe_name));
    }

    paths
}

fn kill_child(slot: &Mutex<Option<Child>>) {
    let Ok(mut guard) = slot.lock() else {
        return;
    };
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
        #[cfg(unix)]
        signals::clear();
    }
}

impl Drop for EngineState {
    fn drop(&mut self) {
        kill_child(&self.0);
    }
}

fn resolve_env_dir(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(cwd) = std::env::current_dir() {
        if cwd.join(".env").is_file() { return Some(cwd); }
    }
    if let Ok(cfg) = app.path().app_config_dir() {
        if cfg.join(".env").is_file() { return Some(cfg); }
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent();
        for _ in 0..12 {
            let Some(cur) = dir else { break };
            if cur.join(".env").is_file() { return Some(cur.to_path_buf()); }
            dir = cur.parent();
        }
    }
    std::env::var_os("HOME")
        .filter(|h| !h.is_empty())
        .or_else(|| std::env::var_os("USERPROFILE").filter(|h| !h.is_empty()))
        .map(PathBuf::from)
        .map(|h| h.join(".forma"))
        .filter(|d| d.join(".env").is_file())
}

pub fn start(app: &AppHandle) {
    #[cfg(unix)]
    signals::install();

    if engine_healthy() {
        eprintln!("[engine] reusing healthy engine on {ENGINE_ADDR}");
        app.manage(EngineState(Mutex::new(None)));
        return;
    }

    let env_dir = resolve_env_dir(app);
    let mut spawned = None;
    for path in candidate_paths() {
        if !path.is_file() {
            continue;
        }
        let mut command = Command::new(&path);
        if let Some(ref dir) = env_dir {
            command.current_dir(dir);
        }
        command
            .env("FORMA_PARENT_PID", std::process::id().to_string())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flash
        }
        match command.spawn() {
            Ok(child) => {
                #[cfg(unix)]
                signals::set(child.id());
                eprintln!("[engine] started {} (pid {})", path.display(), child.id());
                spawned = Some(child);
                break;
            }
            Err(err) => eprintln!("[engine] failed to start {}: {err}", path.display()),
        }
    }

    if spawned.is_none() {
        eprintln!("[engine] no engine binary found; continuing without local engine");
    }
    app.manage(EngineState(Mutex::new(spawned)));
}

pub fn stop(app: &AppHandle) {
    if let Some(state) = app.try_state::<EngineState>() {
        kill_child(&state.0);
    }
}
