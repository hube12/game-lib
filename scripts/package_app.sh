#!/usr/bin/env bash
# Builds the desktop app in release mode and packs it into games/res-arcana-desktop-gui/release/.
#   Linux:   res-arcana-linux-x86_64.tar.gz  (binary, .desktop entry, icon, install.sh)
#   Windows (run from Git Bash/MSYS): res-arcana-windows.exe  (a single file; needs WebView2, part of Windows 11)
# Optionally cut the card pictures first: `just gui-cards`.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
app="$root/games/res-arcana-desktop-gui"
cd "$root"
cargo build --release -p gamelib-res-arcana-desktop-gui
out="$app/release"
rm -rf "$out" && mkdir -p "$out"
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*)
    cp ../target/release/tauri-gui.exe "$out/res-arcana-windows.exe"
    echo "Built $out/res-arcana-windows.exe" ;;
  *)
    pkg=$out/res-arcana
    mkdir -p "$pkg"
    cp ../target/release/tauri-gui "$pkg/res-arcana"
    sed 's/^Exec=.*/Exec=res-arcana/; s/^StartupWMClass=.*/StartupWMClass=res-arcana/' "$app/packaging/res-arcana.desktop" > "$pkg/res-arcana.desktop"
    cp "$app/icons/icon.png" "$pkg/res-arcana.png"
    cat > "$pkg/install.sh" <<'INSTALL'
#!/usr/bin/env bash
# Installs for the current user: ~/.local/bin, the menu entry and the icon.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
install -Dm755 "$here/res-arcana" "$HOME/.local/bin/res-arcana"
install -Dm644 "$here/res-arcana.png" "$HOME/.local/share/icons/hicolor/512x512/apps/res-arcana.png"
install -Dm644 "$here/res-arcana.desktop" "$HOME/.local/share/applications/res-arcana.desktop"
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
echo "Installed. Start 'Res Arcana' from the applications menu or run res-arcana."
INSTALL
    chmod +x "$pkg/install.sh"
    tar -C "$out" -czf "$out/res-arcana-linux-x86_64.tar.gz" res-arcana
    echo "Built $out/res-arcana-linux-x86_64.tar.gz (needs libwebkit2gtk-4.1 and libgtk-3 installed)" ;;
esac
