# Pester 5. Only the synthetic TestDrive is used.
BeforeAll {
    . (Join-Path $PSScriptRoot '../scripts/publish-demos.ps1')
    function New-TestAsset([string]$Directory, [string]$Extension, [string]$Text) {
        $bytes = [Text.Encoding]::UTF8.GetBytes($Text)
        $sha = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
        $path = "$Directory/$sha.$Extension"
        [IO.File]::WriteAllBytes((Join-Path $source $path), $bytes)
        @{ path = $path; sha256 = $sha; bytes = $bytes.Length }
    }
    function Save-TestManifest {
        $pack | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $source 'manifest.json')
    }
}

Describe 'REPPR publisher' {
    BeforeEach {
        $fixture = Join-Path $TestDrive ([guid]::NewGuid().ToString())
        $source = Join-Path $fixture 'pack'
        $root = Join-Path $fixture 'REPPR'
        $sibling = Join-Path $fixture 'sibling'
        $sentinel = Join-Path $sibling 'sentinel'
        $manifest = Join-Path $root 'manifest.json'
        foreach ($dir in $root, $sibling, "$source/videos", "$source/thumbnails") {
            New-Item -ItemType Directory -Path $dir -Force | Out-Null
        }
        Set-Content -LiteralPath $sentinel -Value 'preserve'
        $entry = @{
            exerciseId = 'dumbbell-curl'; side = 'both'; variant = 'each'; equipment = 'dumbbells'
            width = 720; height = 720; frames = 90; durationMs = 3000
            video = New-TestAsset 'videos' 'mp4' 'test video'
            poster = New-TestAsset 'thumbnails' 'png' 'test poster'
        }
        $pack = @{ version = 'one'; schemaVersion = 1; entries = @($entry) }
        Save-TestManifest
        Mock Get-RepprRoot { $root }
    }

    AfterEach {
        Get-Content -LiteralPath $sentinel | Should -Be 'preserve'
        @(Get-ChildItem -LiteralPath $sibling -Force).Count | Should -Be 1
    }

    It 'verifies locally without contacting the share by default' {
        (Invoke-RepprPublication $source).Published | Should -BeFalse
        Should -Invoke Get-RepprRoot -Times 0 -Exactly
        Test-Path -LiteralPath $manifest | Should -BeFalse
    }

    It 'stages both assets, reuses them, and retains the old video on replacement' {
        (Invoke-RepprPublication $source -Publish).Copied | Should -Be 2
        (Invoke-RepprPublication $source -Publish).Copied | Should -Be 0
        $old = Join-Path $root $entry.video.path
        $pack.version = 'two'
        $entry.video = New-TestAsset 'videos' 'mp4' 'updated'
        Save-TestManifest
        (Invoke-RepprPublication $source -Publish).Copied | Should -Be 1
        (Get-Content $manifest -Raw | ConvertFrom-Json).version | Should -Be 'two'
        Test-Path -LiteralPath $old | Should -BeTrue
    }

    It 'preflights the entire pack and rejects bad hashes without writes' {
        Set-Content -LiteralPath (Join-Path $source $entry.poster.path) -Value 'broken'
        { Invoke-RepprPublication $source -Publish } | Should -Throw
        @(Get-ChildItem $root).Count | Should -Be 0
    }

    It 'refuses absolute, traversal, stream, UNC and sibling paths' {
        foreach ($path in 'C:\bad', '../sibling/sentinel', '\\other\G\REPPR\a', 'videos/a.mp4:stream', 'backups/a') {
            $entry.video.path = $path
            Save-TestManifest
            { Invoke-RepprPublication $source -Publish } | Should -Throw
        }
        Should -Invoke Get-RepprRoot -Times 0 -Exactly
    }

    It 'rejects a junction to a sibling before staging any assets' {
        $link = Join-Path $root 'videos'
        New-Item -ItemType Junction -Path $link -Target $sibling -ErrorAction Stop | Out-Null
        try {
            { Invoke-RepprPublication $source -Publish } | Should -Throw '*Unexpected link*'
            @(Get-ChildItem $root).Count | Should -Be 1
        } finally {
            [IO.Directory]::Delete($link)
        }
    }

    It 'retains the active manifest if promotion fails' {
        Set-Content -LiteralPath $manifest -Value 'previous'
        Mock Set-RepprManifest { throw 'Atomic replacement unavailable' }
        { Invoke-RepprPublication $source -Publish } | Should -Throw '*Atomic replacement*'
        Get-Content -LiteralPath $manifest | Should -Be 'previous'
        Test-Path -LiteralPath (Join-Path $root $entry.video.path) | Should -BeTrue
    }

    It 'rejects an immutable file conflict and keeps the manifest intact' {
        Invoke-RepprPublication $source -Publish
        $old = Get-Content $manifest -Raw
        Set-Content -LiteralPath (Join-Path $root $entry.video.path) -Value 'invalid'
        { Invoke-RepprPublication $source -Publish } | Should -Throw '*corrupt*'
        Get-Content $manifest -Raw | Should -Be $old
    }
}
