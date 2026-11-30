//! The native menu bar. Items the page must handle (a new game) are sent to it
//! as a `menu` event carrying the item's id; the rest is done here.

use std::sync::Mutex;

use tauri::{
    AppHandle, Emitter, Manager, Runtime,
    menu::{Menu, MenuBuilder, MenuEvent, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder},
};
use tauri_plugin_opener::OpenerExt;

use crate::game;

/// Menu item ids.
pub mod id {
    /// Ask the page to start a new game.
    pub const NEW_GAME: &str = "new-game";
    /// Show the folder with the game logs.
    pub const OPEN_LOGS: &str = "open-logs";
    /// Quit.
    pub const QUIT: &str = "quit";
    /// Toggle full screen.
    pub const FULLSCREEN: &str = "fullscreen";
    /// Make the page bigger.
    pub const ZOOM_IN: &str = "zoom-in";
    /// Make the page smaller.
    pub const ZOOM_OUT: &str = "zoom-out";
    /// Back to 100%.
    pub const ZOOM_RESET: &str = "zoom-reset";
}

/// The page zoom, kept between the steps of the menu.
pub struct Zoom(Mutex<f64>);

const ZOOM_MIN: f64 = 0.5;
const ZOOM_MAX: f64 = 2.0;
const ZOOM_STEP: f64 = 0.1;

impl Zoom {
    /// 100%.
    pub const fn new() -> Self {
        Self(Mutex::new(1.0))
    }

    /// Applies a menu item to the zoom and returns the new factor (`None`
    /// when the item is not a zoom item).
    pub fn apply(&self, item: &str) -> Option<f64> {
        let mut zoom = self.0.lock().ok()?;
        let next = match item {
            id::ZOOM_IN => *zoom + ZOOM_STEP,
            id::ZOOM_OUT => *zoom - ZOOM_STEP,
            id::ZOOM_RESET => 1.0,
            _ => return None,
        };
        // Round so repeated steps do not drift (0.7000000000000001).
        *zoom = ((next * 100.0).round() / 100.0).clamp(ZOOM_MIN, ZOOM_MAX);
        Some(*zoom)
    }
}

impl Default for Zoom {
    fn default() -> Self {
        Self::new()
    }
}

/// Builds the menu bar.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let game = SubmenuBuilder::new(app, "Game")
        .item(&MenuItemBuilder::with_id(id::NEW_GAME, "New game").accelerator("CmdOrCtrl+N").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id(id::OPEN_LOGS, "Show game logs").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id(id::QUIT, "Quit").accelerator("CmdOrCtrl+Q").build(app)?)
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .build()?;
    let view = SubmenuBuilder::new(app, "View")
        .item(&MenuItemBuilder::with_id(id::ZOOM_IN, "Zoom in").accelerator("CmdOrCtrl+=").build(app)?)
        .item(&MenuItemBuilder::with_id(id::ZOOM_OUT, "Zoom out").accelerator("CmdOrCtrl+-").build(app)?)
        .item(&MenuItemBuilder::with_id(id::ZOOM_RESET, "Actual size").accelerator("CmdOrCtrl+0").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id(id::FULLSCREEN, "Full screen").accelerator("F11").build(app)?)
        .build()?;
    MenuBuilder::new(app).items(&[&game, &edit, &view]).build()
}

/// Handles a click on a menu item.
#[allow(clippy::needless_pass_by_value)] // the signature Tauri requires
pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    let item = event.id().as_ref();
    let window = app.get_webview_window("main");
    match item {
        id::NEW_GAME => {
            // The page owns the game setup: tell it.
            let _ = app.emit("menu", item);
        },
        id::QUIT => app.exit(0),
        id::OPEN_LOGS => {
            if let Some(dir) = app.try_state::<game::LogDir>() {
                let _ = std::fs::create_dir_all(&dir.0);
                let _ = app.opener().open_path(dir.0.to_string_lossy(), None::<&str>);
            }
        },
        id::FULLSCREEN => {
            if let Some(window) = window {
                let on = window.is_fullscreen().unwrap_or(false);
                let _ = window.set_fullscreen(!on);
            }
        },
        _ => {
            if let (Some(window), Some(zoom)) = (window, app.state::<Zoom>().apply(item)) {
                let _ = window.set_zoom(zoom);
            }
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zoom_steps_and_stays_in_range() {
        let zoom = Zoom::new();
        assert_eq!(zoom.apply(id::ZOOM_IN), Some(1.1));
        assert_eq!(zoom.apply(id::ZOOM_IN), Some(1.2));
        assert_eq!(zoom.apply(id::ZOOM_RESET), Some(1.0));
        for _ in 0..20 {
            zoom.apply(id::ZOOM_OUT);
        }
        assert_eq!(zoom.apply(id::ZOOM_OUT), Some(ZOOM_MIN));
        for _ in 0..40 {
            zoom.apply(id::ZOOM_IN);
        }
        assert_eq!(zoom.apply(id::ZOOM_IN), Some(ZOOM_MAX));
        assert_eq!(zoom.apply(id::NEW_GAME), None);
    }
}
