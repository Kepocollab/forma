use serde_json::json;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::App;

use crate::overlay;

pub fn build(app: &App) -> tauri::Result<()> {
    let open_app = MenuItemBuilder::with_id("forma-app", "Ouvrir Forma").build(app)?;
    let real_desktop = MenuItemBuilder::with_id("forma-real", "Bureau réel").build(app)?;
    let quit = MenuItemBuilder::with_id("forma-quit", "Quitter").build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&open_app, &real_desktop, &quit])
        .build()?;

    let mut builder = TrayIconBuilder::with_id("forma-tray")
        .menu(&menu)
        .tooltip("Forma")
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "forma-app" => overlay::show_app(app),
            "forma-real" => overlay::enter_overlay(app, json!({})),
            "forma-quit" => app.exit(0),
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app)?;
    Ok(())
}
