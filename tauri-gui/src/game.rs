//! The running game, behind one JSON command, and where it logs.

use std::{
    ffi::OsString,
    path::{Path, PathBuf},
    sync::Mutex,
};

use gamelib_gui::{Backend, GameUi};

/// The running game, shared by every call. The game's type is erased, so the
/// command that serves the page is not generic.
pub struct Game(Mutex<Box<dyn FnMut(&str) -> String + Send>>);

impl Game {
    /// Serves the JSON protocol of `gamelib-gui` from this backend.
    pub fn new<G>(mut backend: Backend<G>) -> Self
    where
        G: GameUi + 'static,
        Backend<G>: Send,
    {
        Self(Mutex::new(Box::new(move |request| backend.handle_json(request))))
    }

    /// Answers one JSON request of the page.
    pub fn handle_json(&self, request: &str) -> String {
        self.0.lock().map_or_else(
            |_| r#"{"type":"error","message":"the game state is unavailable"}"#.to_owned(),
            |mut handler| handler(request),
        )
    }
}

/// Where games are logged, as managed state (the menu opens it).
pub struct LogDir(pub PathBuf);

/// Where games are logged: the directory named by the environment when set,
/// else `games` in the app's data directory (so an installed app never writes
/// next to itself).
pub fn log_dir(app_data: &Path, from_env: Option<OsString>) -> PathBuf {
    from_env.map_or_else(|| app_data.join("games"), PathBuf::from)
}

/// The value of an environment variable, if set and not empty.
pub fn env_dir(var: Option<&str>) -> Option<OsString> {
    var.and_then(std::env::var_os).filter(|v| !v.is_empty())
}

/// Answers one JSON request of the page (`transport.js` calls this). Bots can
/// think for a while, so this runs off the main thread (Tauri does that for
/// plain commands).
#[tauri::command]
pub fn api(game: tauri::State<'_, Game>, request: String) -> String {
    game.handle_json(&request)
}

#[cfg(test)]
mod tests {
    use gamelib::{
        bot::{Bot, RandomBot},
        id::PlayerId,
    };
    use gamelib_gui::GameDescription;
    use gamelib_toy::ToyRules;

    use super::*;

    #[derive(Clone)]
    struct ToyUi;

    impl GameUi for ToyUi {
        type Rules = ToyRules;

        fn rules(&self) -> ToyRules {
            ToyRules
        }

        fn description(&self) -> GameDescription {
            GameDescription {
                title:       "Toy".into(),
                min_players: 2,
                max_players: 3,
                resources:   vec![],
                zones:       vec![],
                counters:    vec![],
                phases:      vec![],
                cards:       vec![],
                card_images: String::new(),
            }
        }

        fn bot(&self, _player: PlayerId, seed: u64) -> Box<dyn Bot + Send> {
            Box::new(RandomBot::new(seed))
        }
    }

    #[test]
    fn log_dir_defaults_to_the_app_data_dir() {
        assert_eq!(log_dir(Path::new("/data/app"), None), Path::new("/data/app/games"));
    }

    #[test]
    fn log_dir_follows_the_environment() {
        assert_eq!(log_dir(Path::new("/data/app"), Some("/elsewhere".into())), Path::new("/elsewhere"));
        assert_eq!(env_dir(None), None);
        assert_eq!(env_dir(Some("TAURI_GUI_SURELY_UNSET_VARIABLE")), None);
    }

    #[test]
    fn any_game_can_be_played_through_json() {
        let dir = std::env::temp_dir().join(format!("tauri-gui-test-{}", std::process::id()));
        let game = Game::new(Backend::new(ToyUi).with_log_dir(&dir));
        let json = |request: &str| serde_json::from_str::<serde_json::Value>(&game.handle_json(request)).unwrap();
        assert_eq!(json(r#"{"type":"describe"}"#)["type"], "description");
        assert_eq!(json(r#"{"type":"new_game","players":2,"seed":1,"humans":[0],"options":[]}"#)["type"], "snapshot");
        assert_eq!(json("nonsense")["type"], "error");
        // The game was written to its own file in the log directory.
        assert!(std::fs::read_dir(&dir).unwrap().count() >= 1);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
