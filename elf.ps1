# Sends the elf shopping.
#
#   .\elf.ps1 "Presents for Mum, Dad and my sister"
#
# Prefers 1Password: if OP_ENVIRONMENT is set, the wish runs under `op run`, so the
# Grok key is injected for that one run and never touches disk.
param([Parameter(Mandatory = $true, ValueFromRemainingArguments = $true)][string[]]$Wish)

$ErrorActionPreference = 'Stop'

function Get-NodeMajor($exe) {
  try { return [int](& $exe --version).TrimStart('v').Split('.')[0] } catch { return 0 }
}

if ((Get-NodeMajor 'node') -lt 24) {
  $portable = Get-ChildItem "$HOME\tools" -Directory -Filter 'node-v*-win-x64' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if ($portable) { $env:PATH = "$($portable.FullName);$env:PATH" }
}

Set-Location "$PSScriptRoot\voltmart"
$text = $Wish -join ' '

if ($env:OP_ENVIRONMENT) {
  op run --environment $env:OP_ENVIRONMENT -- node --disable-warning=ExperimentalWarning apps/elf/main.ts $text
} else {
  Write-Host "Tip: set OP_ENVIRONMENT to your 1Password environment ID to run the elf through `op run`." -ForegroundColor DarkYellow
  node --disable-warning=ExperimentalWarning apps/elf/main.ts $text
}
