# Makes everything a release of Frostysuite needs, in out\<tag>. Uploads nothing.
#
#   .\release.ps1 -Tag 2027.1.5 -Movies 1.0.0          Movies is new or changed: say its version
#   .\release.ps1 -Tag 2027.1.7 -Clipper 2.0.0         Clipper is new or changed: takes clipper\Clipper.exe
#   .\release.ps1 -Tag 2027.1.6                        only what changed by itself (Frostysuite), Movies is carried forward
#   -Before file    the suite.json of the last release. Without it, it is fetched from GitHub with gh.
#   -First          there is no release yet
#   -App folder     a finished build of Movies. Without it, the one installed here is taken
#   -NoBuild        take target\release\Frostysuite.exe as it is
param([Parameter(Mandatory)][string]$Tag, [string]$Movies, [string]$Clipper, [string]$Before, [string]$App, [switch]$First, [switch]$NoBuild)
$ErrorActionPreference = 'Stop'
$repo = 'abcfrosty/frostysuite'
$here = $PSScriptRoot
$suite = Split-Path $here
if ($Tag -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$') { throw 'The tag may only have letters, numbers, dots and dashes.' }
foreach ($number in $Movies, $Clipper) { if ($number -and $number -notmatch '^\d+(\.\d+){1,3}$') { throw 'A version looks like 1.2.0.' } }
$out = Join-Path $here "out\$Tag"
if (Test-Path $out) { throw "$out is there already. Take another tag, or delete that folder." }

# What the last release had
$last = $null
if (-not $First) {
    if (-not $Before) {
        $Before = Join-Path ([IO.Path]::GetTempPath()) "suite-$PID.json"
        & gh release download --repo $repo --pattern suite.json --output $Before --clobber
        if ($LASTEXITCODE -ne 0) { throw 'The last release could not be read. For the very first one add -First.' }
    }
    $last = Get-Content $Before -Raw | ConvertFrom-Json
}
function Sum($file) { (Get-FileHash $file -Algorithm SHA256).Hash.ToLower() }

# Frostysuite itself. Names of folders on this PC are taken out of it.
$exe = Join-Path $here 'target\release\Frostysuite.exe'
if (-not $NoBuild) {
    Push-Location $here
    try {
        $env:CARGO_ENCODED_RUSTFLAGS = @('-C', 'target-feature=+crt-static', "--remap-path-prefix=$env:USERPROFILE=home", '-C', 'link-arg=/PDBALTPATH:%_PDB%') -join [char]0x1f
        cargo build --release
        if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
    } finally { Remove-Item Env:CARGO_ENCODED_RUSTFLAGS -ErrorAction SilentlyContinue; Pop-Location }
}
$text = [Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes($exe))
if ($text.Contains('FROSTY_SETUP_')) { throw 'This is a test build. It must not be released.' }
if ($text.Contains($env:USERPROFILE)) { throw 'The program still holds the name of your Windows folder.' }
$version = (Get-Item $exe).VersionInfo.ProductVersion

[void](New-Item -ItemType Directory $out)
try {
    $parts = [ordered]@{}
    if ($last -and $last.parts.suite.version -eq $version) {
        # Same version, so the very same file goes along again. The address with "latest" needs it in every release.
        $old = $last.parts.suite
        & gh release download $old.release --repo $repo --pattern Frostysuite.exe --dir $out
        if ($LASTEXITCODE -ne 0 -or (Sum "$out\Frostysuite.exe") -ne $old.sha256) { throw 'The Frostysuite.exe of the last release could not be fetched.' }
        "Frostysuite $version did not change."
    } else {
        Copy-Item $exe $out
    }
    $file = Get-Item "$out\Frostysuite.exe"
    $parts.suite = [ordered]@{ version = $version; release = $Tag; file = 'Frostysuite.exe'; size = $file.Length; sha256 = Sum $file.FullName; unpacked = $file.Length }

    if ($Movies) {
        if ($last -and $last.parts.movies -and [version]$Movies -le [version]$last.parts.movies.version) { throw "Movies $($last.parts.movies.version) is out already. The new version must be higher." }
        # The fresh build, never the one in use here: that one is only replaced while Movies is closed, so it can be older.
        $companion = Get-Item "$suite\companion\target\release\frosty-companion.exe"
        $newer = Get-ChildItem "$suite\companion\src", "$suite\companion\Cargo.toml", "$suite\companion\tauri.conf.json" -Recurse -File -ErrorAction SilentlyContinue | Where-Object LastWriteTime -gt $companion.LastWriteTime
        if ($newer) { throw "The companion is older than its code ($($newer.Name -join ', ')). Build it again." }
        $files = @([pscustomobject]@{ Name = 'companion/frosty-companion.exe'; Path = $companion.FullName },
                   [pscustomobject]@{ Name = 'companion/tunnel/cloudflared.exe'; Path = "$suite\companion\tunnel\cloudflared.exe" },
                   [pscustomobject]@{ Name = 'movies/movies.ico'; Path = "$suite\movies\movies.ico" })
        $app = if ($App) { (Resolve-Path $App).Path.TrimEnd('\') } else { "$suite\movies\app" }
        $inside = if (Test-Path "$app\version.txt") { (Get-Content "$app\version.txt" -Raw).Trim() }
        if ($inside -ne $Movies) { throw "The built Movies says it is version '$inside', not $Movies. Change scripts-glass\version.txt and build it again." }
        # Maps are only for finding mistakes and make the download bigger.
        $files += Get-ChildItem $app -Recurse -File -Force | Where-Object Extension -ne '.map' | ForEach-Object { [pscustomobject]@{ Name = 'movies/app/' + $_.FullName.Substring($app.Length + 1).Replace('\', '/'); Path = $_.FullName } }
        $files | Where-Object { -not (Test-Path $_.Path) } | ForEach-Object { throw "$($_.Path) is missing." }
        Add-Type -AssemblyName System.IO.Compression
        $stream = [IO.File]::Create("$out\Movies.pack"); $unpacked = 0; $private = @()
        try {
            $zip = New-Object IO.Compression.ZipArchive $stream, ([IO.Compression.ZipArchiveMode]::Create)
            foreach ($file in $files | Sort-Object Name) {
                $bytes = [IO.File]::ReadAllBytes($file.Path); $unpacked += $bytes.Length
                if ([Text.Encoding]::GetEncoding(28591).GetString($bytes).Contains($env:USERPROFILE)) { $private += $file.Name }
                $entry = $zip.CreateEntry($file.Name, [IO.Compression.CompressionLevel]::Optimal)
                $entry.LastWriteTime = [DateTimeOffset]'2026-01-01'
                $into = $entry.Open(); $into.Write($bytes, 0, $bytes.Length); $into.Dispose()
            }
            $zip.Dispose()
        } finally { $stream.Dispose() }
        if ($private) { throw "These files hold the name of your Windows folder, and everybody could read it: $($private -join ', '). Build them again with their install.ps1." }
        $parts.movies = [ordered]@{ version = $Movies; release = $Tag; file = 'Movies.pack'; size = (Get-Item "$out\Movies.pack").Length; sha256 = Sum "$out\Movies.pack"; unpacked = $unpacked }
    } elseif ($last -and $last.parts.movies) {
        # Its file stays in the older release, this one only points to it.
        $parts.movies = $last.parts.movies
        "Movies $($last.parts.movies.version) is carried forward from release $($last.parts.movies.release). Never delete that release."
    } else { 'Without Movies. It is shown as not available yet.' }
    if ($Clipper) {
        if ($last -and $last.parts.clipper -and [version]$Clipper -le [version]$last.parts.clipper.version) { throw "Clipper $($last.parts.clipper.version) is out already. The new version must be higher." }
        $exe = "$suite\clipper\Clipper.exe"
        $inside = (Get-Item $exe).VersionInfo.ProductVersion
        if ($inside -ne $Clipper) { throw "The Clipper.exe there is version $inside, not $Clipper." }
        if ([Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes($exe)).Contains($env:USERPROFILE)) { throw 'Clipper.exe holds the name of your Windows folder.' }
        Copy-Item $exe $out
        $file = Get-Item "$out\Clipper.exe"
        $parts.clipper = [ordered]@{ version = $Clipper; release = $Tag; file = 'Clipper.exe'; size = $file.Length; sha256 = Sum $file.FullName; unpacked = $file.Length }
    }
    # Parts that did not change stay as they are, also those this script does not know yet.
    if ($last) { foreach ($part in $last.parts.PSObject.Properties) { if (-not $parts.Contains($part.Name)) { $parts[$part.Name] = $part.Value } } }

    [IO.File]::WriteAllText("$out\suite.json", ([ordered]@{ format = 1; parts = $parts } | ConvertTo-Json -Depth 5))
} catch { Remove-Item $out -Recurse -Force; throw }
Get-ChildItem $out | Format-Table Name, Length -AutoSize | Out-String
"Ready in $out. To check it: .\publish.ps1 -Tag $Tag -Look. To put it out: .\publish.ps1 -Tag $Tag"
