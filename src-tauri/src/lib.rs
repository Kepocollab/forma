mod bridge;
mod deeplink;
mod engine;
mod external_url;
mod input;
mod lasso;
mod lasso_capture_mac;
mod lasso_capture_win;
mod overlay;
mod real_track;
mod return_app;
mod snapshot;
mod tray;
mod windows;
mod windows_win32_math;
#[cfg(target_os = "windows")]
mod windows_win32;
#[cfg(target_os = "macos")]
mod ax_ffi;
#[cfg(target_os = "macos")]
mod ax_read;
#[cfg(target_os = "macos")]
mod macos_cf;
#[cfg(target_os = "macos")]
mod overlay_macos;

use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, AtomicU8, Ordering};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_deep_link::DeepLinkExt;

use deeplink::{parse_deep_link, parse_launch_arg};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/* FORMA_* environment switches are read once; absent = normal desktop behaviour. */
pub fn env_flag(key: &str) -> bool {
    static CACHE: OnceLock<Vec<(String, bool)>> = OnceLock::new();
    let flags = CACHE.get_or_init(|| {
        ["FORMA_NO_FOCUS", "FORMA_NATIVE_DIAG"]
            .iter()
            .map(|name| {
                (
                    name.to_string(),
                    std::env::var(name)
                        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
                        .unwrap_or(false),
                )
            })
            .collect()
    });
    flags.iter().any(|(name, on)| name == key && *on)
}

pub fn platform() -> &'static str {
    if cfg!(target_os = "macos") { "mac" } else if cfg!(target_os = "windows") { "windows" } else { "linux" }
}

#[derive(Serialize)]
struct DesktopInfo {
    platform: &'static str,
    version: &'static str,
}

/// Shared shell state: overlay readiness/visibility and pending launch hand-off.
#[derive(Default)]
pub struct OverlayState {
    ready: AtomicBool,
    visible: AtomicBool,
    #[allow(dead_code)]
    phase: AtomicU8,
    pending: Mutex<Option<Value>>,
    cover: Mutex<Option<snapshot::Cover>>,
    enter_seq: AtomicU64,
    launched: AtomicU64,
    capture_done: AtomicU64,
    handoff_done: AtomicU64,
    handoff_trait: Mutex<Option<(u64, f64, f64)>>,
    pub ret: return_app::ReturnState,
    pub hit: input::HitState,
    pub linked_window_id: AtomicI64,
}

impl OverlayState {
    pub fn phase_code(&self) -> u8 {
        self.phase.load(Ordering::Relaxed)
    }
}

