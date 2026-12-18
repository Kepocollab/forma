fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&[
                "set_click_through",
                "desktop_info",
                "hide_overlay",
                "main_painted",
                "return_revealed",
                "show_overlay",
                "enter_real_desktop",
                "overlay_ready",
                "set_hit_regions",
                "focus_overlay",
                "report_phase",
                "real_windows",
                "real_window_read",
                "diag_report",
                "diag_snapshot",
                "main_cover",
                "cover_preloaded",
                "cover_painted",
            ]),
        ),
    )
    .expect("failed to run tauri-build");
}
