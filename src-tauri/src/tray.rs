use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::App;

use serde_json::json;

use crate::{hide_main, launch_overlay};

pub fn build(app: &App) -> tauri::Result<()> {
    let show = MenuItemBuilder::with_id("forma-show", "Afficher Forma").build(app)?;
    let hide = MenuItemBuilder::with_id("forma-hide", "Masquer").build(app)?;
    let quit = MenuItemBuilder::with_id("forma-quit", "Quitter").build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&show, &hide, &quit])
        .build()?;

    let mut builder = TrayIconBuilder::with_id("forma-tray")
        .menu(&menu)
        .tooltip("Forma")
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "forma-show" => launch_overlay(app, json!({})),
            "forma-hide" => hide_main(app),
            "forma-quit" => app.exit(0),
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app)?;
    Ok(())
}
