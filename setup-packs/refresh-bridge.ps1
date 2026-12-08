# Download the current laptop bridge into this folder.
# Admin > Setup guide serves that same file. This script does not pin an older build.
param(
  [string]$Source = $env:AGENTLINE_BRIDGE_URL
)
$ErrorActionPreference = "Stop"
$folder = $PSScriptRoot
if (-not $folder) { $folder = (Get-Location).Path }
$dest = Join-Path $folder "sip-bridge.py"
if (-not $Source -and (Test-Path -LiteralPath $dest)) {
  $text = Get-Content -LiteralPath $dest -Raw -ErrorAction Stop
  $match = [regex]::Match($text, 'UPDATE_URL = "(https?://[^"\r\n]+)"')
  if ($match.Success) { $Source = $match.Groups[1].Value }
}
if (-not $Source) {
  throw "Pass -Source (the desk URL for sip-bridge.py) or set AGENTLINE_BRIDGE_URL. Or download the laptop link from Admin - Setup guide into this folder first."
}
$tmp = Join-Path $folder "sip-bridge.py.download"
try {
  Invoke-WebRequest -Uri $Source -OutFile $tmp
  Move-Item -LiteralPath $tmp -Destination $dest -Force
} finally {
  if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
}
Write-Output "Saved the current laptop bridge to $dest"
