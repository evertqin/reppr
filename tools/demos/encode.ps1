[CmdletBinding()]
param(
    [ValidateSet('pilot')] [string]$Preset = 'pilot',
    [string]$Exercise
)
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '../../work/demos'
$pack = Join-Path $root $Preset
$actions = Get-Content (Join-Path $PSScriptRoot actions.json) -Raw | ConvertFrom-Json
if ($Exercise -and $Exercise -notin $actions.exerciseId) { throw 'Unknown exercise.' }
if (($actions.exerciseId | Sort-Object -Unique).Count -ne $actions.Count) { throw 'Duplicate exercise.' }
foreach ($dir in 'videos','thumbnails') {
    New-Item -ItemType Directory -Force (Join-Path $pack $dir) | Out-Null
}

function Add-ImmutableFile($File, $Dir) {
    $hash = (Get-FileHash $File).Hash.ToLowerInvariant()
    $path = "$Dir/$hash$([IO.Path]::GetExtension($File))"
    $destination = Join-Path $pack $path
    if (!(Test-Path -LiteralPath $destination)) {
        Copy-Item -LiteralPath $File -Destination $destination
    }
    if ((Get-FileHash $destination).Hash -ne $hash) { throw "Corrupt output $path" }
    return @{path=$path; sha256=$hash; bytes=(Get-Item $destination).Length}
}

$entries = @()
foreach ($action in $actions) {
    $id = $action.exerciseId
    if ($Exercise -and $Exercise -ne $id) { continue }
    $frames = [int]($action.seconds * 30)
    $source = Join-Path $root "frames/$id"
    if (!(Test-Path "$source/joints.json")) { throw "Missing render for $id" }
    if ((Get-ChildItem -LiteralPath $source -Filter '*.png').Count -ne $frames) {
        throw "Unexpected frame count for $id"
    }
    $mp4 = Join-Path $root "$id.mp4"
    $png = Join-Path $root "$id.png"
    ffmpeg -v error -y -framerate 30 -start_number 1 -i "$source/%04d.png" -frames:v $frames -an -vf setsar=1 -c:v libx264 -pix_fmt yuv420p -crf 18 -preset medium -movflags +faststart $mp4
    if ($LASTEXITCODE) { throw "Encoding failed for $id" }
    $poster = Join-Path $source ('{0:d4}.png' -f [int](1+$frames/2))
    ffmpeg -v error -y -i $poster -frames:v 1 -vf 'format=rgb24' -compression_level 9 -update 1 $png
    if ($LASTEXITCODE) { throw "Poster generation failed for $id" }
    $entries += [ordered]@{
        exerciseId=$id; variant=$action.variant; equipment='dumbbells'; side='both'
        durationMs=$action.seconds*1000; frames=$frames; width=720; height=720
        video=Add-ImmutableFile $mp4 'videos'; poster=Add-ImmutableFile $png 'thumbnails'
    }
}
$version = 'pilot-' + (($entries | ForEach-Object { $_.video.sha256.Substring(0,8) }) -join '-')
[ordered]@{schemaVersion=1; version=$version; entries=$entries} |
    ConvertTo-Json -Depth 6 | Set-Content (Join-Path $pack 'manifest.json') -Encoding utf8NoBOM
