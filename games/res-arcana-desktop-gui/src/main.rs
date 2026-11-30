//! The Res Arcana desktop app: the page of `gamelib-res-arcana-gui` in the
//! window of `tauri-gui`.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use gamelib_res_arcana_gui::{LOG_DIR_VAR, backend};
use tauri_gui::AppConfig;

fn main() {
    tauri_gui::run(
        AppConfig {
            log_dir_var: Some(LOG_DIR_VAR),
        },
        |log_dir| backend().with_log_dir(log_dir),
        tauri::generate_context!(),
    );
}

#[cfg(test)]
mod tests {
    use tauri_gui::Game;

    use super::*;

    #[test]
    fn res_arcana_starts_through_the_shell_and_logs_the_game() {
        let dir = std::env::temp_dir().join(format!("res-arcana-desktop-test-{}", std::process::id()));
        let game = Game::new(backend().with_log_dir(&dir));
        let json = |request: &str| serde_json::from_str::<serde_json::Value>(&game.handle_json(request)).unwrap();
        assert_eq!(json(r#"{"type":"describe"}"#)["title"], "Res Arcana");
        let started = json(r#"{"type":"new_game","players":2,"seed":1,"humans":[0],"options":[]}"#);
        assert_eq!(started["type"], "snapshot");
        assert!(std::fs::read_dir(&dir).unwrap().count() >= 1);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
