//! Hardened `curl` subprocess transport for `forma-engine`'s live SSE bridge.
//!
//! Credentials ride inside an owner-only (`0600` on Unix) temporary config file
//! passed via `-K`, so keys never appear on argv or in stderr diagnostics.

use std::fs::OpenOptions;
use std::io::{self, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

const MAX_STDERR_BYTES: usize = 2048;
const MAX_DIAG_CHARS: usize = 200;

/// Safe cancellation handle for aborting a silent upstream `curl` on client disconnect.
#[derive(Clone)]
pub(super) struct CurlStop {
    active_pid: Arc<Mutex<Option<u32>>>,
    client_gone: Arc<AtomicBool>,
}

impl CurlStop {
    fn new(pid: u32) -> Self {
        Self {
            active_pid: Arc::new(Mutex::new(Some(pid))),
            client_gone: Arc::new(AtomicBool::new(false)),
        }
    }

    pub(super) fn client_gone(&self) -> bool {
        self.client_gone.load(Ordering::Acquire)
    }

    pub(super) fn stop_on_disconnect(&self) {
        self.client_gone.store(true, Ordering::Release);
        let guard = self.active_pid.lock().unwrap_or_else(|poison| poison.into_inner());
        let Some(pid) = *guard else { return; };
        terminate_pid(pid);
    }
}

#[cfg(unix)]
fn terminate_pid(pid: u32) {
    if pid == 0 || pid > i32::MAX as u32 { return; }
    extern "C" { fn kill(pid: i32, sig: i32) -> i32; }
    unsafe { let _ = kill(pid as i32, 15); }
}

#[cfg(windows)]
fn terminate_pid(pid: u32) {
    use std::ffi::c_void;
    if pid == 0 { return; }
    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut c_void;
        fn TerminateProcess(handle: *mut c_void, exit_code: u32) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }
    const PROCESS_TERMINATE: u32 = 0x0001;
    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
        if !handle.is_null() {
            let _ = TerminateProcess(handle, 1);
            let _ = CloseHandle(handle);
        }
    }
}

#[cfg(not(any(unix, windows)))]
fn terminate_pid(pid: u32) {
    let _ = pid;
}

/// One `header = "..."` curl config line: CR/LF stripped, `\` and `"` escaped.
pub(super) fn curl_config_header_line(auth: &str) -> String {
    let mut escaped = String::with_capacity(auth.len() + 2);
    for ch in auth.chars() {
        match ch {
            '\r' | '\n' => {}
            '\\' => escaped.push_str("\\\\"),
            '"' => escaped.push_str("\\\""),
            other => escaped.push(other),
        }
    }
    format!("header = \"{escaped}\"\n")
}

/// Owner-only (`0600` on Unix) curl config file, deleted on drop.
pub(super) struct CurlConfigFile {
    pub(super) path: PathBuf,
}

impl CurlConfigFile {
    pub(super) fn create(auth: &str) -> io::Result<CurlConfigFile> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let line = curl_config_header_line(auth);
        let mut last_err = None;
        for _ in 0..8 {
            let seq = NEXT.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!("forma-curl-{}-{seq}.conf", std::process::id()));
            let mut options = OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
            match options.open(&path) {
                Ok(mut file) => {
                    let config = CurlConfigFile { path };
                    file.write_all(line.as_bytes())?;
                    file.flush()?;
                    return Ok(config);
                }
                Err(err) if err.kind() == io::ErrorKind::AlreadyExists => last_err = Some(err),
                Err(err) => return Err(err),
            }
        }
        Err(last_err.unwrap_or_else(|| io::Error::new(io::ErrorKind::AlreadyExists, "cannot allocate curl config")))
    }
}

impl Drop for CurlConfigFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

fn session_header_name() -> Option<String> {
    let raw = std::env::var("OPENUI_SESSION_HEADER").ok().or_else(|| crate::env_config::dotenv_get("OPENUI_SESSION_HEADER"))?;
    let clean = raw.trim();
    if !clean.is_empty() && clean.len() <= 64 && clean.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        Some(clean.to_string())
    } else { None }
}

fn is_loopback_http(endpoint: &str) -> bool {
    let lower = endpoint.to_ascii_lowercase();
    ["http://127.0.0.1", "http://localhost", "http://[::1]"].iter().any(|prefix| {
        lower.strip_prefix(prefix).is_some_and(|rest| rest.is_empty() || rest.starts_with(':') || rest.starts_with('/'))
    })
}

