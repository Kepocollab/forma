mod bridge;
mod deeplink;
mod engine;
mod input;
mod tray;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, State};
use tauri_plugin_deep_link::DeepLinkExt;

use deeplink::{parse_deep_link, parse_launch_arg};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "mac"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

#[derive(Serialize)]
struct DesktopInfo {
    platform: &'static str,
    version: &'static str,
}

/// Shared shell state: visibility, launch hand-off and hit-region input.
#[derive(Default)]
pub struct OverlayState {
    ready: AtomicBool,
    visible: AtomicBool,
    pending: Mutex<Option<Value>>,
    pub hit: input::HitState,
}

fn main_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    app.get_webview_window("main")
}

pub(crate) fn show_main(app: &AppHandle) {
    let Some(window) = main_window(app) else {
        return;
    };
    let _ = window.unminimize();
    let _ = window.set_always_on_top(true);
    #[cfg(target_os = "macos")]
    let _ = app.show();
    if let Err(err) = window.show() {
        eprintln!("[overlay] show failed: {err}");
    }
    if let Err(err) = window.set_focus() {
        eprintln!("[overlay] focus failed: {err}");
    }
    if let Some(state) = app.try_state::<OverlayState>() {
        state.visible.store(true, Ordering::SeqCst);
    }
}

pub(crate) fn hide_main(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.set_ignore_cursor_events(true);
        if let Err(err) = window.hide() {
            eprintln!("[overlay] hide failed: {err}");
        }
        let _ = window.eval("window.dispatchEvent(new CustomEvent('forma-hide'));");
    }
    if let Some(state) = app.try_state::<OverlayState>() {
        state.visible.store(false, Ordering::SeqCst);
        state.hit.ignoring.store(true, Ordering::Relaxed);
        state.hit.over_hit.store(false, Ordering::Relaxed);
    }
}

fn dispatch_launch(app: &AppHandle, payload: &Value) {
    if let Some(window) = main_window(app) {
        // Escape line separators so the JSON literal stays valid in every JS engine.
        let raw = payload
            .to_string()
            .replace('\u{2028}', "\\u2028")
            .replace('\u{2029}', "\\u2029");
        let script = format!("window.dispatchEvent(new CustomEvent('forma-launch',{{detail:{raw}}}));");
        if let Err(err) = window.eval(&script) {
            eprintln!("[overlay] launch dispatch failed: {err}");
        }
    }
}

/// Shows the overlay and hands the launch payload to the page. Before the page reports ready
/// the payload waits in the pending slot so the reveal animation is never lost. `ready` is
/// checked under the pending lock so `overlay_ready` can never take an empty slot while a
/// launch is being stored.
pub fn launch_overlay(app: &AppHandle, payload: Value) {
    let Some(state) = app.try_state::<OverlayState>() else {
        return;
    };
    {
        let Ok(mut slot) = state.pending.lock() else {
            return;
        };
        if !state.ready.load(Ordering::SeqCst) {
            *slot = Some(payload);
            return;
        }
    }
    show_main(app);
    dispatch_launch(app, &payload);
}

fn fit_to_work_area(window: &tauri::WebviewWindow) {
    let Ok(Some(monitor)) = window.primary_monitor() else {
        return;
    };
    let area = monitor.work_area();
    let _ = window.set_position(PhysicalPosition::new(area.position.x, area.position.y));
    let _ = window.set_size(PhysicalSize::new(area.size.width, area.size.height));
}

#[tauri::command]
fn set_click_through(app: AppHandle, ignore: bool) -> Result<(), String> {
    let window = main_window(&app).ok_or_else(|| "main window not available".to_string())?;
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
    launch_overlay(&app, json!({}));
}

#[tauri::command]
fn hide_overlay(app: AppHandle) {
    hide_main(&app);
}

/// Called by the page once the launch curtain is mounted: reveals the window and returns any
/// launch payload that arrived before the page was ready.
#[tauri::command]
fn overlay_ready(app: AppHandle, state: State<OverlayState>) -> Option<Value> {
    let pending = {
        let Ok(mut slot) = state.pending.lock() else {
            return None;
        };
        state.ready.store(true, Ordering::SeqCst);
        slot.take()
    };
    show_main(&app);
    input::start(app.clone());
    pending
}

#[tauri::command]
fn set_hit_regions(regions: Vec<[f64; 4]>, state: State<OverlayState>) {
    state.hit.set_regions(regions);
}

#[tauri::command]
fn focus_overlay(app: AppHandle) {
    if let Some(window) = main_window(&app) {
        let _ = window.set_focus();
    }
}

pub struct StateSnapshot;

impl StateSnapshot {
    pub fn diag(app: &AppHandle) -> Value {
        let Some(state) = app.try_state::<OverlayState>() else {
            return json!({ "ok": false });
        };
        let window = main_window(app);
        let visible = window
            .as_ref()
            .and_then(|w| w.is_visible().ok())
            .unwrap_or(false);
        let cursor = state.hit.cursor.lock().ok().and_then(|slot| *slot);
        let bounds = window.as_ref().and_then(|w| {
            let pos = w.outer_position().ok()?;
            let size = w.outer_size().ok()?;
            let scale = w.scale_factor().ok()?;
            Some(json!({ "x": pos.x, "y": pos.y, "w": size.width, "h": size.height, "scale": scale }))
        });
        json!({
            "ok": true,
            "visible": visible,
            "ready": state.ready.load(Ordering::SeqCst),
            "ignoring": state.hit.ignoring.load(Ordering::Relaxed),
            "overHit": state.hit.over_hit.load(Ordering::Relaxed),
            "regions": state.hit.region_count(),
            "changes": state.hit.changes.load(Ordering::Relaxed),
            "cursor": cursor,
            "bounds": bounds,
            "engine": engine::listening(),
        })
    }
}

pub fn run() {
    let app = tauri::Builder::default()
        .manage(OverlayState::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            launch_overlay(app, parse_launch_arg(&args));
        }))
        .plugin(tauri_plugin_deep_link::init())
        .invoke_handler(tauri::generate_handler![
            set_click_through,
            desktop_info,
            hide_overlay,
            show_overlay,
            overlay_ready,
            set_hit_regions,
            focus_overlay
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            if let Some(window) = main_window(&handle) {
                fit_to_work_area(&window);
                let _ = window.set_visible_on_all_workspaces(true);
                if let Err(err) = window.set_ignore_cursor_events(true) {
                    eprintln!("[window] failed to enable click-through: {err}");
                }
            }

            tray::build(app)?;
            engine::start(&handle);
            bridge::start(handle.clone());

            let deep_link_handle = handle.clone();
            app.deep_link().on_open_url(move |event| {
                let payload = event
                    .urls()
                    .into_iter()
                    .map(|url| parse_deep_link(url.as_str()))
                    .find(|value| value.as_object().is_some_and(|map| !map.is_empty()))
                    .unwrap_or_else(|| json!({}));
                launch_overlay(&deep_link_handle, payload);
            });
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            let _ = app.deep_link().register_all();

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build Forma desktop shell");

    app.run(|app_handle, event| match event {
        tauri::RunEvent::Exit => engine::stop(app_handle),
        // Clicking the Dock icon reopens the overlay (and replays the reveal when hidden).
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => launch_overlay(app_handle, json!({})),
        _ => {}
    });
}