#[tauri::command]
fn set_click_through(app: AppHandle, ignore: bool) -> Result<(), String> {
    let window = overlay::overlay_window(&app).ok_or_else(|| "overlay window not available".to_string())?;
    window
        .set_ignore_cursor_events(ignore)
        .map_err(|err| err.to_string())?;
    if let Some(state) = app.try_state::<OverlayState>() {
        state.hit.ignoring.store(ignore, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
fn desktop_info() -> DesktopInfo {
    DesktopInfo {
        platform: platform(),
        version: VERSION,
    }
}

#[tauri::command]
fn show_overlay(app: AppHandle) {
    overlay::enter_overlay(&app, json!({}));
}

/// Native app button "Tester en réel": enter the real-desktop overlay directly.
#[tauri::command]
fn enter_real_desktop(app: AppHandle, lang: Option<String>, theme: Option<String>, trait_x: Option<f64>, trait_y: Option<f64>, burn_x: Option<f64>, burn_y: Option<f64>, handoff: Option<bool>) {
    overlay::enter_overlay(&app, overlay::launch_payload_from(lang, theme, trait_x, trait_y, burn_x, burn_y, handoff));
}

#[tauri::command]
fn main_handoff(app: AppHandle, seq: u64, trait_x: Option<f64>, trait_y: Option<f64>) {
    overlay::main_handoff(&app, seq, trait_x, trait_y);
}

#[tauri::command]
fn overlay_ready(app: AppHandle, state: State<OverlayState>) -> Option<Value> {
    overlay::overlay_ready(&app, &state)
}

#[tauri::command]
fn set_hit_regions(regions: Vec<[f64; 4]>, state: State<OverlayState>) {
    state.hit.set_regions(regions);
}

#[tauri::command]
fn report_phase(phase: u8, state: State<OverlayState>) {
    state.phase.store(phase.min(4), Ordering::Relaxed);
}

/// The live main-app snapshot for the pending overlay reveal (base64 PNG + overlay CSS rect).
/// Waits off the UI thread in case the overlay boots before the capture finished.
#[tauri::command]
async fn main_cover(app: AppHandle, seq: Option<u64>) -> Option<Value> {
    tauri::async_runtime::spawn_blocking(move || snapshot::read_cover(&app, seq))
        .await
        .ok()
        .flatten()
}

/// Overlay ack: the snapshot is decoded/prefetched, dispatch the launch event now.
#[tauri::command]
fn cover_preloaded(app: AppHandle, seq: Option<u64>) {
    if let Some(seq) = seq {
        overlay::cover_preloaded(&app, seq);
    }
}

/// Overlay ack: the cover is painted; hide the app window and begin the burn.
#[tauri::command]
fn cover_painted(app: AppHandle, seq: Option<u64>) {
    overlay::cover_painted(&app, seq);
}

/// Diagnostics only: save a PNG snapshot of the real overlay WKWebView to `path`.
#[tauri::command]
async fn diag_snapshot(app: AppHandle, path: String) -> Result<(), String> {
    if std::env::var("FORMA_LIVE_SNAPSHOTS").as_deref() != Ok("1") {
        return Err("diag_snapshot_disabled".into());
    }
    snapshot::snapshot(&app, path).await
}

/// Real macOS windows on screen (overlay CSS coordinates, front-to-back) + AX trust state.
/// Async + blocking pool: CoreGraphics polling never stalls the Tauri main thread / webview.
#[tauri::command]
async fn real_windows(app: AppHandle, linked_id: Option<i64>) -> Value {
    if let Some(state) = app.try_state::<OverlayState>() {
        let lid = linked_id.filter(|&id| id > 0).unwrap_or(0);
        if state.linked_window_id.swap(lid, Ordering::Relaxed) != lid && lid > 0 {
            state.hit.wake();
        }
    }
    tauri::async_runtime::spawn_blocking(move || windows::list(&app, linked_id))
        .await
        .unwrap_or_else(|_| json!({ "windows": [], "trusted": false }))
}

/// Reads visible text blocks of one real window via Accessibility (relative to its clipped box).
/// AX calls can block up to their messaging timeout: always keep them off the main thread.
#[tauri::command]
async fn real_window_read(app: AppHandle, pid: i64, window_id: i64) -> Value {
    tauri::async_runtime::spawn_blocking(move || windows::read(&app, pid, window_id))
        .await
        .unwrap_or_else(|_| json!({ "trusted": false, "reason": "join_error", "blocks": [] }))
}

/// Diagnostics only (FORMA_NATIVE_DIAG=1 + FORMA_DIAG_OUT): appends one JSONL line.
#[tauri::command]
fn diag_report(line: String) {
    let Ok(path) = std::env::var("FORMA_DIAG_OUT") else {
        return;
    };
    if path.trim().is_empty() {
        return;
    }
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        use std::io::Write;
        let _ = writeln!(file, "{line}");
    }
}

#[tauri::command]
fn focus_overlay(app: AppHandle) {
    windows::focus_overlay(&app);
}

fn launch_from_args(app: &AppHandle, args: &[String]) {
    let payload = parse_launch_arg(args);
    if payload.as_object().is_some_and(|map| map.is_empty()) {
        overlay::show_app(app);
    } else {
        overlay::enter_overlay(app, payload);
    }
}

pub fn run() {
    let mut builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    if env_flag("FORMA_NO_FOCUS") {
        builder = builder.activate_ignoring_other_apps(false);
    }
    let app = builder
        .manage(OverlayState::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            launch_from_args(app, &args);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .invoke_handler(tauri::generate_handler![
            set_click_through, desktop_info, return_app::hide_overlay, return_app::main_painted, return_app::return_revealed,
            show_overlay, enter_real_desktop, overlay_ready, set_hit_regions, focus_overlay, report_phase,
            real_windows, real_window_read, diag_report, diag_snapshot, main_cover, cover_preloaded, cover_painted, main_handoff,
            external_url::open_external_url, lasso::set_lasso_armed, lasso::capture_lasso_region
        ])
        .on_window_event(windows::on_window_event)
        .setup(|app| {
            #[cfg(target_os = "macos")]
            if env_flag("FORMA_NO_FOCUS") {
                let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }
            tray::build(app)?;
            engine::start(app.handle());
            bridge::start(app.handle().clone());
            overlay::prewarm(app.handle());

            let deep_link_handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                let payload = event
                    .urls()
                    .into_iter()
                    .map(|url| parse_deep_link(url.as_str()))
                    .find(|value| value.as_object().is_some_and(|map| !map.is_empty()))
                    .unwrap_or_else(|| json!({}));
                if payload.as_object().is_some_and(|map| map.is_empty()) {
                    overlay::show_app(&deep_link_handle);
                } else {
                    overlay::enter_overlay(&deep_link_handle, payload);
                }
            });
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            let _ = app.deep_link().register_all();

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build Forma desktop shell");

    app.run(|app_handle, event| match event {
        tauri::RunEvent::Exit => engine::stop(app_handle),
        // Keep an active overlay frontmost on Dock reopen; otherwise surface the main window.
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => windows::on_reopen(app_handle),
        _ => {}
    });
}
