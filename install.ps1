# Claude Deck installer for Windows. Downloads the latest release into Ulanzi Studio.
#   irm https://raw.githubusercontent.com/macarracedo/claude-deck/main/install.ps1 | iex
& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $name = 'com.claudedeck.ulanzistudio.claudedeck.ulanziPlugin'
    $url = 'https://github.com/macarracedo/claude-deck/releases/latest/download/claude-deck.zip'
    $plugins = Join-Path $env:APPDATA 'Ulanzi\UlanziDeck\Plugins'

    if (-not (Test-Path $plugins)) {
        Write-Host 'Ulanzi Studio was not found. Install it, open it once, and run this again.' -ForegroundColor Red
        return
    }

    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('claude-deck-' + [guid]::NewGuid())
    New-Item -ItemType Directory $tmp | Out-Null
    try {
        Write-Host 'Downloading Claude Deck...'
        Invoke-WebRequest $url -OutFile "$tmp\plugin.zip" -UseBasicParsing
        Expand-Archive "$tmp\plugin.zip" $tmp
        if (-not (Test-Path "$tmp\$name\manifest.json")) { throw 'The download is not a valid plugin.' }

        $dest = Join-Path $plugins $name
        if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
        Copy-Item "$tmp\$name" $dest -Recurse

        Write-Host 'Claude Deck installed.' -ForegroundColor Green
        Write-Host 'Restart Ulanzi Studio (quit it from the tray icon), then drag a "Claude Deck" button onto a key.'
    }
    finally {
        Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
}
