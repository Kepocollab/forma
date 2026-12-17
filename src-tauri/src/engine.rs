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
    engine_listening()
}

fn engine_listening() -> bool {
    let Ok(addr) = ENGINE_ADDR.parse::<SocketAddr>() else {
        return false;
    };
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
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

pub fn start(app: &AppHandle) {
    #[cfg(unix)]
    signals::install();

    if engine_listening() {
        eprintln!("[engine] reusing engine already listening on {ENGINE_ADDR}");
        app.manage(EngineState(Mutex::new(None)));
        return;
    }

    let mut spawned = None;
    for path in candidate_paths() {
        if !path.is_file() {
            continue;
        }
        let mut command = Command::new(&path);
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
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
