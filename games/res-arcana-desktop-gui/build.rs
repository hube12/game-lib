//! Assembles the frontend Tauri embeds (`dist/`): the Res Arcana page, its card
//! art when it has been cut, and the shared web components of `gamelib-gui`
//! under `gamelib-gui/`. Plain file copies, so no bundler (and no dependency on
//! the game crates) is needed.

use std::{
    fs, io,
    path::{Path, PathBuf},
};

fn copy_dir(from: &Path, to: &Path, skip: &str) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let name = entry.file_name();
        if name == skip {
            continue;
        }
        let target = to.join(&name);
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target, skip)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn main() {
    let root = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("cargo sets the manifest dir"));
    let page = root.join("../res-arcana-gui/web");
    let shared = root.join("../../gui/web");
    let dist = root.join("dist");
    // Start clean so a deleted file does not linger in the app.
    if dist.exists() {
        fs::remove_dir_all(&dist).expect("clear dist/");
    }
    copy_dir(&page, &dist, "gamelib-gui").expect("copy the Res Arcana page");
    copy_dir(&shared, &dist.join("gamelib-gui"), "").expect("copy the shared web components");
    println!("cargo:rerun-if-changed=../res-arcana-gui/web");
    println!("cargo:rerun-if-changed=../../gui/web");
    tauri_build::build();
}