fn spawn_stderr_reader(mut stderr: impl Read + Send + 'static) -> JoinHandle<String> {
    thread::spawn(move || {
        let mut kept = Vec::new();
        let mut buf = [0u8; 512];
        loop {
            match stderr.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) if kept.len() < MAX_STDERR_BYTES => {
                    let room = MAX_STDERR_BYTES - kept.len();
                    kept.extend_from_slice(&buf[..n.min(room)]);
                }
                Ok(_) => {}
            }
        }
        String::from_utf8_lossy(&kept).trim().to_string()
    })
}

pub(super) struct Curl {
    child: Option<Child>,
    config: CurlConfigFile,
    stop: CurlStop,
    stderr: Option<JoinHandle<String>>,
}

impl Curl {
    pub(super) fn spawn(endpoint: &str, auth: &str, reviewed: bool) -> io::Result<Curl> {
        let config = CurlConfigFile::create(auth)?;
        let mut command = Command::new("curl");
        crate::process_util::hide_console(&mut command);
        // `-q` must stay first so user curlrc cannot inject redirects, proxies, or headers.
        command.args(["-q", "--max-redirs", "0"]);
        if reviewed || !is_loopback_http(endpoint) {
            command.args(["--proto", "=https"]);
        }
        command.args([
                "-sS", "-N", "--no-buffer", "-i", "--suppress-connect-headers",
                "--connect-timeout", "15", "--max-time", "60", "-X", "POST", endpoint, "-K",
            ])
            .arg(&config.path)
            .args(["-H", "Content-Type: application/json", "-H", "Accept: text/event-stream", "--data-binary", "@-"]);
        if let Some(hdr) = session_header_name() {
            command.args(["-H", &format!("{hdr}: ses_forma_{}", std::process::id())]);
        } else if crate::provider_models::is_opencode_base(endpoint) {
            command.args(["-H", &format!("x-opencode-session: ses_forma_{}", std::process::id())]);
        }
        let mut child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
        let stop = CurlStop::new(child.id());
        let stderr = child.stderr.take().map(spawn_stderr_reader);
        Ok(Curl { child: Some(child), config, stop, stderr })
    }

    pub(super) fn take_stdin(&mut self) -> Option<std::process::ChildStdin> {
        self.child.as_mut()?.stdin.take()
    }

    pub(super) fn take_stdout(&mut self) -> Option<ChildStdout> {
        self.child.as_mut()?.stdout.take()
    }

    pub(super) fn stop_handle(&self) -> CurlStop {
        self.stop.clone()
    }

    pub(super) fn finish(&mut self) -> (Option<i32>, String) {
        let mut pid_guard = self.stop.active_pid.lock().unwrap_or_else(|poison| poison.into_inner());
        *pid_guard = None;
        let code = self.child.take().and_then(|mut child| child.wait().ok()).and_then(|status| status.code());
        drop(pid_guard);
        let stderr = self.stderr.take().and_then(|handle| handle.join().ok()).unwrap_or_default();
        (code, stderr)
    }
}

impl Drop for Curl {
    fn drop(&mut self) {
        let mut pid_guard = self.stop.active_pid.lock().unwrap_or_else(|poison| poison.into_inner());
        *pid_guard = None;
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        drop(pid_guard);
        if let Some(handle) = self.stderr.take() {
            let _ = handle.join();
        }
        let _ = std::fs::remove_file(&self.config.path);
    }
}

/// Maps a `curl` exit code (and sanitized stderr fallback) to a safe HTTP/SSE error.
pub(super) fn exit_diagnostic(code: Option<i32>, stderr: &str) -> (u16, &'static str, String) {
    match code {
        Some(28) => (504, "upstream_timeout", "Upstream provider timed out.".to_string()),
        Some(6) => (502, "upstream_error", "Cannot resolve upstream provider host.".to_string()),
        Some(7) => (502, "upstream_error", "Cannot connect to the upstream provider.".to_string()),
        Some(35 | 51 | 58 | 60 | 77 | 83) => (502, "upstream_error", "TLS handshake with the upstream provider failed.".to_string()),
        Some(47) => (502, "upstream_error", "Upstream provider attempted a redirect.".to_string()),
        Some(18 | 56) => (502, "stream_interrupted", "Upstream connection dropped before completing.".to_string()),
        None => (502, "stream_interrupted", "Upstream connection was interrupted.".to_string()),
        _ => {
            let one_line = stderr.split_whitespace().collect::<Vec<_>>().join(" ");
            let lower = one_line.to_ascii_lowercase();
            if one_line.is_empty() || lower.contains("bearer ") || lower.contains("sk-") || lower.contains("authorization:") {
                (502, "upstream_error", "Cannot reach the upstream provider.".to_string())
            } else {
                let clipped: String = one_line.chars().take(MAX_DIAG_CHARS).collect();
                (502, "upstream_error", clipped)
            }
        }
    }
}
