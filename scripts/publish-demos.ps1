#Requires -Version 7.4
<#
.SYNOPSIS
Verify a local demo pack. Only -Publish contacts the provisioned REPPR share.
.DESCRIPTION
Use a pre-existing Windows SMB session. No credentials or destination overrides.
The owner must first create REPPR and ensure the TV can only read it. The
publisher never lists the share or removes old assets. Use the previous local
pack with -Publish for rollback if needed.
#>
[CmdletBinding()]
param(
    [string] $Pack = (Join-Path $PSScriptRoot '../work/demos/pilot'),
    [switch] $Publish
)

function Get-RepprRoot {
    return '\\TP-Share\G\REPPR'
}

function Test-RepprPath {
    param([string] $Path, [switch] $Directory)
    try {
        $attributes = [IO.File]::GetAttributes($Path)
    } catch [IO.FileNotFoundException], [IO.DirectoryNotFoundException] {
        return $false
    }
    if (($attributes -band [IO.FileAttributes]::ReparsePoint) -or
        ([bool]($attributes -band [IO.FileAttributes]::Directory) -ne $Directory.IsPresent)) {
        throw "Unexpected link or file type at $Path"
    }
    return $true
}

function Assert-RepprMedia {
    param([string] $Path, $Asset)
    if (!(Test-RepprPath $Path) -or [IO.FileInfo]::new($Path).Length -ne $Asset.bytes -or
        (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Asset.sha256) {
        throw "Missing or corrupt media at $Path"
    }
}

function Read-RepprPack {
    param([string] $Source)
    if ($Source -match '^[\\/]{2}') { throw 'Pack must be local.' }
    $root = [IO.Path]::GetFullPath($Source, $PWD.ProviderPath)
    for ($dir = [IO.DirectoryInfo]::new($root); $dir; $dir = $dir.Parent) {
        if (!(Test-RepprPath $dir.FullName -Directory)) { throw 'Missing pack directory.' }
    }
    $manifest = [IO.Path]::Combine($root, 'manifest.json')
    if (!(Test-RepprPath $manifest) -or [IO.FileInfo]::new($manifest).Length -gt 1MB) {
        throw 'Missing or oversized manifest.'
    }
    $json = [IO.File]::ReadAllText($manifest, [Text.UTF8Encoding]::new($false, $true))
    $schema = Join-Path $PSScriptRoot '../shared/demo-manifest-v1.schema.json'
    if (!(Test-Json -Json $json -SchemaFile $schema -ErrorAction Stop)) { throw 'Invalid schema.' }
    $document = ConvertFrom-Json -InputObject $json -AsHashtable
    $keys = @{}
    $files = @{}
    $size = 0L
    foreach ($entry in $document.entries) {
        $key = $entry.exerciseId, $entry.variant, $entry.equipment, $entry.side -join ':'
        if ($keys.ContainsKey($key)) { throw 'Duplicate exercise variant.' }
        $keys[$key] = $true
        foreach ($kind in 'video','poster') {
            $asset = $entry[$kind]
            $folder, $ext = if ($kind -eq 'video') { 'videos', 'mp4' } else { 'thumbnails', 'png' }
            $leaf = "$($asset.sha256).$ext"
            if ($asset.sha256 -cnotmatch '\A[0-9a-f]{64}\z' -or $asset.path -cne "$folder/$leaf") {
                throw 'Unsafe media path.'
            }
            if ($files.ContainsKey($asset.path)) {
                if ($files[$asset.path].Asset.bytes -ne $asset.bytes) { throw 'Conflicting sizes.' }
                continue
            }
            $size += $asset.bytes
            if ($size -gt 250MB) { throw 'Pack exceeds cache capacity.' }
            $sourceDir = [IO.Path]::Combine($root, $folder)
            if (!(Test-RepprPath $sourceDir -Directory)) { throw 'Missing media directory.' }
            $file = [IO.Path]::Combine($sourceDir, $leaf)
            Assert-RepprMedia $file $asset
            $files[$asset.path] = @{ Source = $file; Folder = $folder; Name = $leaf; Asset = $asset }
        }
    }
    # Re-serialize the validated data so a concurrent source edit cannot swap in a different manifest.
    return @{ Json = ($document | ConvertTo-Json -Depth 10 -Compress); Files = $files.Values; Bytes = $size }
}

function Set-RepprManifest {
    param([string] $Root, [string] $Json)
    $path = [IO.Path]::Combine($Root, 'manifest.json')
    $temp = [IO.Path]::Combine($Root, "manifest.$([guid]::NewGuid()).tmp")
    $bytes = [Text.Encoding]::UTF8.GetBytes($Json)
    $stream = [IO.File]::Open($temp, 'CreateNew', 'Write', 'None')
    try { $stream.Write($bytes) } finally { $stream.Dispose() }
    if (![Linq.Enumerable]::SequenceEqual[byte]([IO.File]::ReadAllBytes($temp), $bytes)) {
        throw 'Manifest staging failed.'
    }
    if (Test-RepprPath $path) {
        # Never fall back to deleting/truncating the active manifest on error.
        [IO.File]::Replace($temp, $path, [NullString]::Value)
    } else {
        [IO.File]::Move($temp, $path)
    }
}

function Invoke-RepprPublication {
    param([string] $Source, [switch] $Publish)
    $ErrorActionPreference = 'Stop'
    $pack = Read-RepprPack $Source
    $copied = 0
    if ($Publish) {
        $root = Get-RepprRoot
        if ([IO.Path]::GetFullPath($root) -cne $root -or !(Test-RepprPath $root -Directory)) {
            throw 'Provision the dedicated REPPR directory before publishing.'
        }
        # Complete preflight before making any writes, including creating child directories.
        $null = Test-RepprPath ([IO.Path]::Combine($root, 'manifest.json'))
        $pending = foreach ($item in $pack.Files) {
            $dir = [IO.Path]::Combine($root, $item.Folder)
            $file = [IO.Path]::Combine($dir, $item.Name)
            if ((Test-RepprPath $dir -Directory) -and (Test-RepprPath $file)) {
                Assert-RepprMedia $file $item.Asset
            } else {
                $item
            }
        }
        foreach ($item in $pending) {
            $dir = [IO.Path]::Combine($root, $item.Folder)
            if (!(Test-RepprPath $dir -Directory)) { $null = [IO.Directory]::CreateDirectory($dir) }
            if (!(Test-RepprPath $dir -Directory)) { throw 'Media directory unavailable.' }
            $temp = [IO.Path]::Combine($dir, "$([guid]::NewGuid()).tmp")
            [IO.File]::Copy($item.Source, $temp, $false)
            Assert-RepprMedia $temp $item.Asset
            [IO.File]::Move($temp, [IO.Path]::Combine($dir, $item.Name))
            $copied++
        }
        Set-RepprManifest $root $pack.Json
    }
    [pscustomobject]@{ Published = $Publish.IsPresent; Assets = $pack.Files.Count; Copied = $copied; Bytes = $pack.Bytes }
}

if ($MyInvocation.InvocationName -ne '.') {
    Invoke-RepprPublication -Source $Pack -Publish:$Publish
}
