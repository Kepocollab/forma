mod bridge;
mod deeplink;
mod engine;
mod input;
mod overlay;
mod tray;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};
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

/// Shared shell state: overlay readiness/visibility and pending launch hand-off.
#[derive(Default)]
pub struct OverlayState {
    ready: AtomicBool,
    visible: AtomicBool,
    pending: Mutex<Option<Value>>,
    pub hit: input::HitState,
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

#[tauri::command]
fn hide_overlay(app: AppHandle) {
    overlay::leave_overlay(&app);
}

/// Native app button "Tester en réel": enter the real-desktop overlay directly.
#[tauri::command]
fn enter_real_desktop(app: AppHandle, lang: Option<String>, theme: Option<String>) {
    overlay::enter_overlay(&app, overlay::launch_payload_from(lang, theme));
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
fn focus_overlay(app: AppHandle) {
    if let Some(window) = overlay::overlay_window(&app) {
        let _ = window.set_focus();
    }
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
    let app = tauri::Builder::default()
        .manage(OverlayState::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            launch_from_args(app, &args);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .invoke_handler(tauri::generate_handler![
            set_click_through,
            desktop_info,
            hide_overlay,
            show_overlay,
            enter_real_desktop,
            overlay_ready,
            set_hit_regions,
            focus_overlay
        ])
        .on_window_event(|window, event| {
            // Closing the normal app window keeps Forma alive in the Dock/tray.
            if window.label() == overlay::MAIN_LABEL {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            tray::build(app)?;
            engine::start(app.handle());
            bridge::start(app.handle().clone());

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
        // Clicking the Dock icon brings back the normal Forma app window.
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => overlay::show_app(app_handle),
        _ => {}
    });
}
