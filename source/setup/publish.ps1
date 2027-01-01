# Puts a finished release out: source, files, text and pages, in an order where nobody ever sees half of it.
#   .\publish.ps1 -Tag 2027.1.5            after .\release.ps1 -Tag 2027.1.5 ...
#   .\publish.ps1 -Tag 2027.1.5 -Look      only checks everything and says what it would do
param([Parameter(Mandatory)][string]$Tag, [string]$Source, [switch]$Look)
$ErrorActionPreference = 'Stop'
$repo = 'abcfrosty/frostysuite'; $here = $PSScriptRoot; $github = "$here\..\github"; $out = "$here\out\$Tag"; $known = "$here\movies-source.txt"
function Run { param([scriptblock]$what, [string]$failed) & $what; if ($LASTEXITCODE -ne 0) { throw $failed } }
if (-not (Test-Path "$out\suite.json")) { throw "There is no finished release in $out. Make it with release.ps1 first." }
if (-not $Source -and (Test-Path $known)) { $Source = (Get-Content $known -Raw -Encoding utf8).Trim() }
if (-not $Source -or -not (Test-Path "$Source\webpack.config.js")) { throw 'Where is the source of Movies? Say it once with -Source <folder>.' }
[IO.File]::WriteAllText($known, $Source)
# Every new file must be exactly the one the list names.
$parts = (Get-Content "$out\suite.json" -Raw -Encoding utf8 | ConvertFrom-Json).parts
foreach ($part in $parts.PSObject.Properties) {
    if ($part.Value.release -ne $Tag) { continue }
    $file = "$out\$($part.Value.file)"
    if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $part.Value.sha256) { throw "$($part.Value.file) is not the file the list names. Make the release again." }
}
Run { python "$github\make.py" --notes $out } 'The text for the release could not be written.'
Run { python "$here\sources.py" $Source } 'The source was not copied.'
$open = (gh repo view $repo --json visibility | ConvertFrom-Json).visibility -eq 'PUBLIC'
if (-not $open) { Write-Warning "$repo is private. The installer and the updates only work once it is public." }
if ($Look) { "Everything fits. Nothing was put out."; Get-Content "$out\notes.md" -Encoding utf8; return }
if (-not $open) { throw 'Stopped, nothing was put out.' }
Push-Location $github
try {
    # The pages say the new versions, but go up last.
    Run { git add source } 'git'; git diff --cached --quiet; if ($LASTEXITCODE -ne 0) { Run { git commit -qm "Source of $Tag" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" } 'The source was not saved.' }
    Run { git push -q origin HEAD } 'GitHub did not take the source.'
    $files = Get-ChildItem $out -File | Where-Object Name -ne 'notes.md' | ForEach-Object FullName
    Run { gh release create $Tag --repo $repo --title "Frostysuite $Tag" --notes-file "$out\notes.md" --draft $files } 'The files did not get to GitHub. Delete the draft there and try again.'
    Run { gh release edit $Tag --repo $repo --draft=false --latest } 'The draft is complete on GitHub but not out yet.'
    Run { python make.py --released $out } 'The release is out. The pages were not written.'
    Run { git add -A } 'git'; git diff --cached --quiet; if ($LASTEXITCODE -ne 0) { Run { git commit -qm "Pages for $Tag" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" } 'git' }
    Run { git push -q origin HEAD } 'The release is out. The pages are not up yet.'
} finally { Pop-Location }
"Out: https://github.com/$repo/releases/tag/$Tag"
