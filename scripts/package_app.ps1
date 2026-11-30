# Builds the Res Arcana desktop app on Windows: games\res-arcana-desktop-gui\release\res-arcana-windows.exe
# Needs Rust (https://rustup.rs, with the MSVC build tools) and the WebView2 runtime (part of Windows 11).
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File scripts\package_app.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
cargo build --release -p gamelib-res-arcana-desktop-gui
if ($LASTEXITCODE -ne 0) { throw 'cargo build failed' }
$out = 'games\res-arcana-desktop-gui\release'
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item target\release\res-arcana.exe "$out\res-arcana-windows.exe" -Force
Write-Host "Built $(Resolve-Path "$out\res-arcana-windows.exe")"
