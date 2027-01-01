# Builds the companion and puts it with the Movies shortcut where they belong.
# The running companion is only replaced when night mode is off, so no screen is left dark.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$suite = Split-Path $here
$exe = Join-Path $here 'frosty-companion.exe'

Push-Location $here
# Names of folders on this PC are taken out of the program, it goes to other people too.
$env:CARGO_ENCODED_RUSTFLAGS = @("--remap-path-prefix=$env:USERPROFILE=home", '-C', 'link-arg=/PDBALTPATH:%_PDB%') -join [char]0x1f
cargo build --release
$built = $LASTEXITCODE
Remove-Item Env:CARGO_ENCODED_RUSTFLAGS
Pop-Location
if ($built -ne 0) { throw 'The build failed. Everything stays as it was.' }

$running = Get-Process frosty-companion -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
if ($running) {
    & $exe --restore | Out-Null
    $running | Stop-Process -Force
    $running | Wait-Process -Timeout 5 -ErrorAction SilentlyContinue
}
Copy-Item (Join-Path $here 'target\release\frosty-companion.exe') $exe -Force

$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $suite 'movies\Movies.lnk'))
$link.TargetPath = $exe
$link.Arguments = '--open movies'
$link.WorkingDirectory = $here
$link.IconLocation = (Join-Path $suite 'movies\movies.ico')
$link.Description = 'Movies and shows'
$link.Save()
'Done. Open Movies from the movies folder.'
