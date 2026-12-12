# Starts the store with badges turned on.
#
#   .\start.ps1              the store, with Holly on duty
#   .\start.ps1 -Plain       the store without badges, every aisle open
#
# VoltMart needs Node 24 or newer. If the system Node is older, this looks for a
# portable copy under ~\tools and uses it for this window only, so nothing else on
# the machine changes.
param([switch]$Plain)

$ErrorActionPreference = 'Stop'

function Get-NodeMajor($exe) {
  try { return [int](& $exe --version).TrimStart('v').Split('.')[0] } catch { return 0 }
}

$node = 'node'
if ((Get-NodeMajor $node) -lt 24) {
  $portable = Get-ChildItem "$HOME\tools" -Directory -Filter 'node-v*-win-x64' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if ($portable -and (Get-NodeMajor "$($portable.FullName)\node.exe") -ge 24) {
    $env:PATH = "$($portable.FullName);$env:PATH"
    Write-Host "Using portable Node $(node --version) from $($portable.FullName)"
  } else {
    Write-Error "VoltMart needs Node 24 or newer. Found $(node --version). Install it, or unzip a Windows build into $HOME\tools."
  }
}

Set-Location "$PSScriptRoot\voltmart"
if (-not (Test-Path 'node_modules')) { npm install }

if (-not $Plain) {
  $env:BROKER_CONFIG = 'config/broker.badges.json'
  if (-not $env:ELF_ID) { $env:ELF_ID = 'elf-holly' }
}
npm run dev
