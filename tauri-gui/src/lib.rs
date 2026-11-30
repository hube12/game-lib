//! A game-agnostic desktop shell for `gamelib-gui`: a Tauri window around a
//! game's web page, which talks to the game through one command (`api`)
//! carrying the JSON protocol of `gamelib-gui`. It adds what makes it an app:
//! logs in the user's data directory, a native menu (new game, zoom, full
//! screen) and a window that remembers its size and place.
//!
//! A game's desktop crate supplies the page and the Tauri configuration (its
//! `build.rs` runs `tauri_build::build()`, and `tauri::generate_context!()`
//! must be expanded in that crate), and calls [`run`].
#![warn(clippy::all, clippy::pedantic)]
#![allow(clippy::missing_panics_doc, clippy::needless_pass_by_value, clippy::type_complexity)] // Tauri commands take owned arguments

mod game;
mod menu;

use std::path::Path;

use gamelib_gui::{Backend, GameUi};
use tauri::Manager;

pub use game::Game;

/// What differs between games.
#[derive(Clone, Copy, Debug)]
pub struct AppConfig {
    /// The environment variable that overrides where games are logged (the
    /// app's data directory is used when it is unset).
    pub log_dir_var: Option<&'static str>,
}

/// Starts the app and returns when its window is closed. `make_backend` gets
/// the directory to log games to.
pub fn run<G>(
    config: AppConfig,
    make_backend: impl FnOnce(&Path) -> Backend<G> + Send + 'static,
    context: tauri::Context,
) where
    G: GameUi + 'static,
    Backend<G>: Send,
{
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(move |app| {
            let app_data = app.path().app_data_dir()?;
            let log_dir = game::log_dir(&app_data, game::env_dir(config.log_dir_var));
            app.manage(Game::new(make_backend(&log_dir)));
            app.manage(game::LogDir(log_dir));
            app.manage(menu::Zoom::new());
            app.set_menu(menu::build(app.handle())?)?;
            Ok(())
        })
        .on_menu_event(menu::on_event)
        .invoke_handler(tauri::generate_handler![game::api])
        .run(context)
        .expect("the window failed to start");
}
